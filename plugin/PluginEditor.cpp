#include "PluginEditor.h"
#include "PageLog.h"
#include "BinaryData.h"
#include "WebAssetTable.h"

namespace
{
bool validGesture (const juce::Array<juce::var>& args, unsigned revision)
{
    if (args.size() != 2 || (double) args[1] != revision) return false;
    const auto& index = args[0];
    return (index.isInt() || index.isInt64() || index.isDouble())
        && (double) index >= 0 && (double) index < evo::kNumParams && (double) index == (int) index;
}
}

EvoEditor::EvoEditor (EvoProcessor& p)
    : AudioProcessorEditor (&p), proc (p), pageRevision (p.stateRevision()),
      web (juce::WebBrowserComponent::Options{}
               .withNativeIntegrationEnabled()
               .withInitialisationData ("isStandalone", p.wrapperType == juce::AudioProcessor::wrapperType_Standalone)
               .withNativeFunction ("getRevision", [this] (auto&, auto complete) { complete ((double) proc.stateRevision()); })
               .withNativeFunction ("beginHostGesture", [this] (auto& args, auto complete) {
                   complete (validGesture (args, proc.stateRevision()) && proc.beginHostGesture ((int) args[0]));
               })
               .withNativeFunction ("endHostGesture", [this] (auto& args, auto complete) {
                   complete (validGesture (args, proc.stateRevision()) && proc.endHostGesture ((int) args[0]));
               })
               .withNativeFunction ("applyEdits",    [this] (auto& args, auto complete) { applyEdits (args, complete); })
               .withNativeFunction ("getPatch",      [this] (auto& args, auto complete) { getPatch (args, complete); })
               .withNativeFunction ("getSession",    [this] (auto& args, auto complete) { getSession (args, complete); })
               .withNativeFunction ("getHostParams", [this] (auto& args, auto complete) { getHostParams (args, complete); })
               .withNativeFunction ("log",           [] (auto& args, auto complete)
                {
                    static const std::filesystem::path logFile = juce::File::getSpecialLocation (juce::File::userHomeDirectory)
                        .getChildFile ("Library/Logs/EVO/page.log").getFullPathName().toRawUTF8();
                    const auto line = juce::Time::getCurrentTime().formatted ("%H:%M:%S ") + (args.size() > 0 ? args[0].toString() : juce::String()) + "\n";
                    complete (evo::appendPageLog (logFile, line.toRawUTF8()));
                })
               .withNativeFunction ("noteOn",     [this] (auto& args, auto complete) { noteEvent (args, complete, true); })
               .withNativeFunction ("noteOff",    [this] (auto& args, auto complete) { noteEvent (args, complete, false); })
               .withResourceProvider ([this] (const auto& url) { return getResource (url); }))
{
    addAndMakeVisible (web);
    web.goToURL (juce::WebBrowserComponent::getResourceProviderRoot());
    setResizable (true, true);
    setSize (1120, 700); // the creature layout assumes about 700 px tall; at 600 the echo line covers the feet
    startTimerHz (60);
}

EvoEditor::~EvoEditor()
{
    stopTimer();
    proc.endAllHostGestures();
    proc.releasePageNotes();
}

void EvoEditor::paint (juce::Graphics& g) { g.fillAll (juce::Colours::black); }
void EvoEditor::resized() { web.setBounds (getLocalBounds()); }

void EvoEditor::timerCallback()
{
    const auto revision = proc.stateRevision();
    if (revision != pageRevision)
    {
        pageRevision = revision;
        proc.endAllHostGestures();
        proc.releasePageNotes();
        web.refresh();
        return;
    }
    const auto f = proc.features();
    auto* o = new juce::DynamicObject();
    o->setProperty ("frame", (double) frame++);
    o->setProperty ("rms", f.rms); o->setProperty ("peak", f.peak); o->setProperty ("voices", f.voices);
    o->setProperty ("sub", f.sub); o->setProperty ("bass", f.bass); o->setProperty ("lowMid", f.lowMid); o->setProperty ("mid", f.mid); o->setProperty ("presence", f.presence); o->setProperty ("air", f.air);
    o->setProperty ("lowMidRatioDb", f.lowMidRatioDb); o->setProperty ("crest", f.crest); o->setProperty ("correlationLow", f.correlationLow); o->setProperty ("brightness", f.brightness);
    o->setProperty ("drive", f.drive); o->setProperty ("cutoffNorm", f.cutoffNorm); o->setProperty ("widthNorm", f.widthNorm); o->setProperty ("edge", f.edge);
    o->setProperty ("level", proc.hostParamValue (EvoProcessor::kMasterSlot));
    juce::Array<juce::var> macros;
    for (int m = 0; m < EvoProcessor::kNumMacros; ++m) macros.add ((double) proc.hostParamValue (m));
    o->setProperty ("macros", macros);
    o->setProperty ("warmth", (double) f.warmth);
    o->setProperty ("drift", (double) f.drift);
    o->setProperty ("detune", (double) f.detune);
    o->setProperty ("warp", (double) f.warp);
    o->setProperty ("resonance", (double) f.resonance);
    o->setProperty ("space", (double) f.space);
    o->setProperty ("spread", (double) f.spread);
    o->setProperty ("wobble", (double) f.wobble);
    o->setProperty ("lfoRate", (double) f.lfoRate);
    o->setProperty ("rackCutoff", (double) f.rackCutoff);
    o->setProperty ("sampleEnd", (double) f.sampleEnd);
    o->setProperty ("sampleRate", (double) f.sampleRate);
    o->setProperty ("windowSamples", (double) f.windowSamples);
    o->setProperty ("tempo", f.tempo);
    o->setProperty ("lfo1Out", f.lfo1Out);
    juce::Array<juce::var> lfoOutArr, lfoPhArr, envOutArr;
    lfoOutArr.ensureStorageAllocated (evo::kNumLfos);
    lfoPhArr.ensureStorageAllocated (evo::kNumLfos);
    for (int l = 0; l < evo::kNumLfos; ++l) { lfoOutArr.add ((double) f.lfoOut[l]); lfoPhArr.add ((double) f.lfoPh[l]); }
    envOutArr.ensureStorageAllocated (evo::kNumEnvs);
    for (int e = 0; e < evo::kNumEnvs; ++e) envOutArr.add ((double) f.envOut[e]);
    o->setProperty ("lfoOut", lfoOutArr);
    o->setProperty ("lfoPh", lfoPhArr);
    o->setProperty ("envOut", envOutArr);
    web.emitEventIfBrowserIsVisible ("features", juce::var (o));
}

// applyEdits(writes, rackOrNull, patchJson, sessionJsonOrNull) -> number of writes applied
void EvoEditor::applyEdits (const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion complete)
{
    complete (args.size() == 5 ? proc.applyEdits (args) : -1);
}

void EvoEditor::getPatch (const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion complete)
{
    // Base64, decoded by fromBase64 in web/app.mjs. See the note there.
    complete (juce::Base64::toBase64 (proc.getPatchJson()));
}

void EvoEditor::getSession (const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion complete)
{
    complete (juce::Base64::toBase64 (proc.getSessionJson()));
}

void EvoEditor::getHostParams (const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion complete)
{
    auto* o = new juce::DynamicObject();
    juce::Array<juce::var> macros;
    for (int m = 0; m < EvoProcessor::kNumMacros; ++m) macros.add ((double) proc.hostParamValue (m));
    o->setProperty ("macros", macros);
    o->setProperty ("level", (double) proc.hostParamValue (EvoProcessor::kMasterSlot));
    complete (juce::var (o));
}

void EvoEditor::noteEvent (const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion complete, bool on)
{
    if ((args.size() != 3 && args.size() != 4) || (double) args[2] != proc.stateRevision()) { complete (false); return; }
    const int note = args.size() > 0 ? (int) args[0] : 60;
    const float vel = args.size() > 1 ? (float) (double) args[1] : 0.8f;
    const bool automatic = on && args.size() == 4 && (bool) args[3];
    complete (proc.queueNote (note, on ? vel : 0.f, automatic));
}

std::optional<juce::WebBrowserComponent::Resource> EvoEditor::getResource (const juce::String& url)
{
    const auto rawPath = url == "/" ? juce::String ("index.html") : url.fromFirstOccurrenceOf ("/", false, false);
    const auto path = rawPath.upToFirstOccurrenceOf ("?", false, false).upToFirstOccurrenceOf ("#", false, false);
    for (const auto& asset : kEvoWebAssets)
    {
        if (path == asset.urlPath)
        {
            std::vector<std::byte> v ((size_t) asset.size);
            std::memcpy (v.data(), asset.data, (size_t) asset.size);
            return juce::WebBrowserComponent::Resource { std::move (v), juce::String (asset.mime) };
        }
    }
    return std::nullopt;
}
