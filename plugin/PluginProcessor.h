#pragma once
#include <juce_audio_utils/juce_audio_utils.h>
#include "EvoCore.h"
#include <array>
#include <atomic>

// The processor owns the DSP core (dsp/EvoCore.h) and exposes nine fixed host-automatable
// parameters (macro1..macro8 plus master_level, see docs/adr/0002-daw-macro-parameter-seam.md).
// It also keeps a numeric copy (parameter shadow + rack spec) so DAW state restores headless,
// plus patchJson and sessionJson so closing and reopening the editor preserves undo history and focus.
// A macro host parameter whose name follows the patch's macro name. The id, range and index never change, so
// automation written against "macro1" still binds; only the text the host shows does.
class MacroParameter : public juce::AudioParameterFloat
{
public:
    MacroParameter (const juce::String& id, const juce::String& initialName)
        : juce::AudioParameterFloat (juce::ParameterID { id, 1 }, initialName, 0.0f, 1.0f, 0.0f), shownName (initialName) {}

    juce::String getName (int maximumStringLength) const override
    {
        const juce::SpinLock::ScopedLockType lock (nameLock);
        return shownName.substring (0, maximumStringLength);
    }
    // Returns true when the name changed.
    bool setShownName (const juce::String& n)
    {
        const juce::SpinLock::ScopedLockType lock (nameLock);
        if (n == shownName) return false;
        shownName = n;
        return true;
    }

private:
    mutable juce::SpinLock nameLock;
    juce::String shownName;
};

class EvoProcessor : public juce::AudioProcessor
{
public:
    static constexpr int kNumMacros = 8;
    static constexpr int kMasterSlot = kNumMacros;
    static constexpr int kNumHostParams = kNumMacros + 1;

    EvoProcessor();
    ~EvoProcessor() override = default;

    void prepareToPlay (double sampleRate, int samplesPerBlock) override;
    void releaseResources() override {}
    void processBlock (juce::AudioBuffer<float>&, juce::MidiBuffer&) override;

    juce::AudioProcessorEditor* createEditor() override;
    bool hasEditor() const override { return true; }

    const juce::String getName() const override { return "EVO"; }
    bool acceptsMidi() const override { return true; }
    bool producesMidi() const override { return false; }
    bool isMidiEffect() const override { return false; }
    double getTailLengthSeconds() const override { return 3.0; }

    int getNumPrograms() override { return 1; }
    int getCurrentProgram() override { return 0; }
    void setCurrentProgram (int) override {}
    const juce::String getProgramName (int) override { return {}; }
    void changeProgramName (int, const juce::String&) override {}

    void getStateInformation (juce::MemoryBlock&) override;
    void setStateInformation (const void*, int) override;

    // Message thread API used by the editor.
    int applyWrites (const juce::var& writes);          // [{index, value, rampMs}]
    bool applyRack (const juce::var& rack);             // {slots:[{type, bus, band, p:[...]}], rows:[{source, target, amount, curve, aux, bypass}]}
    void setPatchJson (const juce::String& s) { patchJson = s; updateMacroNames(); }
    juce::String getPatchJson() const { return patchJson; }
    void setSessionJson (const juce::String& s) { sessionJson = s; }
    juce::String getSessionJson() const { return sessionJson; }
    evo::Features features() const { return core.getFeatures(); }
    float shadowValue (int index) const { return core.shadowValue (index); }
    float hostParamValue (int slot) const;

    juce::MidiMessageCollector midiCollector;

private:
    static int coreIndexForHostSlot (int slot) noexcept;
    static int hostSlotForCoreIndex (int coreIndex) noexcept;
    void notifyHostParam (int coreIndex, float value, bool gesture);
    void syncHostParamsToCore() noexcept;
    void dispatchMidiMessage (const juce::MidiMessage& m) noexcept;
    void updateMacroNames();   // from patchJson; "Macro N" where the patch names none

    evo::Core core;
    std::array<juce::AudioParameterFloat*, kNumHostParams> hostParams {};
    std::array<MacroParameter*, kNumMacros> macroParams {};
    std::array<float, kNumHostParams> lastHostValues {};                    // audio thread only
    std::array<std::atomic<float>, kNumHostParams> uiWrittenHostValues {};  // message -> audio handshake
    juce::String patchJson;
    juce::String sessionJson;
    double currentSampleRate = 48000.0;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (EvoProcessor)
};
