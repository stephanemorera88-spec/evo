#include "PluginProcessor.h"
#include "PluginEditor.h"
#include <cmath>

int EvoProcessor::coreIndexForHostSlot (int slot) noexcept
{
    if (slot >= 0 && slot < kNumMacros) return evo::macroBase (slot);
    if (slot == kMasterSlot) return evo::idx (evo::P::master_level);
    return -1;
}

int EvoProcessor::hostSlotForCoreIndex (int coreIndex) noexcept
{
    for (int s = 0; s < kNumHostParams; ++s)
        if (coreIndexForHostSlot (s) == coreIndex) return s;
    return -1;
}

EvoProcessor::EvoProcessor()
    : AudioProcessor (BusesProperties().withOutput ("Output", juce::AudioChannelSet::stereo(), true))
{
    for (int m = 0; m < kNumMacros; ++m)
    {
        macroParams[(size_t) m] = new MacroParameter ("macro" + juce::String (m + 1), evo::Fresh::kMacroNames[m]);
        hostParams[(size_t) m] = macroParams[(size_t) m];
        lastHostValues[(size_t) m] = 0.0f;
        uiWrittenHostValues[(size_t) m].store (0.0f, std::memory_order_relaxed);
        addParameter (hostParams[(size_t) m]);
    }
    hostParams[kMasterSlot] = new juce::AudioParameterFloat (juce::ParameterID { "master_level", 1 }, "Master Level", 0.0f, 1.0f, 0.8f);
    lastHostValues[kMasterSlot] = 0.8f;
    uiWrittenHostValues[kMasterSlot].store (0.8f, std::memory_order_relaxed);
    addParameter (hostParams[kMasterSlot]);

    // A new instance starts with the default macro assignments, so a controller moves the sound before the editor
    // has opened. A saved state replaces all of it in setStateInformation.
    for (int k = 0; k < evo::Fresh::kNumStatics; ++k) core.setParamTarget (evo::Fresh::kStaticIndex[k], evo::Fresh::kStaticValue[k], 0.f);
    core.publishRack (evo::freshRack());
}

void EvoProcessor::updateMacroNames()
{
    const auto patch = juce::JSON::parse (patchJson);
    bool changed = false;
    for (int m = 0; m < kNumMacros; ++m)
    {
        const auto name = patch.getProperty ("macro" + juce::String (m + 1), juce::var()).getProperty ("name", juce::var()).toString().trim();
        changed |= macroParams[(size_t) m]->setShownName (name.isNotEmpty() ? name : "Macro " + juce::String (m + 1));
    }
    if (changed) updateHostDisplay (ChangeDetails().withParameterInfoChanged (true));
}

float EvoProcessor::hostParamValue (int slot) const
{
    if (slot < 0 || slot >= kNumHostParams || hostParams[(size_t) slot] == nullptr) return 0.f;
    return hostParams[(size_t) slot]->get();
}

void EvoProcessor::notifyHostParam (int coreIndex, float value, bool gesture)
{
    const int slot = hostSlotForCoreIndex (coreIndex);
    if (slot < 0 || hostParams[(size_t) slot] == nullptr) return;
    auto* p = hostParams[(size_t) slot];
    const float clamped = std::clamp (value, 0.0f, 1.0f);
    // Record the UI/state target atomically before notifying the host so the audio thread
    // knows this change already came through the FIFO ramp and does not snap or race.
    uiWrittenHostValues[(size_t) slot].store (clamped, std::memory_order_release);
    if (std::abs (p->get() - clamped) > 1e-5f)
    {
        if (gesture) p->beginChangeGesture();
        p->setValueNotifyingHost (p->convertTo0to1 (clamped));
        if (gesture) p->endChangeGesture();
    }
}

void EvoProcessor::prepareToPlay (double sampleRate, int samplesPerBlock)
{
    currentSampleRate = sampleRate;
    core.prepare (sampleRate, std::max (64, samplesPerBlock));
    midiCollector.reset (sampleRate);
}

void EvoProcessor::syncHostParamsToCore() noexcept
{
    for (int s = 0; s < kNumHostParams; ++s)
    {
        const float v = hostParams[(size_t) s]->get();
        if (std::abs (v - lastHostValues[(size_t) s]) > 1e-6f)
        {
            lastHostValues[(size_t) s] = v;
            const float uiTarget = uiWrittenHostValues[(size_t) s].load (std::memory_order_acquire);
            if (std::abs (v - uiTarget) <= 1e-5f) continue; // originated from FIFO ramp; let the ramp play
            core.setParamImmediate (coreIndexForHostSlot (s), v);
        }
    }
}

void EvoProcessor::dispatchMidiMessage (const juce::MidiMessage& m) noexcept
{
    if (m.isNoteOn()) core.noteOn (m.getNoteNumber(), m.getFloatVelocity());
    else if (m.isNoteOff()) core.noteOff (m.getNoteNumber());
    else if (m.isAllNotesOff() || m.isAllSoundOff()) core.allNotesOff();
    else if (m.isPitchWheel()) core.setPitchBend (((float) m.getPitchWheelValue() - 8192.0f) / 8192.0f);
    else if (m.isControllerOfType (1)) core.setModWheel ((float) m.getControllerValue() / 127.0f);
    else if (m.isControllerOfType (64)) core.setSustainPedal (m.getControllerValue() >= 64);
    else if (m.isChannelPressure()) core.setAftertouch ((float) m.getChannelPressureValue() / 127.0f);
}

void EvoProcessor::processBlock (juce::AudioBuffer<float>& buffer, juce::MidiBuffer& midi)
{
    juce::ScopedNoDenormals noDenormals;
    buffer.clear();
    const int n = buffer.getNumSamples();
    if (n <= 0) return;

    midiCollector.removeNextBlockOfMessages (midi, n);
    core.applyPending();      // UI/language parameter writes land before this block
    syncHostParamsToCore();   // DAW host automation takes effect lock-free

    if (auto* ph = getPlayHead())
        if (auto pos = ph->getPosition())
            if (auto bpm = pos->getBpm())
                core.tempo = *bpm;

    float* L = buffer.getWritePointer (0);
    float* R = buffer.getNumChannels() < 2 ? L : buffer.getWritePointer (1);

    // Sample-accurate MIDI rendering: split the block at each event sample offset.
    int cursor = 0;
    for (const auto meta : midi)
    {
        const int evSample = std::clamp (meta.samplePosition, cursor, n);
        if (evSample > cursor)
        {
            core.process (L + cursor, R + cursor, evSample - cursor);
            cursor = evSample;
        }
        dispatchMidiMessage (meta.getMessage());
    }
    if (cursor < n)
        core.process (L + cursor, R + cursor, n - cursor);
}

int EvoProcessor::applyWrites (const juce::var& writes)
{
    int applied = 0;
    if (! writes.isArray()) return 0;
    for (const auto& w : *writes.getArray())
    {
        const int index = (int) w.getProperty ("index", -1);
        const float value = (float) (double) w.getProperty ("value", 0.0);
        const float ramp = (float) (double) w.getProperty ("rampMs", 20.0);
        if (core.setParamTarget (index, value, ramp))
        {
            ++applied;
            notifyHostParam (index, value, true);
        }
    }
    return applied;
}

bool EvoProcessor::applyRack (const juce::var& rack)
{
    if (! rack.isObject()) return false;
    evo::RackSpec spec;
    if (auto* slots = rack.getProperty ("slots", juce::var()).getArray())
    {
        for (const auto& s : *slots)
        {
            if (spec.slotCount >= evo::kMaxSlots) break;
            auto& slot = spec.slots[spec.slotCount];
            slot.type = (int) s.getProperty ("type", -1);
            if (slot.type < 0 || slot.type >= (int) evo::FX::Type::COUNT) continue;
            slot.bus = std::clamp ((int) s.getProperty ("bus", 0), 0, evo::kMaxBuses - 1);
            slot.band = std::clamp ((int) s.getProperty ("band", 0), 0, 3);
            if (auto* p = s.getProperty ("p", juce::var()).getArray())
                for (int i = 0; i < p->size() && i < evo::FX::kMaxSlotParams; ++i) slot.p[i] = (float) (double) (*p)[i];
            ++spec.slotCount;
        }
    }
    if (auto* rows = rack.getProperty ("rows", juce::var()).getArray())
    {
        for (const auto& r : *rows)
        {
            if (spec.rowCount >= evo::kMaxRows) break;
            auto& row = spec.rows[spec.rowCount];
            row.source = (int) r.getProperty ("source", 0);
            row.target = (int) r.getProperty ("target", -1);
            row.amount = (float) (double) r.getProperty ("amount", 0.0);
            row.curve = std::clamp ((float) (double) r.getProperty ("curve", 0.0), -1.0f, 1.0f);
            row.aux = std::clamp ((int) r.getProperty ("aux", 0), 0, evo::kNumModSources);
            row.bypass = (bool) r.getProperty ("bypass", false);
            if (row.target < 0) continue;
            ++spec.rowCount;
        }
    }
    core.publishRack (spec);
    return true;
}

void EvoProcessor::getStateInformation (juce::MemoryBlock& dest)
{
    auto* o = new juce::DynamicObject();
    o->setProperty ("version", 2);
    o->setProperty ("patch", patchJson);
    o->setProperty ("session", sessionJson);
    juce::Array<juce::var> params;
    for (int i = 0; i < evo::kNumParams; ++i)
    {
        const int slot = hostSlotForCoreIndex (i);
        params.add ((double) (slot >= 0 ? hostParamValue (slot) : core.shadowValue (i)));
    }
    o->setProperty ("params", params);
    const auto& rack = core.rackSpec();
    juce::Array<juce::var> slots, rows;
    for (int s = 0; s < rack.slotCount; ++s)
    {
        auto* so = new juce::DynamicObject();
        so->setProperty ("type", rack.slots[s].type);
        so->setProperty ("bus", rack.slots[s].bus);
        so->setProperty ("band", rack.slots[s].band);
        juce::Array<juce::var> p; for (int i = 0; i < evo::FX::kMaxSlotParams; ++i) p.add ((double) rack.slots[s].p[i]);
        so->setProperty ("p", p); slots.add (juce::var (so));
    }
    for (int r = 0; r < rack.rowCount; ++r)
    {
        auto* ro = new juce::DynamicObject();
        ro->setProperty ("source", rack.rows[r].source);
        ro->setProperty ("target", rack.rows[r].target);
        ro->setProperty ("amount", (double) rack.rows[r].amount);
        ro->setProperty ("curve", (double) rack.rows[r].curve);
        ro->setProperty ("aux", rack.rows[r].aux);
        ro->setProperty ("bypass", rack.rows[r].bypass);
        rows.add (juce::var (ro));
    }
    auto* rk = new juce::DynamicObject(); rk->setProperty ("slots", slots); rk->setProperty ("rows", rows);
    o->setProperty ("rack", juce::var (rk));
    const auto text = juce::JSON::toString (juce::var (o), true);
    dest.replaceAll (text.toRawUTF8(), text.getNumBytesAsUTF8());
}

void EvoProcessor::setStateInformation (const void* data, int size)
{
    const juce::String text = juce::String::fromUTF8 ((const char*) data, size);
    const auto v = juce::JSON::parse (text);
    if (! v.isObject()) return;
    patchJson = v.getProperty ("patch", "").toString();
    sessionJson = v.getProperty ("session", "").toString();
    if (auto* params = v.getProperty ("params", juce::var()).getArray())
    {
        for (int i = 0; i < params->size() && i < evo::kNumParams; ++i)
        {
            const float val = (float) (double) (*params)[i];
            core.setParamTarget (i, val, 0.f);
            notifyHostParam (i, val, false);
        }
    }
    if (! applyRack (v.getProperty ("rack", juce::var()))) core.publishRack (evo::RackSpec {});
    updateMacroNames();
}

juce::AudioProcessorEditor* EvoProcessor::createEditor() { return new EvoEditor (*this); }

juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter() { return new EvoProcessor(); }
