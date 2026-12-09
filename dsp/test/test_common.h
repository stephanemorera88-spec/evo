// Helpers shared by the offline engine tests (render_test.cpp, rack_sweep_test.cpp). Header only, no JUCE.
#pragma once
#include "EvoCore.h"
#include <cstdio>
#include <cstdlib>
#include <cmath>
#include <complex>
#include <functional>
#include <memory>
#include <string>
#include <utility>
#include <vector>

using namespace evo;

struct Metrics { float rms, centroidHz, pitchHz, highRatio, lowMidDb, width, sidebands; };

static void fft (std::vector<std::complex<float>>& a)
{
    const int n = (int) a.size();
    for (int i = 1, j = 0; i < n; ++i) { int bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) std::swap (a[(size_t) i], a[(size_t) j]); }
    for (int len = 2; len <= n; len <<= 1)
    {
        const float ang = -2.f * kPi / (float) len; const std::complex<float> wl (std::cos (ang), std::sin (ang));
        for (int i = 0; i < n; i += len) { std::complex<float> w (1.f, 0.f); for (int j = 0; j < len / 2; ++j) { auto u = a[(size_t) (i + j)], v = a[(size_t) (i + j + len / 2)] * w; a[(size_t) (i + j)] = u + v; a[(size_t) (i + j + len / 2)] = u - v; w *= wl; } }
    }
}

static Metrics measure (const std::vector<float>& L, const std::vector<float>& R, float sr)
{
    const int N = 16384; const int off = (int) L.size() - N;
    std::vector<std::complex<float>> a ((size_t) N);
    double sumSq = 0, ll = 0, rr = 0, lr = 0;
    for (int i = 0; i < N; ++i)
    {
        const float m = 0.5f * (L[(size_t) (off + i)] + R[(size_t) (off + i)]);
        const float w = 0.5f - 0.5f * std::cos (kTwoPi * (float) i / (float) N);
        a[(size_t) i] = m * w; sumSq += m * m; ll += L[(size_t) (off + i)] * L[(size_t) (off + i)]; rr += R[(size_t) (off + i)] * R[(size_t) (off + i)]; lr += L[(size_t) (off + i)] * R[(size_t) (off + i)];
    }
    fft (a);
    double num = 0, den = 0, high = 0, bass = 0, lowMid = 0; float peakMag = 0.f;
    std::vector<float> mag ((size_t) N / 2);
    for (int b = 1; b < N / 2; ++b)
    {
        const float hz = (float) b * sr / (float) N; const float m = std::abs (a[(size_t) b]); mag[(size_t) b] = m;
        num += hz * m; den += m; if (hz > 3000.f) high += m; if (hz >= 60.f && hz < 250.f) bass += m * m; if (hz >= 250.f && hz < 500.f) lowMid += m * m;
        if (hz > 30.f && hz < 2000.f && m > peakMag) peakMag = m;
    }
    // pitch: lowest bin that is a strong peak (>= 25 percent of the strongest), a crude fundamental finder
    float pitch = 0.f;
    for (int b = 2; b < N / 2; ++b) { const float hz = (float) b * sr / (float) N; if (hz < 25.f) continue; if (mag[(size_t) b] > 0.25f * peakMag && mag[(size_t) b] > mag[(size_t) b - 1] && mag[(size_t) b] >= mag[(size_t) b + 1]) { pitch = hz; break; } }
    // sidebands: energy at bins that are not multiples of the pitch (inharmonic content), as a ratio
    double inh = 0, tot = 1e-9;
    if (pitch > 0.f) for (int b = 1; b < N / 2; ++b) { const float hz = (float) b * sr / (float) N; const float ratio = hz / pitch; const float frac = std::abs (ratio - std::round (ratio)); tot += mag[(size_t) b]; if (frac > 0.2f && frac < 0.8f) inh += mag[(size_t) b]; }
    Metrics mt;
    mt.rms = (float) std::sqrt (sumSq / N); mt.centroidHz = den > 0 ? (float) (num / den) : 0.f; mt.pitchHz = pitch; mt.highRatio = den > 0 ? (float) (high / den) : 0.f;
    mt.lowMidDb = 10.f * std::log10 ((float) ((lowMid + 1e-9) / (bass + 1e-9))); mt.width = (ll + rr) > 0 ? (float) (1.0 - lr / std::sqrt (ll * rr + 1e-12)) : 0.f; mt.sidebands = (float) (inh / tot);
    return mt;
}

static void set (Core& c, const char* id, float v) { const int i = Core::indexOf (id); if (i < 0) { std::printf ("  !! unknown id %s\n", id); return; } c.setParamTarget (i, v, 0.f); }

// Relative RMS difference of two renders; the sweeps call a change audible above 1e-3 (-60 dB).
static double relDiff (const std::vector<float>& a, const std::vector<float>& b)
{
    double d = 0, e = 1e-12;
    for (size_t k = 0; k < a.size(); ++k) { d += ((double) a[k] - b[k]) * ((double) a[k] - b[k]); e += (double) a[k] * a[k]; }
    return std::sqrt (d / e);
}
static bool audible (double rel) { return rel > 1e-3; }
static double rmsOf (const std::vector<float>& a) { double e = 0; for (float x : a) e += (double) x * x; return std::sqrt (e / (double) std::max<size_t> (1, a.size())); }

// A patch rendered on a fresh Core, so no tail, LFO phase or delay line from an earlier render can make two renders differ.
struct Patch
{
    std::vector<std::pair<std::string, float>> statics;
    RackSpec rack;
};

enum class Phrase { Held, TwoNotes, Chord, Silence };

struct RenderOpts { float sr = 48000.f; int block = 256; float heldSec = 0.4f; float tailSec = 1.2f; int note = 48; };

static int pid (const std::string& id)
{
    const int i = Core::indexOf (id.c_str());
    if (i < 0) { std::printf ("!! unknown static id %s\n", id.c_str()); std::abort(); }
    return i;
}

static void setStatic (Patch& p, const std::string& id, float v)
{
    for (auto& kv : p.statics) if (kv.first == id) { kv.second = v; return; }
    p.statics.push_back ({ id, v });
}

static std::unique_ptr<Core> makeCore (const Patch& p, const RenderOpts& o)
{
    auto c = std::make_unique<Core>();
    c->prepare (o.sr, o.block);
    for (auto& [k, v] : p.statics) c->setParamTarget (pid (k), v, 0.f);
    c->applyPending();
    c->publishRack (p.rack);
    return c;
}

static void runCore (Core& c, std::vector<float>& L, std::vector<float>& R, int from, int to, int block)
{
    for (int i = from; i < to; i += block) c.process (L.data() + i, R.data() + i, std::min (block, to - i));
}

// Returns L then R concatenated.
static std::vector<float> renderPatch (const Patch& p, Phrase ph = Phrase::Held, RenderOpts o = {})
{
    auto c = makeCore (p, o);
    const int held = (int) (o.sr * o.heldSec), len = held + (int) (o.sr * o.tailSec);
    std::vector<float> L ((size_t) len), R ((size_t) len);
    if (ph == Phrase::Held)
    {
        c->noteOn (o.note, 0.8f); runCore (*c, L, R, 0, held, o.block); c->noteOff (o.note); runCore (*c, L, R, held, len, o.block);
    }
    else if (ph == Phrase::TwoNotes)
    {
        const int half = held / 2;
        c->noteOn (o.note, 0.8f); runCore (*c, L, R, 0, half, o.block);
        c->noteOn (o.note + 7, 0.8f); runCore (*c, L, R, half, held, o.block);
        c->noteOff (o.note); c->noteOff (o.note + 7); runCore (*c, L, R, held, len, o.block);
    }
    else if (ph == Phrase::Chord)
    {
        c->noteOn (o.note + 4, 0.8f); c->noteOn (o.note, 0.8f); c->noteOn (o.note + 7, 0.8f);
        runCore (*c, L, R, 0, held, o.block);
        c->noteOff (o.note + 4); c->noteOff (o.note); c->noteOff (o.note + 7);
        runCore (*c, L, R, held, len, o.block);
    }
    else runCore (*c, L, R, 0, len, o.block);
    std::vector<float> both (L); both.insert (both.end(), R.begin(), R.end()); return both;
}

// Slot parameter value at normalised position t, following the slot's scale.
static float slotDenorm (const FX::SlotParamInfo& s, float t)
{
    if (s.max <= s.min) return s.min;
    if (s.scale == 1) return std::exp (std::log (std::max (s.min, 1e-6f)) + t * (std::log (s.max) - std::log (std::max (s.min, 1e-6f))));
    if (s.scale == 2) return s.min + std::pow (t, 4.f) * (s.max - s.min);
    return s.min + t * (s.max - s.min);
}
static float slotNorm (const FX::SlotParamInfo& s, float v)
{
    if (s.max <= s.min) return 0.f;
    if (s.scale == 1) { const float lo = std::log (std::max (s.min, 1e-6f)); return (std::log (std::max (v, 1e-6f)) - lo) / (std::log (s.max) - lo); }
    if (s.scale == 2) return std::pow (std::max (0.f, (v - s.min) / (s.max - s.min)), 0.25f);
    return (v - s.min) / (s.max - s.min);
}

static int slotIndex (int type, const char* key)
{
    for (int p = 0; p < FX::kTypes[type].numParams; ++p) if (std::string (FX::kTypes[type].params[p].key) == key) return p;
    std::printf ("!! unknown slot key %s on %s\n", key, FX::kTypes[type].name); std::abort();
}

static RackSpec::Slot defaultSlot (int type, int bus = 0, int band = 0)
{
    RackSpec::Slot s; s.type = type; s.bus = bus; s.band = band;
    for (int p = 0; p < FX::kTypes[type].numParams; ++p) s.p[p] = FX::kTypes[type].params[p].def;
    return s;
}

// Engine defaults plus 3-voice unison on A and B, so the signal has a side component; with unison 1
// the default patch is mono and every width or mid/side control would be silent for that reason alone.
static Patch stereoBasePatch()
{
    Patch p;
    setStatic (p, "oscA.unison.count", 3.f); setStatic (p, "oscB.unison.count", 3.f);
    return p;
}
