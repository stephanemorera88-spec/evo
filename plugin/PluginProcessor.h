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
    bool isBusesLayoutSupported (const BusesLayout&) const override;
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
    unsigned stateRevision() const noexcept { return recalled.load (std::memory_order_acquire); }
    int applyEdits (const juce::Array<juce::var>&);
    bool beginHostGesture (int coreIndex);
    bool endHostGesture (int coreIndex);
    void endAllHostGestures();
    juce::String getPatchJson() const { const juce::ScopedLock lock (editLock); return patchJson; }
    juce::String getSessionJson() const { const juce::ScopedLock lock (editLock); return sessionJson; }
    evo::Features features() const { return core.getFeatures(); }
    float hostParamValue (int slot) const;
    void releasePageNotes() noexcept;
    bool queueNote (int note, float velocity, bool automatic = false) noexcept;

private:
    struct Note { int note; float velocity; bool automatic; };
    std::array<Note, 256> notes {};
    juce::AbstractFifo noteQueue { 256 };
    // Only the message-thread producer touches the release reservations.
    std::array<bool, 128> auditionHeld {};
    int reservedReleases = 0;

    // Audio thread only. A shared pitch has one sounding voice, even in mono.
    enum Source : unsigned char { page = 1, midiInput = 2 };
    std::array<unsigned char, 128> owners {};
    int previewPitch = -1; // audio thread only
    void dispatchNote (Source, int pitch, float velocity) noexcept;
    mutable juce::CriticalSection editLock; // only editor and state operations
    std::atomic<unsigned> recalled { 0 };
    std::atomic<unsigned> editSequence { 0 };
    static bool decodeRack (const juce::var&, evo::RackSpec&, bool restoring = false);
    static int coreIndexForHostSlot (int slot) noexcept;
    static int hostSlotForCoreIndex (int coreIndex) noexcept;
    void notifyHostParam (int coreIndex, float value, bool gesture);
    void syncHostParamsToCore() noexcept;
    void dispatchMidiMessage (const juce::MidiMessage& m) noexcept;
    void updateMacroNames();   // from patchJson; "Macro N" where the patch names none

    evo::Core core;
    std::array<juce::AudioParameterFloat*, kNumHostParams> hostParams {};
    std::array<bool, kNumHostParams> openGestures {}; // message thread only
    std::atomic<bool> standaloneHasOpenedEditor { false };
    std::array<MacroParameter*, kNumMacros> macroParams {};
    juce::String patchJson;
    juce::String sessionJson;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (EvoProcessor)
};
