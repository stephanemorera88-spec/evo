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
        addParameter (hostParams[(size_t) m]);
    }
    hostParams[kMasterSlot] = new juce::AudioParameterFloat (juce::ParameterID { "master_level", 1 }, "Master Level", 0.0f, 1.0f, 0.8f);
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

bool EvoProcessor::beginHostGesture (int coreIndex)
{
    const int slot = hostSlotForCoreIndex (coreIndex);
    if (slot < 0 || openGestures[(size_t) slot]) return false;
    openGestures[(size_t) slot] = true;
    hostParams[(size_t) slot]->beginChangeGesture();
    return true;
}

bool EvoProcessor::endHostGesture (int coreIndex)
{
    const int slot = hostSlotForCoreIndex (coreIndex);
    if (slot < 0 || ! openGestures[(size_t) slot]) return false;
    openGestures[(size_t) slot] = false;
    hostParams[(size_t) slot]->endChangeGesture();
    return true;
}

void EvoProcessor::endAllHostGestures()
{
    for (int slot = 0; slot < kNumHostParams; ++slot)
        if (openGestures[(size_t) slot]) endHostGesture (coreIndexForHostSlot (slot));
}

void EvoProcessor::notifyHostParam (int coreIndex, float value, bool gesture)
{
    const int slot = hostSlotForCoreIndex (coreIndex);
    if (slot < 0 || hostParams[(size_t) slot] == nullptr) return;
    auto* p = hostParams[(size_t) slot];
    const float clamped = std::clamp (value, 0.0f, 1.0f);
    if (std::abs (p->get() - clamped) > 1e-5f)
    {
        // Recall passes false and never touches the editor's gesture state.
        const bool singleEdit = gesture && ! openGestures[(size_t) slot];
        if (singleEdit) p->beginChangeGesture();
        p->setValueNotifyingHost (p->convertTo0to1 (clamped));
        if (singleEdit) p->endChangeGesture();
    }
}

bool EvoProcessor::isBusesLayoutSupported (const BusesLayout& layout) const
{
    if (! layout.inputBuses.isEmpty() || layout.outputBuses.size() != 1) return false;
    const auto& output = layout.getMainOutputChannelSet();
    return output == juce::AudioChannelSet::mono() || output == juce::AudioChannelSet::stereo();
}

void EvoProcessor::prepareToPlay (double sampleRate, int samplesPerBlock)
{
    owners.fill (0);
    previewPitch = -1;
    core.prepare (sampleRate, std::max (64, samplesPerBlock));
}

bool EvoProcessor::queueNote (int note, float velocity, bool automatic) noexcept
{
    if (note < 0 || note > 127 || ! std::isfinite (velocity)) return false;
    auto& held = auditionHeld[(size_t) note];
    const bool on = velocity > 0.f;
    if (! on && ! held) return false;
    // Leave one slot per held pitch so a burst cannot strand a note or
    // force an all-notes-off on the musician's other MIDI input.
    if (on && noteQueue.getFreeSpace() < reservedReleases + (held ? 1 : 2)) return false;
    const auto slot = noteQueue.write (1);
    if (! slot.blockSize1) return false;
    notes[(size_t) slot.startIndex1] = { note, std::clamp (velocity, 0.f, 1.f), automatic };
    if (on != held) reservedReleases += on ? 1 : -1;
    held = on;
    return true;
}

void EvoProcessor::releasePageNotes() noexcept
{
    // queueNote reserved a release slot for every accepted pitch.
    for (int pitch = 0; pitch < 128; ++pitch)
        if (auditionHeld[(size_t) pitch]) queueNote (pitch, 0.f);
}

void EvoProcessor::syncHostParamsToCore() noexcept
{
    // Never spin waiting for host notifications. If the editor is publishing,
    // defer reconciliation by one callback so the UI ramp can land intact.
    const unsigned before = editSequence.load (std::memory_order_acquire);
    core.applyPending();
    if (before & 1u) return;
    std::array<float, kNumHostParams> values;
    for (int s = 0; s < kNumHostParams; ++s) values[s] = hostParamValue (s);
    if (before != editSequence.load (std::memory_order_acquire)) return;
    for (int s = 0; s < kNumHostParams; ++s)
        core.syncHostTarget (coreIndexForHostSlot (s), values[s]);
}

void EvoProcessor::dispatchNote (Source source, int pitch, float velocity) noexcept
{
    auto& held = owners[(size_t) pitch];
    if (velocity > 0.f)
    {
        // Preserve same-source retriggers, but never retrigger another owner's voice.
        if ((held & ~source) == 0) core.noteOn (pitch, velocity);
        held |= source;
    }
    else if (held & source)
    {
        held &= ~source;
        if (! held) core.noteOff (pitch);
    }
}

void EvoProcessor::dispatchMidiMessage (const juce::MidiMessage& m) noexcept
{
    if (m.isNoteOnOrOff())
    {
        if (m.isNoteOn() && previewPitch >= 0)
        {
            dispatchNote (page, previewPitch, 0.f);
            previewPitch = -1;
        }
        dispatchNote (midiInput, m.getNoteNumber(), m.isNoteOn() ? m.getFloatVelocity() : 0.f);
    }
    else if (m.isAllSoundOff())
    {
        previewPitch = -1;
        owners.fill (0);
        core.allSoundOff();
    }
    else if (m.isAllNotesOff())
    {
        if (std::none_of (owners.begin(), owners.end(), [] (auto mask) { return mask & page; }))
        {
            owners.fill (0);
            core.allNotesOff();
        }
        else
        {
            core.setSustainPedal (false);
            for (int pitch = 0; pitch < 128; ++pitch) dispatchNote (midiInput, pitch, 0.f);
        }
    }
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
    if (n <= 0 || buffer.getNumChannels() == 0) return;

    syncHostParamsToCore();
    {
        const auto queued = noteQueue.read (noteQueue.getNumReady());
        bool checkedMidi = false, incomingAttack = false;
        queued.forEach ([&] (int i) {
            const auto& event = notes[(size_t) i];
            if (event.automatic && event.velocity > 0.f)
            {
                if (core.previewBusy() || std::any_of (owners.begin(), owners.end(),
                        [] (auto mask) { return mask != 0; })) return;
                // Scan at most once, and only for an otherwise playable preview.
                if (! checkedMidi)
                {
                    checkedMidi = true;
                    for (const auto meta : midi)
                        if (meta.numBytes == 3 && meta.getMessage().isNoteOn()) { incomingAttack = true; break; }
                }
                if (incomingAttack) return;
                previewPitch = event.note;
            }
            else if (previewPitch == event.note)
            {
                previewPitch = -1;
                if (event.velocity > 0.f) return; // explicit key now owns the sounding preview
            }
            dispatchNote (page, event.note, event.velocity);
        });
    }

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
            core.renderPendingBlock (L + cursor, R + cursor, evSample - cursor);
            cursor = evSample;
        }
        if (meta.numBytes <= 3) dispatchMidiMessage (meta.getMessage());
    }
    if (cursor < n)
        core.renderPendingBlock (L + cursor, R + cursor, n - cursor);
}

namespace
{
bool number (const juce::var& v)
{
    return (v.isInt() || v.isInt64() || v.isDouble()) && std::isfinite ((float) (double) v);
}

bool indexIn (const juce::var& v, int count)
{
    return number (v) && (double) v >= 0 && (double) v < count && (double) v == std::floor ((double) v);
}

template<class Info>
bool validValue (const juce::var& v, const Info& info)
{
    if (! number (v)) return false;
    const auto value = (float) (double) v;
    return value >= info.min && value <= info.max && (info.type == 0 || std::floor (value) == value);
}

template<class Info>
float restoredValue (const juce::var& v, const Info& info)
{
    const float value = std::clamp ((float) (double) v, info.min, info.max);
    return info.type == 0 ? value : std::round (value);
}

bool validTarget (const juce::var& index, const evo::RackSpec& rack)
{
    if (! indexIn (index, evo::kNumParams + evo::kNumSlotParamIds)) return false;
    const int id = (int) index - evo::kNumParams;
    if (id < 0) return true;
    const int slot = id / evo::FX::kMaxSlotParams;
    return slot < rack.slotCount &&
           id % evo::FX::kMaxSlotParams < evo::FX::kTypes[rack.slots[slot].type].numParams;
}
}

int EvoProcessor::applyEdits (const juce::Array<juce::var>& args)
{
    const juce::ScopedLock lock (editLock);
    if (args.isEmpty() || ! args[0].isArray()) return -1;
    // Check under the same lock as recall, including calls queued before the editor timer fired.
    if (args.size() > 4 && (! number (args[4]) || (double) args[4] != stateRevision())) return -1;
    const auto& writes = *args[0].getArray();
    evo::RackSpec rack;
    const bool structural = args.size() > 1 && ! args[1].isVoid() && ! args[1].isUndefined();
    if (structural && ! decodeRack (args[1], rack)) return -1;
    for (const auto& w : writes)
    {
        const auto ramp = w.getProperty ("rampMs", 20.0);
        const auto& current = structural ? rack : core.rackSpec();
        if (! validTarget (w["index"], current) || ! number (ramp) || (double) ramp < 0) return -1;
        const int i = (int) w["index"];
        if (i < evo::kNumParams)
        {
            if (! validValue (w["value"], evo::kParams[i])) return -1;
        }
        else
        {
            const int id = i - evo::kNumParams;
            const auto& slot = current.slots[id / evo::FX::kMaxSlotParams];
            if (! validValue (w["value"], evo::FX::kTypes[slot.type].params[id % evo::FX::kMaxSlotParams])) return -1;
        }
    }
    editSequence.fetch_add (1);
    core.beginEdits();
    for (const auto& w : writes)
    {
        const int i = (int) w["index"];
        const float value = (float) (double) w["value"];
        core.setParamTarget (i, value, (float) (double) w.getProperty ("rampMs", 20.0));
    }
    if (structural) core.publishRack (rack);
    if (args.size() > 2 && args[2].isString()) patchJson = args[2].toString();
    if (args.size() > 3 && args[3].isString()) sessionJson = args[3].toString();
    core.endEdits();
    for (const auto& w : writes) notifyHostParam ((int) w["index"], (float) (double) w["value"], true);
    editSequence.fetch_add (1);
    updateMacroNames();
    return writes.size();
}

bool EvoProcessor::decodeRack (const juce::var& rack, evo::RackSpec& spec, bool restoring)
{
    if (! rack.isObject() || ! rack["slots"].isArray() || ! rack["rows"].isArray()) return false;
    if (auto* slots = rack.getProperty ("slots", juce::var()).getArray())
    {
        for (const auto& s : *slots)
        {
            if (spec.slotCount >= evo::kMaxSlots) return false;
            auto& slot = spec.slots[spec.slotCount];
            if (! indexIn (s["type"], (int) evo::FX::Type::COUNT) ||
                ! indexIn (s.getProperty ("bus", 0), evo::kMaxBuses) ||
                ! indexIn (s.getProperty ("band", 0), 4)) return false;
            slot.type = (int) s["type"];
            slot.bus = (int) s.getProperty ("bus", 0);
            slot.band = (int) s.getProperty ("band", 0);
            const auto* p = s["p"].getArray();
            const auto& type = evo::FX::kTypes[slot.type];
            // Browser edits use the exact arity. Native saved states include padding.
            if (! p || p->size() < type.numParams || p->size() > evo::FX::kMaxSlotParams) return false;
            for (int i = 0; i < p->size(); ++i)
            {
                const auto& value = (*p)[i];
                if (! number (value)) return false;
                if (i < type.numParams && ! restoring && ! validValue (value, type.params[i])) return false;
                slot.p[i] = restoring && i < type.numParams ? restoredValue (value, type.params[i])
                                                            : (float) (double) value;
            }
            ++spec.slotCount;
        }
    }
    if (auto* rows = rack.getProperty ("rows", juce::var()).getArray())
    {
        for (const auto& r : *rows)
        {
            if (spec.rowCount >= evo::kMaxRows) return false;
            if (! indexIn (r["source"], evo::kNumModSources) || ! validTarget (r["target"], spec) ||
                ! number (r["amount"]) || ! number (r.getProperty ("curve", 0.0)) ||
                ! indexIn (r.getProperty ("aux", 0), evo::kNumModSources + 1)) return false;
            auto& row = spec.rows[spec.rowCount];
            row.source = (int) r.getProperty ("source", 0);
            row.target = (int) r.getProperty ("target", -1);
            row.amount = (float) (double) r.getProperty ("amount", 0.0);
            row.curve = std::clamp ((float) (double) r.getProperty ("curve", 0.0), -1.0f, 1.0f);
            row.aux = std::clamp ((int) r.getProperty ("aux", 0), 0, evo::kNumModSources);
            row.bypass = (bool) r.getProperty ("bypass", false);
            ++spec.rowCount;
        }
    }
    return true;
}

void EvoProcessor::getStateInformation (juce::MemoryBlock& dest)
{
    const juce::ScopedLock lock (editLock);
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
    // Standalone opens fresh on the initial ("Start Over") patch instead of restoring
    // JUCE's auto-saved last session from EVO.settings on launch. Explicit state loads
    // after launch and all DAW project recall (VST3/AU) work normally.
    if (wrapperType == wrapperType_Standalone && ! standaloneHasOpenedEditor.load (std::memory_order_acquire)) return;
    if (data == nullptr || size <= 0) return;
    const auto v = juce::JSON::parse (juce::String::fromUTF8 ((const char*) data, size));
    if (! v.isObject()) return;
    // Unversioned and v1 projects share the v2 positional layout. Never guess a newer layout.
    const auto version = v.getProperty ("version", 1);
    if (! indexIn (version, 3) || (int) version < 1) return;

    evo::RackSpec rack;
    const bool hasRack = decodeRack (v["rack"], rack, true);
    const auto* params = v["params"].getArray();
    const int count = params ? std::min (params->size(), evo::kNumParams) : 0;
    bool hasParams = false;
    for (int i = 0; i < count; ++i) hasParams |= number ((*params)[i]);
    if (! hasRack && ! hasParams && ! v["patch"].isString() && ! v["session"].isString()) return;

    const juce::ScopedLock lock (editLock);
    editSequence.fetch_add (1);
    core.beginEdits();
    if (v["patch"].isString()) patchJson = v["patch"].toString();
    if (v["session"].isString()) sessionJson = v["session"].toString();
    else if (v["patch"].isString()) sessionJson.clear();
    for (int i = 0; i < count; ++i)
    {
        const auto& value = (*params)[i];
        if (! number (value)) continue;
        const float val = restoredValue (value, evo::kParams[i]);
        core.setParamTarget (i, val, 0.f);
        notifyHostParam (i, val, false);
    }
    if (hasRack) core.publishRack (rack);
    core.endEdits();
    editSequence.fetch_add (1);
    recalled.fetch_add (1, std::memory_order_release);
    updateMacroNames();
}

juce::AudioProcessorEditor* EvoProcessor::createEditor()
{
    standaloneHasOpenedEditor.store (true, std::memory_order_release);
    return new EvoEditor (*this);
}

juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter() { return new EvoProcessor(); }
