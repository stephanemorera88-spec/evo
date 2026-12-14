#pragma once
#include <juce_gui_extra/juce_gui_extra.h>
#include "PluginProcessor.h"
#include "WebAssets.h"

class EvoEditor : public juce::AudioProcessorEditor, private juce::Timer
{
public:
    explicit EvoEditor (EvoProcessor&);
    ~EvoEditor() override;

    void paint (juce::Graphics&) override;
    void resized() override;

private:
    void timerCallback() override;
    std::optional<juce::WebBrowserComponent::Resource> getResource (const juce::String& url);
    void applyEdits (const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion complete);
    void getPatch (const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion complete);
    void getSession (const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion complete);
    void getHostParams (const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion complete);
    void noteEvent (const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion complete, bool on);

    EvoProcessor& proc;
    unsigned pageRevision;
    const evo::WebAssets assets;
    juce::WebBrowserComponent web;
    juce::int64 frame = 0;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (EvoEditor)
};
