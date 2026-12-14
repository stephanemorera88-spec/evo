// After the macOS Release Standalone build, from the repo root:
// clang++ -std=c++20 -O2 -DNDEBUG -DJUCE_GLOBAL_MODULE_SETTINGS_INCLUDED=1 -DJUCE_STANDALONE_APPLICATION=1 \
//   -DJUCE_WEB_BROWSER=1 -DJUCE_USE_CURL=0 -Ivendor/JUCE/modules -Iplugin -Idsp plugin/test/held_midi.cpp \
//   build-preview/EVO_artefacts/Release/libEVO_SharedCode.a build-preview/libEvoWebAssets.a \
//   -framework CoreAudioKit -framework DiscRecording -framework WebKit -framework Metal -framework MetalKit \
//   -framework CoreAudio -framework CoreMIDI -framework QuartzCore -framework AudioToolbox -framework Cocoa \
//   -framework Foundation -framework IOKit -framework Security -framework Accelerate -o build-preview/held_midi
// EVO_PROCESSOR_TEST=./build-preview/held_midi node --test web/test/page-controller.test.mjs
// The page supplies the actual bridge transactions, including rack-only edits.
#include "PluginProcessor.h"
#include <iostream>
#include <stdexcept>

namespace
{
using Audio = std::vector<float>;

void require (bool ok, const juce::String& what)
{
    if (! ok) throw std::runtime_error (what.toStdString());
}

void apply (EvoProcessor& processor, const juce::var& event)
{
    if (event.hasProperty ("note"))
        require (processor.queueNote ((int) event["note"], (float) (double) event["velocity"],
                                      (bool) event["automatic"]), "queueNote failed");
    else
    {
        const auto& args = *event["args"].getArray();
        require (processor.applyEdits (args) == args[0].size(), "applyEdits rejected page transaction");
    }
}

// Re-render the identical prefix with one event omitted. A preview or its
// release must be sample-identical to doing nothing, even at the MIDI pitch.
Audio replay (const juce::Array<juce::var>& trace, int pitch, int omit)
{
    auto processor = std::make_unique<EvoProcessor>();
    constexpr int block = 256;
    processor->prepareToPlay (48000, block);
    juce::AudioBuffer<float> buffer (2, block);
    juce::MidiBuffer midi;
    Audio result;
    midi.addEvent (juce::MidiMessage::noteOn (1, pitch, 0.85f), 0);
    for (int i = 0; i < trace.size(); ++i)
    {
        if (i == omit) result.clear();
        else
        {
            apply (*processor, trace[i]);
            if (i + 1 < trace.size() && trace[i + 1]["step"] == trace[i]["step"]) continue;
        }
        for (int b = 0; b < 96; ++b)
        {
            processor->processBlock (buffer, midi);
            midi.clear();
            require (buffer.getRMSLevel (0, 0, block) > 1.e-6f, trace[i]["step"].toString() + " silent");
            auto* l = buffer.getReadPointer (0);
            result.insert (result.end(), l, l + block);
        }
        require (processor->features().voices == 1, trace[i]["step"].toString() + " lost or added a voice");
        if (i == omit) return result;
    }
    midi.addEvent (juce::MidiMessage::noteOff (1, pitch), 0);
    for (int b = 0; b < 400; ++b) { processor->processBlock (buffer, midi); midi.clear(); }
    require (processor->features().voices == 0, "stuck after MIDI release");
    return result;
}
}

int main()
{
    try
    {
        juce::ScopedJuceInitialiser_GUI juceInit;
        std::string line;
        std::getline (std::cin, line);
        const auto data = juce::JSON::parse (juce::String::fromUTF8 (line.c_str()));
        require (data["events"].isArray(), "invalid trace");
        const auto& trace = *data["events"].getArray();
        const int pitch = (int) data["pitch"];
        const auto live = replay (trace, pitch, -1);
        int step = 0;
        for (int i = 1; i < trace.size(); ++i)
        {
            if (trace[i]["step"] == trace[i - 1]["step"]) continue;
            ++step;
            const auto reference = replay (trace, pitch, i);
            double diff = 0, energy = 0;
            for (size_t j = 0; j < reference.size(); ++j)
            {
                const float delta = live[(size_t) step * reference.size() + j] - reference[j];
                diff += delta * delta;
                energy += reference[j] * reference[j];
            }
            const auto label = trace[i]["step"].toString();
            const double relative = std::sqrt (diff / energy);
            std::cout << label << " relative change " << relative << '\n';
            require (trace[i].hasProperty ("note") ? relative == 0.0 : relative > 1.e-3, label);
        }
        return 0;
    }
    catch (const std::exception& error) { std::cerr << error.what() << '\n'; return 1; }
}
