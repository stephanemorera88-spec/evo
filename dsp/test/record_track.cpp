// Offline 60 Hz feature recorder for creature tracks. Shares test_common.h with render_test.cpp.
// Build: clang++ -std=c++20 -O2 -I dsp dsp/test/record_track.cpp -o <out_bin>
// Usage: <out_bin> <spec.txt> <out.jsonl>
#include "test_common.h"
#include <algorithm>
#include <fstream>
#include <sstream>

struct ScheduledNote { float onSec = 0.f, offSec = 0.f; int midi = 48; float vel = 0.8f; bool started = false, ended = false; };

static std::string fmt4 (float v)
{
    if (! std::isfinite (v) || std::abs (v) < 5e-5f) return "0";
    char buf[32];
    std::snprintf (buf, sizeof (buf), "%.4f", (double) v);
    std::string s (buf);
    while (s.size() > 1 && s.find ('.') != std::string::npos && s.back() == '0') s.pop_back();
    if (! s.empty() && s.back() == '.') s.pop_back();
    return s == "-0" ? "0" : s;
}

int main (int argc, char** argv)
{
    if (argc < 3) { std::fprintf (stderr, "usage: record_track <spec.txt> <out.jsonl>\n"); return 2; }
    std::ifstream in (argv[1]);
    if (! in) { std::fprintf (stderr, "cannot open %s\n", argv[1]); return 2; }

    Patch patch;
    RenderOpts opts;
    opts.sr = 48000.f;
    opts.block = 256;
    float durationSec = 7.f;
    double bpm = 120.0;
    std::vector<ScheduledNote> notes;

    std::string line;
    while (std::getline (in, line))
    {
        if (line.empty() || line[0] == '#') continue;
        std::istringstream ss (line);
        std::string kind;
        ss >> kind;
        if (kind == "DURATION") ss >> durationSec;
        else if (kind == "TEMPO") ss >> bpm;
        else if (kind == "S") { int idx = -1; float v = 0.f; ss >> idx >> v; if (idx >= 0 && idx < kNumParams) setStatic (patch, kParams[idx].id, v); }
        else if (kind == "K")
        {
            RackSpec::Slot s; int np = 0;
            ss >> s.type >> s.bus >> s.band >> np;
            for (int k = 0; k < np && k < FX::kMaxSlotParams; ++k) ss >> s.p[k];
            if (patch.rack.slotCount < kMaxSlots) patch.rack.slots[patch.rack.slotCount++] = s;
        }
        else if (kind == "R")
        {
            RackSpec::Row r; int byp = 0;
            ss >> r.source >> r.target >> r.amount >> r.curve >> r.aux >> byp;
            r.bypass = byp != 0;
            if (patch.rack.rowCount < kMaxRows) patch.rack.rows[patch.rack.rowCount++] = r;
        }
        else if (kind == "NOTE")
        {
            ScheduledNote n;
            ss >> n.onSec >> n.offSec >> n.midi >> n.vel;
            notes.push_back (n);
        }
    }

    auto core = makeCore (patch, opts);
    core->tempo = bpm;

    const int stepSamples = (int) std::round (opts.sr / 60.f); // 800 samples at 48 kHz
    const int totalFrames = std::max (1, (int) std::round (durationSec * 60.f));
    std::vector<float> L ((size_t) stepSamples), R ((size_t) stepSamples);

    std::ofstream out (argv[2]);
    if (! out) { std::fprintf (stderr, "cannot write %s\n", argv[2]); return 2; }

    for (int frame = 0; frame < totalFrames; ++frame)
    {
        const float tSec = (float) frame / 60.f;
        for (auto& n : notes)
        {
            if (! n.started && tSec + 1e-5f >= n.onSec) { core->noteOn (n.midi, n.vel); n.started = true; }
            if (n.started && ! n.ended && tSec + 1e-5f >= n.offSec) { core->noteOff (n.midi); n.ended = true; }
        }
        runCore (*core, L, R, 0, stepSamples, opts.block);
        const Features f = core->getFeatures();
        out << "{\"frame\":" << frame
            << ",\"rms\":" << fmt4 (f.rms)
            << ",\"peak\":" << fmt4 (f.peak)
            << ",\"voices\":" << f.voices
            << ",\"sub\":" << fmt4 (f.sub)
            << ",\"bass\":" << fmt4 (f.bass)
            << ",\"lowMid\":" << fmt4 (f.lowMid)
            << ",\"mid\":" << fmt4 (f.mid)
            << ",\"presence\":" << fmt4 (f.presence)
            << ",\"air\":" << fmt4 (f.air)
            << ",\"lowMidRatioDb\":" << fmt4 (f.lowMidRatioDb)
            << ",\"crest\":" << fmt4 (f.crest)
            << ",\"correlationLow\":" << fmt4 (f.correlationLow)
            << ",\"brightness\":" << fmt4 (f.brightness)
            << ",\"drive\":" << fmt4 (f.drive)
            << ",\"cutoffNorm\":" << fmt4 (f.cutoffNorm)
            << ",\"widthNorm\":" << fmt4 (f.widthNorm)
            << ",\"edge\":" << fmt4 (f.edge)
            << ",\"warmth\":" << fmt4 (f.warmth)
            << ",\"drift\":" << fmt4 (f.drift)
            << ",\"detune\":" << fmt4 (f.detune)
            << ",\"warp\":" << fmt4 (f.warp)
            << ",\"resonance\":" << fmt4 (f.resonance)
            << ",\"space\":" << fmt4 (f.space)
            << ",\"spread\":" << fmt4 (f.spread)
            << ",\"wobble\":" << fmt4 (f.wobble)
            << ",\"lfoRate\":" << fmt4 (f.lfoRate)
            << ",\"rackCutoff\":" << fmt4 (f.rackCutoff)
            << ",\"tempo\":" << fmt4 (f.tempo)
            << ",\"lfoOut\":[";
        for (int l = 0; l < kNumLfos; ++l) out << (l ? "," : "") << fmt4 (f.lfoOut[l]);
        out << "],\"lfoPh\":[";
        for (int l = 0; l < kNumLfos; ++l) out << (l ? "," : "") << fmt4 (f.lfoPh[l]);
        out << "],\"envOut\":[";
        for (int e = 0; e < kNumEnvs; ++e) out << (e ? "," : "") << fmt4 (f.envOut[e]);
        out << "]}\n";
    }
    return 0;
}
