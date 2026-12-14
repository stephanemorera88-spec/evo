// Offline render-and-profile check for the 20-patch starter factory preset bank.
// Reuses dsp/test/test_common.h (no JUCE, no CMake build).
//
// Build and run from the repo root (or into a temp dir):
//   node lang/factory-preset-cases.mjs > /tmp/factory_presets.txt
//   clang++ -std=c++20 -O2 -I dsp dsp/test/factory_presets_test.cpp -o /tmp/factory_presets_test
//   /tmp/factory_presets_test /tmp/factory_presets.txt

#include "test_common.h"
#include <algorithm>
#include <fstream>
#include <set>
#include <sstream>

struct PresetSpec
{
    int index = 0;
    std::string id;
    std::string category;
    std::string name;
    std::vector<int> notes;
    Patch patch;
};

struct PresetProfile
{
    int index = 0;
    std::string id;
    std::string category;
    std::string name;
    bool finite = true;
    bool silent = false;
    bool over0dbfs = false;
    bool macrosAudible = false;
    float peakLinear = 0.f;
    float peakDbfs = -120.f;
    float rmsDbfs = -120.f;
    float centroidHz = 0.f;
    float brightness = 0.f;
    float stereoWidth = 0.f;
    float widthNorm = 0.f;
    float mud = 0.f;
    float phase = 0.f;
    float strain = 0.f;
    float harmony = 0.f;
    std::string flawTag;
    std::vector<float> refRender;
};

static Patch withMacrosAt (const Patch& base, float macroVal)
{
    Patch q = base;
    for (int m = 1; m <= 8; ++m)
        setStatic (q, "macro" + std::to_string (m) + ".value", macroVal);
    return q;
}

static void inspectSamples (const std::vector<float>& buf, bool& finite, float& peak)
{
    for (float x : buf)
    {
        if (! std::isfinite (x)) finite = false;
        else peak = std::max (peak, std::abs (x));
    }
}

// Slices a 16384-sample window centered on the strongest energy block so both fast plucks
// and slow-attack pads are measured by test_common.h's FFT measure() while sounding.
static Metrics measureActiveWindow (const std::vector<float>& L, const std::vector<float>& R, float sr)
{
    const int N = 16384;
    if ((int) L.size() <= N) return measure (L, R, sr);

    const int hop = 2048;
    double bestE = -1.0;
    int bestOff = 0;
    for (int off = 0; off + N <= (int) L.size(); off += hop)
    {
        double e = 0.0;
        for (int i = 0; i < N; i += 4)
        {
            const double m = 0.5 * ((double) L[(size_t) (off + i)] + R[(size_t) (off + i)]);
            e += m * m;
        }
        if (e > bestE) { bestE = e; bestOff = off; }
    }
    std::vector<float> subL (L.begin() + bestOff, L.begin() + bestOff + N);
    std::vector<float> subR (R.begin() + bestOff, R.begin() + bestOff + N);
    return measure (subL, subR, sr);
}

int main (int argc, char** argv)
{
    if (argc < 2)
    {
        std::fprintf (stderr, "usage: factory_presets_test <cases.txt>\n");
        return 2;
    }
    std::ifstream in (argv[1]);
    if (! in)
    {
        std::fprintf (stderr, "cannot open %s\n", argv[1]);
        return 2;
    }

    std::vector<PresetSpec> specs;
    PresetSpec cur;
    bool inPreset = false;
    std::string line;
    while (std::getline (in, line))
    {
        if (line.empty() || line[0] == '#') continue;
        if (line.rfind ("PRESET ", 0) == 0)
        {
            cur = {};
            inPreset = true;
            const std::string rest = line.substr (7);
            const size_t t1 = rest.find ('\t');
            const size_t t2 = t1 == std::string::npos ? std::string::npos : rest.find ('\t', t1 + 1);
            const size_t t3 = t2 == std::string::npos ? std::string::npos : rest.find ('\t', t2 + 1);
            if (t1 != std::string::npos && t2 != std::string::npos && t3 != std::string::npos)
            {
                cur.index = std::atoi (rest.substr (0, t1).c_str());
                cur.id = rest.substr (t1 + 1, t2 - t1 - 1);
                cur.category = rest.substr (t2 + 1, t3 - t2 - 1);
                cur.name = rest.substr (t3 + 1);
            }
            continue;
        }
        if (! inPreset) continue;
        if (line == "END")
        {
            if (cur.notes.empty()) cur.notes.push_back (48);
            specs.push_back (std::move (cur));
            inPreset = false;
            continue;
        }
        std::istringstream ss (line);
        std::string kind;
        ss >> kind;
        if (kind == "NOTES")
        {
            int midi = 48;
            while (ss >> midi) cur.notes.push_back (midi);
        }
        else if (kind == "S")
        {
            int idx = -1; float v = 0.f;
            ss >> idx >> v;
            if (idx >= 0 && idx < kNumParams) setStatic (cur.patch, kParams[idx].id, v);
        }
        else if (kind == "K")
        {
            RackSpec::Slot s; int np = 0;
            ss >> s.type >> s.bus >> s.band >> np;
            for (int k = 0; k < np && k < FX::kMaxSlotParams; ++k) ss >> s.p[k];
            if (cur.patch.rack.slotCount < kMaxSlots) cur.patch.rack.slots[cur.patch.rack.slotCount++] = s;
        }
        else if (kind == "R")
        {
            RackSpec::Row r; int byp = 0;
            ss >> r.source >> r.target >> r.amount >> r.curve >> r.aux >> byp;
            r.bypass = byp != 0;
            if (cur.patch.rack.rowCount < kMaxRows) cur.patch.rack.rows[cur.patch.rack.rowCount++] = r;
        }
    }

    if (specs.size() != 20)
    {
        std::fprintf (stderr, "expected 20 factory presets, got %zu\n", specs.size());
        return 1;
    }

    std::vector<PresetProfile> profiles;
    profiles.reserve (specs.size());

    int silentCount = 0;
    int nonFiniteCount = 0;
    int over0dbfsCount = 0;
    int silentMacrosCount = 0;

    RenderOpts refOpts;
    refOpts.sr = 48000.f;
    refOpts.block = 256;
    refOpts.heldSec = 1.6f;
    refOpts.tailSec = 0.6f;
    refOpts.note = 48;

    for (const auto& sp : specs)
    {
        PresetProfile pr;
        pr.index = sp.index;
        pr.id = sp.id;
        pr.category = sp.category;
        pr.name = sp.name;

        // 1. Common C3 held reference render (for pairwise waveform distinctness & baseline safety)
        pr.refRender = renderPatch (sp.patch, Phrase::Held, refOpts);
        inspectSamples (pr.refRender, pr.finite, pr.peakLinear);

        // 2. Triad chord headroom check at C3
        const auto chordRender = renderPatch (sp.patch, Phrase::Chord, refOpts);
        inspectSamples (chordRender, pr.finite, pr.peakLinear);

        // 3. Macro sweep check (macros 1..8 at 0.5 must be audible and stay <= 0 dBFS)
        const auto macroRender = renderPatch (withMacrosAt (sp.patch, 0.5f), Phrase::Held, refOpts);
        inspectSamples (macroRender, pr.finite, pr.peakLinear);
        pr.macrosAudible = audible (relDiff (pr.refRender, macroRender));

        // 4. Musical audition render with 60 Hz feature telemetry + active-window FFT measurement
        RenderOpts audOpts = refOpts;
        const int stepSamples = 800; // 60 Hz at 48 kHz
        const int holdFrames = 132;  // 2.20 s hold (covers 1800 ms slow pad attack)
        const int totalFrames = 168; // + 0.60 s release
        const int totalSamples = totalFrames * stepSamples;
        std::vector<float> L ((size_t) totalSamples), R ((size_t) totalSamples);

        auto core = makeCore (sp.patch, audOpts);
        core->tempo = 120.0;
        const bool isPluck = sp.category == "Pluck";
        for (int midi : sp.notes) core->noteOn (midi, 0.82f);

        double sumBright = 0.0, sumWidthNorm = 0.0, sumMud = 0.0, sumPhase = 0.0, sumStrain = 0.0, sumHarmony = 0.0;
        int activeFrames = 0;

        for (int fIdx = 0; fIdx < totalFrames; ++fIdx)
        {
            // Retrigger plucks every 0.55 s (33 frames) during the hold window, matching tracks.mjs pluck audition
            if (isPluck && (fIdx == 30 || fIdx == 63 || fIdx == 96))
                for (int midi : sp.notes) core->noteOff (midi);
            if (isPluck && (fIdx == 33 || fIdx == 66 || fIdx == 99))
                for (int midi : sp.notes) core->noteOn (midi, 0.82f);
            if (fIdx == holdFrames)
                for (int midi : sp.notes) core->noteOff (midi);

            const int base = fIdx * stepSamples;
            for (int i = 0; i < stepSamples; i += audOpts.block)
            {
                const int n = std::min (audOpts.block, stepSamples - i);
                core->process (L.data() + base + i, R.data() + base + i, n);
            }

            const Features f = core->getFeatures();
            if (! std::isfinite (f.rms) || ! std::isfinite (f.peak)) pr.finite = false;
            // Skip first 2 frames (33 ms filter/meter warmup) when averaging steady-state telemetry
            if (fIdx >= 2 && f.rms > 0.015f)
            {
                const float mud = clamp01 ((f.lowMidRatioDb + 6.f) / 12.f);
                const float phase = (f.sub + f.bass) > 0.005f ? clamp01 ((0.38f - f.correlationLow) / 0.95f) : 0.f;
                const float strain = clamp01 ((5.2f - f.crest) / 3.4f);
                const float harm = clamp01 (std::min (1.f, 5.f * f.rms + 0.35f) * (1.f - 0.95f * mud) * (1.f - 0.95f * phase) * (1.f - 0.85f * strain));
                sumBright += f.brightness;
                sumWidthNorm += f.widthNorm;
                sumMud += mud;
                sumPhase += phase;
                sumStrain += strain;
                sumHarmony += harm;
                ++activeFrames;
            }
        }

        inspectSamples (L, pr.finite, pr.peakLinear);
        inspectSamples (R, pr.finite, pr.peakLinear);

        // Compute active sounding RMS from the active window + FFT spectral/stereo metrics
        const Metrics mt = measureActiveWindow (L, R, audOpts.sr);
        const double wholeRms = 0.5 * (rmsOf (L) + rmsOf (R));
        const double activeRms = std::max ((double) mt.rms, wholeRms);

        pr.silent = (wholeRms < 0.005 || mt.rms < 0.01f || activeFrames < 8);
        pr.over0dbfs = (pr.peakLinear > 1.0f);
        pr.peakDbfs = 20.f * std::log10 (std::max (pr.peakLinear, 1e-6f));
        pr.rmsDbfs = 20.f * std::log10 ((float) std::max (activeRms, 1e-6));
        pr.centroidHz = mt.centroidHz;
        pr.stereoWidth = mt.width;

        if (activeFrames > 0)
        {
            pr.brightness = (float) (sumBright / activeFrames);
            pr.widthNorm = (float) (sumWidthNorm / activeFrames);
            pr.mud = (float) (sumMud / activeFrames);
            pr.phase = (float) (sumPhase / activeFrames);
            pr.strain = (float) (sumStrain / activeFrames);
            pr.harmony = (float) (sumHarmony / activeFrames);
        }

        std::string tags;
        if (pr.mud > 0.35f) tags += (tags.empty() ? "" : "+") + std::string ("mud");
        if (pr.phase > 0.35f) tags += (tags.empty() ? "" : "+") + std::string ("phase");
        if (pr.strain > 0.42f) tags += (tags.empty() ? "" : "+") + std::string ("strain");
        pr.flawTag = tags.empty() ? "clean" : tags;

        if (pr.silent) ++silentCount;
        if (! pr.finite) ++nonFiniteCount;
        if (pr.over0dbfs) ++over0dbfsCount;
        if (! pr.macrosAudible) ++silentMacrosCount;

        profiles.push_back (std::move (pr));
    }

    // Check pairwise waveform distinctness across all 190 pairs on identical C3 Held phrase
    int alikePairs = 0;
    for (size_t i = 0; i < profiles.size(); ++i)
    {
        for (size_t j = i + 1; j < profiles.size(); ++j)
        {
            const double d = relDiff (profiles[i].refRender, profiles[j].refRender);
            if (! audible (d))
            {
                ++alikePairs;
                std::printf ("  !! ALIKE PAIR: %s vs %s (relDiff %.3e)\n",
                             profiles[i].id.c_str(), profiles[j].id.c_str(), d);
            }
        }
    }

    // Check profile spread across loudness, brightness, stereo, and flaws
    float minRms = 1e9f, maxRms = -1e9f;
    float minCent = 1e9f, maxCent = -1e9f;
    float minBright = 1e9f, maxBright = -1e9f;
    float minStereo = 1e9f, maxStereo = -1e9f;
    std::set<std::string> flawProfiles;
    int cleanCount = 0, mudTripped = 0, phaseTripped = 0, strainTripped = 0;

    std::printf ("#  | %-22s | %-7s | %8s | %8s | %8s | %6s | %6s | %6s | %-12s | %-6s\n",
                 "Preset ID", "Cat", "RMS dB", "Peak dB", "Cent Hz", "Bright", "Width", "Harmny", "Flaws (M/P/S)", "Status");
    std::printf ("---+------------------------+---------+----------+----------+----------+--------+--------+--------+--------------+-------\n");

    for (const auto& pr : profiles)
    {
        minRms = std::min (minRms, pr.rmsDbfs);
        maxRms = std::max (maxRms, pr.rmsDbfs);
        minCent = std::min (minCent, pr.centroidHz);
        maxCent = std::max (maxCent, pr.centroidHz);
        minBright = std::min (minBright, pr.brightness);
        maxBright = std::max (maxBright, pr.brightness);
        minStereo = std::min (minStereo, pr.stereoWidth);
        maxStereo = std::max (maxStereo, pr.stereoWidth);
        flawProfiles.insert (pr.flawTag);
        if (pr.flawTag == "clean") ++cleanCount;
        if (pr.mud > 0.35f) ++mudTripped;
        if (pr.phase > 0.35f) ++phaseTripped;
        if (pr.strain > 0.42f) ++strainTripped;

        char flawBuf[32];
        std::snprintf (flawBuf, sizeof (flawBuf), "%.2f/%.2f/%.2f", pr.mud, pr.phase, pr.strain);
        const bool rowOk = pr.finite && ! pr.silent && ! pr.over0dbfs && pr.macrosAudible;

        std::printf ("%2d | %-22s | %-7s | %8.2f | %8.2f | %8.0f | %6.3f | %6.3f | %6.3f | %-12s | %s (%s)\n",
                     pr.index, pr.id.c_str(), pr.category.c_str(),
                     pr.rmsDbfs, pr.peakDbfs, pr.centroidHz, pr.brightness,
                     pr.stereoWidth, pr.harmony, flawBuf,
                     rowOk ? "OK" : "FAIL", pr.flawTag.c_str());
    }

    const float rmsSpanDb = maxRms - minRms;
    const float centSpanHz = maxCent - minCent;
    const float brightSpan = maxBright - minBright;
    const float stereoSpan = maxStereo - minStereo;

    const bool distinctLoudness = rmsSpanDb >= 5.0f;
    const bool distinctBrightness = centSpanHz >= 2000.f && brightSpan >= 0.30f;
    const bool distinctStereo = minStereo < 0.05f && maxStereo > 0.65f && stereoSpan >= 0.65f;
    const bool distinctFlaws = cleanCount >= 15 && mudTripped >= 1 && phaseTripped >= 1 && strainTripped >= 1 && flawProfiles.size() >= 3;

    const bool ok = (silentCount == 0) &&
                    (nonFiniteCount == 0) &&
                    (over0dbfsCount == 0) &&
                    (silentMacrosCount == 0) &&
                    (alikePairs == 0) &&
                    distinctLoudness &&
                    distinctBrightness &&
                    distinctStereo &&
                    distinctFlaws;

    std::printf ("\nSummary: %zu presets | %d silent | %d non-finite | %d over 0 dBFS | %d silent-macros | %d/190 alike pairs\n",
                 profiles.size(), silentCount, nonFiniteCount, over0dbfsCount, silentMacrosCount, alikePairs);
    std::printf ("Spans:   RMS [%.2f, %.2f] dBFS (span %.2f dB) | Centroid [%.0f, %.0f] Hz (span %.0f Hz) | Brightness [%.3f, %.3f] | Width [%.3f, %.3f] | Flaw classes: %zu (clean=%d, mud=%d, phase=%d, strain=%d)  %s\n",
                 minRms, maxRms, rmsSpanDb, minCent, maxCent, centSpanHz,
                 minBright, maxBright, minStereo, maxStereo,
                 flawProfiles.size(), cleanCount, mudTripped, phaseTripped, strainTripped,
                 ok ? "PASS" : "FAIL");

    return ok ? 0 : 1;
}
