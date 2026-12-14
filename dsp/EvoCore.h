// EVO DSP core, stage 1. Header only, no JUCE, no allocation on the audio thread.
//
// Contract: dsp/ParamIds.h (generated from lang/schema/params.json). The page's
// validator resolves sentences into writes against those ids; this core turns the
// ids into sound. Anything here that is a heuristic (reverb mode scaling, the
// "hyper" chorus, distortion curves) is marked as such.
//
// Threads:
//   message thread  -> setParamTarget(), publishRack(), getFeatures()
//   audio thread    -> prepare() (before use), noteOn/noteOff(), process()
// Crossing: single-writer, single-reader snapshots for edits and telemetry.

#pragma once
#include "ParamIds.h"
#include "AnalogDsp.h"
#include "Telemetry.h"
#include <array>
#include <atomic>
#include <cassert>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <vector>
#include <algorithm>

namespace evo {

constexpr int kMaxVoices = 16;
constexpr int kMaxUnison = 16;
constexpr int kMaxBuses = 3; // 0 = main, 1 = bus1, 2 = bus2
constexpr int kMaxSlots = 24;
constexpr int kMaxRows = 32;
constexpr int kNumLfos = 10;
constexpr int kNumEnvs = 4;
constexpr int kTableSize = 2048;
constexpr int kMips = 8;
constexpr int kMaxFrames = 8;
constexpr int kNumSlotParamIds = kMaxSlots * FX::kMaxSlotParams;
constexpr float kPi = 3.14159265358979f;
constexpr float kTwoPi = 6.28318530717959f;

inline int idx (P p) { return (int) p; }
inline int oscBase (int osc) { return idx (P::oscA_on) + osc * (idx (P::oscB_on) - idx (P::oscA_on)); }
inline int filterBase (int f) { return idx (P::filter1_on) + f * (idx (P::filter2_on) - idx (P::filter1_on)); }
inline int envBase (int e) { return idx (P::env1_attack) + e * (idx (P::env2_attack) - idx (P::env1_attack)); }
inline int lfoBase (int l) { return idx (P::lfo1_shape) + l * (idx (P::lfo2_shape) - idx (P::lfo1_shape)); }
inline int macroBase (int m) { return idx (P::macro1_value) + m * (idx (P::macro2_value) - idx (P::macro1_value)); }

// Field offsets inside each repeated module, derived from the generated ids. Never type an
// offset by hand; a wrong one reads a neighbouring field and fails silently.
namespace off {
    constexpr int d (P a, P b) { return static_cast<int> (a) - static_cast<int> (b); }
    constexpr int oscTable = d (P::oscA_wavetable, P::oscA_on), oscPos = d (P::oscA_wtPos, P::oscA_on), oscOct = d (P::oscA_oct, P::oscA_on),
                  oscSemi = d (P::oscA_semi, P::oscA_on), oscFine = d (P::oscA_fine, P::oscA_on), oscCoarse = d (P::oscA_coarse, P::oscA_on),
                  oscUni = d (P::oscA_unison_count, P::oscA_on), oscDet = d (P::oscA_unison_detune, P::oscA_on), oscBlend = d (P::oscA_unison_blend, P::oscA_on),
                  oscWidth = d (P::oscA_unison_width, P::oscA_on), oscPhase = d (P::oscA_phase, P::oscA_on), oscRand = d (P::oscA_rand, P::oscA_on),
                  oscPan = d (P::oscA_pan, P::oscA_on), oscLevel = d (P::oscA_level, P::oscA_on), oscWarpMode = d (P::oscA_warp1_mode, P::oscA_on),
                  oscWarpAmt = d (P::oscA_warp1_amount, P::oscA_on), oscWarpSrc = d (P::oscA_warp1_source, P::oscA_on),
                  oscWarp2Mode = d (P::oscA_warp2_mode, P::oscA_on), oscWarp2Amt = d (P::oscA_warp2_amount, P::oscA_on), oscWarp2Src = d (P::oscA_warp2_source, P::oscA_on),
                  oscRoute = d (P::oscA_route, P::oscA_on);
    constexpr int fType = d (P::filter1_type, P::filter1_on), fCutoff = d (P::filter1_cutoff, P::filter1_on), fRes = d (P::filter1_res, P::filter1_on),
                  fDrive = d (P::filter1_drive, P::filter1_on), fDriveClean = d (P::filter1_driveClean, P::filter1_on), fFat = d (P::filter1_fat, P::filter1_on),
                  fMix = d (P::filter1_mix, P::filter1_on), fLevel = d (P::filter1_level, P::filter1_on), fPan = d (P::filter1_pan, P::filter1_on);
    constexpr int eAtk = 0, eHold = d (P::env1_hold, P::env1_attack), eDec = d (P::env1_decay, P::env1_attack), eSus = d (P::env1_sustain, P::env1_attack), eRel = d (P::env1_release, P::env1_attack),
                  eBpm = d (P::env1_bpm, P::env1_attack), eInvLeg = d (P::env1_invertLegato, P::env1_attack);
    constexpr int lShape = 0, lSync = d (P::lfo1_sync, P::lfo1_shape), lDiv = d (P::lfo1_division, P::lfo1_shape), lRate = d (P::lfo1_rate, P::lfo1_shape),
                  lMode = d (P::lfo1_mode, P::lfo1_shape), lRise = d (P::lfo1_rise, P::lfo1_shape), lDelay = d (P::lfo1_delay, P::lfo1_shape),
                  lSmooth = d (P::lfo1_smooth, P::lfo1_shape), lPhase = d (P::lfo1_phase, P::lfo1_shape);
    // Every family must share oscA's, filter1's, env1's and lfo1's layout.
    static_assert (d (P::oscB_route, P::oscB_on) == oscRoute && d (P::oscB_warp1_source, P::oscB_on) == oscWarpSrc && d (P::oscC_route, P::oscC_on) == oscRoute, "oscillator layout differs");
    static_assert (d (P::filter2_pan, P::filter2_on) == fPan && d (P::env4_release, P::env4_attack) == eRel && d (P::lfo10_phase, P::lfo10_shape) == lPhase, "module layout differs");
}

inline float clampf (float x, float a, float b) { return x < a ? a : (x > b ? b : x); }
inline float clamp01 (float x) { return x < 0.f ? 0.f : (x > 1.f ? 1.f : x); }
inline float lerp (float a, float b, float t) { return a + (b - a) * t; }
template <class Info> inline float normOf (const Info& i, float x)
{
    if (i.max <= i.min) return 0.f;
    if (i.scale == 1) return (std::log (std::max (x, 1e-6f)) - std::log (std::max (i.min, 1e-6f))) / (std::log (i.max) - std::log (std::max (i.min, 1e-6f)));
    if (i.scale == 2) return std::pow (clamp01 ((x - i.min) / (i.max - i.min)), 0.25f);
    return (x - i.min) / (i.max - i.min);
}
template <class Info> inline float denormOf (const Info& i, float t)
{
    t = clamp01 (t);
    if (i.scale == 1) return std::exp (std::log (std::max (i.min, 1e-6f)) + t * (std::log (i.max) - std::log (std::max (i.min, 1e-6f))));
    if (i.scale == 2) return i.min + std::pow (t, 4.f) * (i.max - i.min);
    return i.min + t * (i.max - i.min);
}

// Wavetables: additive, band limited per mip. Built once on the message thread.
struct Wavetable
{
    int frames = 0;
    std::vector<float> data; // [frame][mip][kTableSize + 1]
    float* at (int f, int m) { return data.data() + ((size_t) f * kMips + (size_t) m) * (kTableSize + 1); }
    const float* at (int f, int m) const { return data.data() + ((size_t) f * kMips + (size_t) m) * (kTableSize + 1); }
};

struct Wavebank
{
    std::array<Wavetable, Cat::wavetables::COUNT> tables;
    static constexpr int kMaxHarm = 256;
    static constexpr int harmLimit (int mip) { return kMaxHarm >> mip; } // 256,128,...,2

    void build()
    {
        std::vector<float> sinTab (kTableSize);
        for (int n = 0; n < kTableSize; ++n) sinTab[(size_t) n] = std::sin (kTwoPi * (float) n / (float) kTableSize);
        std::vector<float> amp (kMaxHarm + 1), phs (kMaxHarm + 1);
        for (int t = 0; t < Cat::wavetables::COUNT; ++t)
        {
            const int frames = framesOf (t);
            auto& wt = tables[(size_t) t];
            wt.frames = frames;
            wt.data.assign ((size_t) frames * kMips * (kTableSize + 1), 0.f);
            for (int f = 0; f < frames; ++f)
            {
                recipe (t, f, frames, amp, phs);
                float peak = 1e-6f;
                for (int m = 0; m < kMips; ++m)
                {
                    float* out = wt.at (f, m);
                    const int H = harmLimit (m);
                    for (int n = 0; n < kTableSize; ++n)
                    {
                        float s = 0.f;
                        for (int k = 1; k <= H; ++k)
                        {
                            if (amp[(size_t) k] == 0.f) continue;
                            const int ph = (int) ((long long) k * n + (long long) (phs[(size_t) k] * kTableSize / kTwoPi)) & (kTableSize - 1);
                            s += amp[(size_t) k] * sinTab[(size_t) ph];
                        }
                        out[n] = s;
                        if (m == 0) peak = std::max (peak, std::abs (s));
                    }
                    out[kTableSize] = out[0];
                }
                const float g = 1.f / peak;
                for (int m = 0; m < kMips; ++m) { float* out = wt.at (f, m); for (int n = 0; n <= kTableSize; ++n) out[n] *= g; }
            }
        }
    }

    static int framesOf (int t)
    {
        switch (t)
        {
            case Cat::wavetables::default_shapes: return 4;
            case Cat::wavetables::analog_saw_pwm: return 4;
            case Cat::wavetables::vocal_formant: return 5;
            case Cat::wavetables::sub_chest: return 2;
            default: return 4;
        }
    }

    // Harmonic recipes. Frame semantics for default_shapes match lang/schema catalogs:
    // sine 0, triangle 1/3, saw 2/3, square 1.
    static void recipe (int t, int f, int frames, std::vector<float>& amp, std::vector<float>& phs)
    {
        std::fill (amp.begin(), amp.end(), 0.f); std::fill (phs.begin(), phs.end(), 0.f);
        const float morph = frames > 1 ? (float) f / (float) (frames - 1) : 0.f;
        switch (t)
        {
            case Cat::wavetables::default_shapes:
                for (int k = 1; k <= kMaxHarm; ++k)
                {
                    if (f == 0) amp[(size_t) k] = k == 1 ? 1.f : 0.f;
                    else if (f == 1) amp[(size_t) k] = (k % 2 == 1) ? (8.f / (kPi * kPi)) / (float) (k * k) * (((k - 1) / 2) % 2 == 0 ? 1.f : -1.f) : 0.f;
                    else if (f == 2) amp[(size_t) k] = (2.f / kPi) / (float) k * (k % 2 == 0 ? -1.f : 1.f);
                    else amp[(size_t) k] = (k % 2 == 1) ? (4.f / kPi) / (float) k : 0.f;
                }
                break;
            case Cat::wavetables::analog_saw_pwm:
            {
                const float pw = f == 0 ? 0.f : 0.5f - 0.4f * ((float) (f - 1) / 2.f); // saw, then 0.5, 0.3, 0.1
                for (int k = 1; k <= kMaxHarm; ++k)
                    amp[(size_t) k] = f == 0 ? (2.f / kPi) / (float) k : (2.f / (kPi * (float) k)) * std::sin ((float) k * kPi * pw);
                break;
            }
            case Cat::wavetables::vocal_formant:
            {
                static const float F1[5] = { 730.f, 530.f, 270.f, 570.f, 300.f };
                static const float F2[5] = { 1090.f, 1840.f, 2290.f, 840.f, 870.f };
                static const float F3[5] = { 2440.f, 2480.f, 3010.f, 2410.f, 2240.f };
                for (int k = 1; k <= kMaxHarm; ++k)
                {
                    const float hz = (float) k * 130.f;
                    const float g1 = std::exp (-std::pow ((hz - F1[f]) / 140.f, 2.f));
                    const float g2 = 0.75f * std::exp (-std::pow ((hz - F2[f]) / 210.f, 2.f));
                    const float g3 = 0.48f * std::exp (-std::pow ((hz - F3[f]) / 320.f, 2.f));
                    amp[(size_t) k] = (g1 + g2 + g3 + 0.18f / (float) k) / std::pow ((float) k, 0.35f);
                }
                break;
            }
            case Cat::wavetables::fm_bell:
            {
                const float index = 1.2f + morph * 5.5f;
                for (int k = 1; k <= kMaxHarm; ++k) amp[(size_t) k] = std::cos ((float) k * 1.618f + index * std::sin ((float) k * 0.75f)) / std::pow ((float) k, 0.58f);
                break;
            }
            case Cat::wavetables::growl:
                for (int k = 1; k <= kMaxHarm; ++k)
                {
                    const float throat = std::sin ((float) k * (0.45f + morph * 1.9f)) * std::exp (-(float) k * 0.035f);
                    amp[(size_t) k] = (1.f / std::pow ((float) k, 0.65f)) * (0.55f + 0.85f * throat);
                }
                break;
            case Cat::wavetables::brass:
            {
                const float roll = 1.45f - 0.65f * morph;
                for (int k = 1; k <= kMaxHarm; ++k) { amp[(size_t) k] = 1.f / std::pow ((float) k, roll); if (k == 2) amp[(size_t) k] *= 1.25f; }
                break;
            }
            case Cat::wavetables::sub_chest:
                amp[1] = 1.f; amp[2] = 0.42f * morph; amp[3] = 0.22f * morph;
                break;
            default:
                for (int k = 1; k <= kMaxHarm; ++k) amp[(size_t) k] = 1.f / (float) k;
        }
    }

    inline float read (int table, float framePos, int mip, float phase) const noexcept
    {
        const auto& wt = tables[(size_t) std::clamp (table, 0, Cat::wavetables::COUNT - 1)];
        const float fp = clamp01 (framePos) * (float) (wt.frames - 1);
        const int f0 = (int) fp; const int f1 = std::min (wt.frames - 1, f0 + 1); const float ff = fp - (float) f0;
        const float sp = (phase - std::floor (phase)) * (float) kTableSize;
        const int s0 = (int) sp; const float sf = sp - (float) s0;
        const float* a = wt.at (f0, mip); const float* b = wt.at (f1, mip);
        const float va = a[s0] + sf * (a[s0 + 1] - a[s0]);
        const float vb = b[s0] + sf * (b[s0 + 1] - b[s0]);
        return va + ff * (vb - va);
    }
};

struct SVF // Cytomic trapezoidal state variable filter, one channel
{
    float ic1 = 0.f, ic2 = 0.f, g = 0.f, k = 1.f, a1 = 0.f, a2 = 0.f, a3 = 0.f;
    void set (float cutoffHz, float res01, float sr)
    {
        const float fc = std::clamp (cutoffHz, 10.f, sr * 0.49f);
        g = std::tan (kPi * fc / sr);
        k = 2.f - 1.9f * clamp01 (res01);
        a1 = 1.f / (1.f + g * (g + k)); a2 = g * a1; a3 = g * a2;
    }
    void reset() { ic1 = ic2 = 0.f; }
    // mode: 0 lp, 1 hp, 2 bp, 3 notch, 4 peak
    inline float process (float v0, int mode) noexcept
    {
        const float v3 = v0 - ic2;
        const float v1 = a1 * ic1 + a2 * v3;
        const float v2 = ic2 + a2 * ic1 + a3 * v3;
        ic1 = 2.f * v1 - ic1; ic2 = 2.f * v2 - ic2;
        switch (mode)
        {
            case 0: return v2;
            case 1: return v0 - k * v1 - v2;
            case 2: return v1;
            case 3: return v0 - k * v1;
            default: return v0 - k * v1 - 2.f * v2;
        }
    }
};

// 4-pole nonlinear transistor ladder, stepped twice per sample at twice the rate for stability at
// high cutoff and resonance. fat adds low-end compensation for the resonance; dirty drives the
// input harder, adds an even-order term and saturates the output.
struct LadderFilter
{
    float s[4] = {}; float g = 0.1f, res = 0.f, fat = 0.f; bool dirty = false;
    void set (float cutoffHz, float res01, float sr, float fat01 = 0.f, bool dirtyMode = false)
    {
        const float fc = std::clamp (cutoffHz, 15.f, sr * 0.42f);
        g = std::min (0.95f, 1.f - std::exp (-kTwoPi * fc / (sr * 2.f)));
        res = clamp01 (res01) * (dirtyMode ? 4.05f : 3.85f);
        fat = clamp01 (fat01);
        dirty = dirtyMode;
    }
    void reset() { s[0] = s[1] = s[2] = s[3] = 0.f; }
    inline float step (float x) noexcept
    {
        const float fb = res * (s[3] - 0.15f * x);
        const float pre = dirty ? (x * 1.65f - fb) : (x - fb);
        float u = std::tanh (pre + (dirty ? 0.09f * x * x : 0.f));
        s[0] += g * (u - std::tanh (s[0]));
        s[1] += g * (std::tanh (s[0]) - std::tanh (s[1]));
        s[2] += g * (std::tanh (s[1]) - std::tanh (s[2]));
        s[3] += g * (std::tanh (s[2]) - std::tanh (s[3]));
        const float out = s[3] * (1.f + 0.35f * res) + fat * (0.25f * res + 0.2f) * s[0];
        return dirty ? std::tanh (out * 1.15f) : out;
    }
    inline float process (float x) noexcept
    {
        step (x);
        return step (x);
    }
};

// HEURISTIC 3-band parallel vocal formant filter morphing /u/ -> /o/ -> /a/ -> /e/ -> /i/ with cutoff.
struct FormantFilter
{
    SVF band[3];
    void set (float cutoffHz, float res01, float sr)
    {
        static const float F1[5] = { 300.f, 450.f, 730.f, 530.f, 270.f };
        static const float F2[5] = { 870.f, 800.f, 1090.f, 1840.f, 2290.f };
        static const float F3[5] = { 2240.f, 2500.f, 2440.f, 2480.f, 3010.f };
        const float t = clamp01 ((std::log (std::clamp (cutoffHz, 20.f, 20000.f)) - std::log (20.f)) / (std::log (20000.f) - std::log (20.f)));
        const float pos = t * 4.f;
        const int i0 = std::min (3, (int) pos); const float f = pos - (float) i0;
        const float q = 0.65f + 0.32f * clamp01 (res01);
        band[0].set (lerp (F1[i0], F1[i0 + 1], f), q, sr);
        band[1].set (lerp (F2[i0], F2[i0 + 1], f), q, sr);
        band[2].set (lerp (F3[i0], F3[i0 + 1], f), q * 0.92f, sr);
    }
    void reset() { for (auto& b : band) b.reset(); }
    inline float process (float x) noexcept
    {
        return 0.72f * band[0].process (x, 2) + 0.55f * band[1].process (x, 2) + 0.35f * band[2].process (x, 2);
    }
};

// Per-voice filter: maps each filter type to one of the models above.
struct SynthFilter
{
    enum class Kind { Svf12, Svf24, Ladder, DiodeLadder, Cmos, Comb, Diffusor, DjMixer, ExpMm, Formant };
    SVF a, b; LadderFilter ladder; DiodeLadderFilter diode; CmosFilter cmos;
    VoiceCombFilter comb; DiffusorFilter diffusor; FormantFilter formant;
    Kind kind = Kind::Svf12;
    int svfMode = 0;
    float fatAmt = 0.f;
    float djBlend = 0.f; // < 0 LPF, > 0 HPF

    void set (int filterType, float cutoffHz, float res01, float sr, float fat01 = 0.f)
    {
        fatAmt = clamp01 (fat01);
        if (filterType == Cat::filterTypes::ladder || filterType == Cat::filterTypes::ladder_dirty)
        {
            kind = Kind::Ladder;
            ladder.set (cutoffHz, res01, sr, fatAmt, filterType == Cat::filterTypes::ladder_dirty);
        }
        else if (filterType == Cat::filterTypes::acid_ladder || filterType == Cat::filterTypes::diode_ladder)
        {
            kind = Kind::DiodeLadder;
            diode.set (cutoffHz, res01, fatAmt, filterType == Cat::filterTypes::diode_ladder, sr);
        }
        else if (filterType == Cat::filterTypes::cmos)
        {
            kind = Kind::Cmos;
            cmos.set (cutoffHz, res01, fatAmt, sr);
        }
        else if (filterType == Cat::filterTypes::comb || filterType == Cat::filterTypes::comb_2)
        {
            kind = Kind::Comb;
            comb.set (cutoffHz, res01, filterType == Cat::filterTypes::comb_2, sr);
        }
        else if (filterType == Cat::filterTypes::diffusor)
        {
            kind = Kind::Diffusor;
            diffusor.set (cutoffHz, res01, sr);
        }
        else if (filterType == Cat::filterTypes::dj_mixer)
        {
            kind = Kind::DjMixer;
            // Log-centered DJ filter: 20..1000 Hz = LPF sweep, 1000..20000 Hz = HPF sweep
            const float norm = clamp01 ((std::log (std::clamp (cutoffHz, 20.f, 20000.f)) - std::log (20.f)) / (std::log (20000.f) - std::log (20.f)));
            djBlend = (norm - 0.5f) * 2.f; // -1..+1
            const float stageRes = clamp01 (res01) * 0.72f;
            if (djBlend < 0.f)
            {
                const float fc = 20.f * std::pow (1000.f, 1.f + djBlend); // 20 Hz..20 kHz
                svfMode = 0; a.set (fc, stageRes, sr); b.set (fc, stageRes, sr);
            }
            else
            {
                const float fc = 20.f * std::pow (500.f, djBlend); // 20 Hz..10 kHz
                svfMode = 1; a.set (fc, stageRes, sr); b.set (fc, stageRes, sr);
            }
        }
        else if (filterType == Cat::filterTypes::exp_mm || filterType == Cat::filterTypes::exp_bpf)
        {
            kind = Kind::ExpMm;
            svfMode = filterType == Cat::filterTypes::exp_bpf ? 2 : 0;
            const float stageRes = clamp01 (res01) * 0.85f;
            a.set (cutoffHz, stageRes, sr); b.set (cutoffHz, stageRes, sr);
        }
        else if (filterType == Cat::filterTypes::formant)
        {
            kind = Kind::Formant; formant.set (cutoffHz, res01, sr);
        }
        else if (filterType == Cat::filterTypes::lp_24 || filterType == Cat::filterTypes::hp_24)
        {
            kind = Kind::Svf24; svfMode = filterType == Cat::filterTypes::hp_24 ? 1 : 0;
            const float stageRes = clamp01 (res01) * 0.78f;
            a.set (cutoffHz, stageRes, sr); b.set (cutoffHz, stageRes, sr);
        }
        else
        {
            kind = Kind::Svf12;
            svfMode = filterType == Cat::filterTypes::hp_12 ? 1
                    : filterType == Cat::filterTypes::bp_12 ? 2
                    : filterType == Cat::filterTypes::notch ? 3
                    : filterType == Cat::filterTypes::peak ? 4 : 0;
            a.set (cutoffHz, res01, sr);
        }
    }
    void reset() { a.reset(); b.reset(); ladder.reset(); diode.reset(); cmos.reset(); comb.reset(); diffusor.reset(); formant.reset(); }
    inline float process (float x) noexcept
    {
        float y = 0.f;
        switch (kind)
        {
            case Kind::Svf24: y = b.process (a.process (x, svfMode), svfMode); break;
            case Kind::Ladder: return ladder.process (x);
            case Kind::DiodeLadder: return diode.process (x);
            case Kind::Cmos: return cmos.process (x);
            case Kind::Comb: y = comb.process (x); break;
            case Kind::Diffusor: y = diffusor.process (x); break;
            case Kind::DjMixer:
            {
                const float wet = b.process (a.process (x, svfMode), svfMode);
                const float amt = std::min (1.f, std::abs (djBlend) * 6.f);
                y = x + (wet - x) * amt;
                break;
            }
            case Kind::ExpMm:
            {
                const float s1 = std::tanh (a.process (x, svfMode) * (1.f + 0.8f * fatAmt));
                y = b.process (s1, svfMode) * (1.f + 0.3f * fatAmt);
                break;
            }
            case Kind::Formant: y = formant.process (x); break;
            case Kind::Svf12: default: y = a.process (x, svfMode); break;
        }
        // fat also applies to the filters without their own compensation
        if (fatAmt > 1e-4f) y = std::tanh (y * (1.f + 0.65f * fatAmt)) * (1.f + 0.25f * fatAmt);
        return y;
    }
};

struct OnePole { float z = 0.f; float a = 0.f; void setLP (float hz, float sr) { a = std::exp (-kTwoPi * std::clamp (hz, 1.f, sr * 0.49f) / sr); } inline float lp (float x) noexcept { z = x + a * (z - x); return z; } inline float hp (float x) noexcept { return x - lp (x); } };

struct Biquad // RBJ peaking
{
    float b0 = 1.f, b1 = 0.f, b2 = 0.f, a1 = 0.f, a2 = 0.f, z1 = 0.f, z2 = 0.f;
    void setPeak (float hz, float q, float gainDb, float sr)
    {
        const float A = std::pow (10.f, gainDb / 40.f); const float w = kTwoPi * std::clamp (hz, 10.f, sr * 0.49f) / sr;
        const float alpha = std::sin (w) / (2.f * std::max (q, 0.05f)); const float c = std::cos (w);
        const float a0 = 1.f + alpha / A;
        b0 = (1.f + alpha * A) / a0; b1 = -2.f * c / a0; b2 = (1.f - alpha * A) / a0; a1 = -2.f * c / a0; a2 = (1.f - alpha / A) / a0;
    }
    inline float process (float x) noexcept { const float y = b0 * x + z1; z1 = b1 * x - a1 * y + z2; z2 = b2 * x - a2 * y; return y; }
};

template<bool lazy>
struct DelayStorage
{
    std::vector<float> buf; int w = 0; int mask = 0;
    // The newest valid samples form a contiguous span behind w, even across wrap.
    int valid = 0;
    void prepare (int maxSamples) { int n = 1; while (n < maxSamples) n <<= 1; buf.assign ((size_t) n, 0.f); mask = n - 1; w = valid = 0; }
    inline void push (float x) noexcept { buf[(size_t) w] = x; w = (w + 1) & mask; if constexpr (lazy) valid = std::min (valid + 1, mask); }
    inline float read (float delaySamples) const noexcept
    {
        const float d = std::clamp (delaySamples, 1.f, (float) mask - 2.f);
        const int di = (int) d; const float fr = d - (float) di;
        const int r0 = (w - di - 1) & mask; const int r1 = (r0 - 1) & mask;
        if (lazy && valid <= di) return 0.f;
        const float newer = buf[(size_t) r0];
        const float older = ! lazy || valid > di + 1 ? buf[(size_t) r1] : 0.f;
        return newer + fr * (older - newer);
    }
    void clear() noexcept
    {
        if constexpr (lazy) valid = 0;
        else std::fill (buf.begin(), buf.end(), 0.f);
    }
};
using DelayLine = DelayStorage<true>;
// Short reverb taps are read sixteen times per sample. Clear only on entry to reverb.
using ReverbTap = DelayStorage<false>;

struct Comb { ReverbTap d; OnePole damp; float fb = 0.f; float len = 100.f; inline float process (float x) noexcept { const float y = d.read (len); d.push (x + damp.lp (y) * fb); return y; } };
struct Allpass { ReverbTap d; float len = 100.f; inline float process (float x) noexcept { const float y = d.read (len); const float v = x + 0.5f * y; d.push (v); return y - 0.5f * v; } };

struct Rng { uint32_t s = 0x9E3779B9u; inline float next() noexcept { s ^= s << 13; s ^= s >> 17; s ^= s << 5; return (float) (s & 0xFFFFFF) / 8388608.f - 1.f; } };

// Structure published by the message thread
struct RackSpec
{
    uint32_t version = 0; // bumped by publishRack so the audio thread re-reads slot values
    // bus: 0 = main, 1 = bus1, 2 = bus2. band: 0 = full bus, 1 = splitter low/mid-ch, 2 = splitter mid/side-ch, 3 = splitter high
    struct Slot { int type = -1; int bus = 0; int band = 0; float p[FX::kMaxSlotParams] = {}; };
    struct Row { int source = 0; int target = -1; float amount = 0.f; float curve = 0.f; int aux = 0; bool bypass = false; };
    int slotCount = 0; Slot slots[kMaxSlots];
    int rowCount = 0; Row rows[kMaxRows];
};

// The rack and matrix of the default macro assignments (Fresh in ParamIds.h, generated from gen-schema.mjs FRESH).
inline RackSpec freshRack()
{
    RackSpec r;
    for (int s = 0; s < Fresh::kNumSlots && s < kMaxSlots; ++s)
    {
        auto& slot = r.slots[r.slotCount++]; slot.type = Fresh::kSlotType[s]; slot.bus = Fresh::kSlotBus[s];
        for (int p = 0; p < FX::kMaxSlotParams; ++p) slot.p[p] = Fresh::kSlotParams[s][p];
    }
    for (int k = 0; k < Fresh::kNumRows && k < kMaxRows; ++k)
    {
        auto& row = r.rows[r.rowCount++];
        row.source = Fresh::kRowSource[k]; row.target = Fresh::kRowTarget[k]; row.aux = Fresh::kRowAux[k];
        row.amount = Fresh::kRowAmount[k]; row.curve = Fresh::kRowCurve[k];
    }
    return r;
}

struct Features
{
    uint64_t sampleEnd = 0;
    double sampleRate = 0;
    unsigned windowSamples = 0;
    float warmth = 0, drift = 0, detune = 0, warp = 0, resonance = 0;
    float space = 0, spread = 0, wobble = 0, lfoRate = 0, rackCutoff = 1;
    float rms = 0.f, peak = 0.f; int voices = 0;
    float sub = 0.f, bass = 0.f, lowMid = 0.f, mid = 0.f, presence = 0.f, air = 0.f; // band RMS
    float lowMidRatioDb = 0.f;    // low mid against bass; the mud heuristic
    float crest = 0.f;            // peak over rms in dB
    float correlationLow = 1.f;   // L/R correlation below 150 Hz
    float brightness = 0.f;       // presence+air over total
    float drive = 0.f, cutoffNorm = 0.f, widthNorm = 0.f, edge = 0.f; // patch-derived traits for the organism
    float tempo = 120.f;          // host tempo, so the page can turn "1/16" into milliseconds for envelope times
    float lfo1Out = 0.f;          // live LFO 1 bipolar output (-1..1)
    float lfoOut[kNumLfos] = {};  // live LFO 1..10 bipolar/unipolar outputs
    float lfoPh[kNumLfos] = {};   // live LFO 1..10 phase playheads (0..1)
    float envOut[kNumEnvs] = {};  // peak active voice ENV 1..4 levels (0..1)
};

class Core
{
public:
    Core() { for (int i = 0; i < kNumParams; ++i) { base[i] = kParams[i].def; target[i] = kParams[i].def; } edits.values = base; eff = base; }

    // Message thread
    void prepare (double sampleRate, int maxBlock)
    {
        meter.prepare (sampleRate);
        frames.publish (Features {});
        panicMuted = false;
        sr = (float) sampleRate; maxBlockSize = maxBlock;
        if (bank.tables[0].frames == 0) bank.build();
        const int maxDelay = (int) (sr * 2.2f);
        const int bodeMaxDelay = (int) (sr * 1.1f);
        for (auto& s : fxState)
        {
            for (int c = 0; c < 2; ++c)
            {
                s.dl[c].prepare (maxDelay);
                s.pre[c].prepare ((int) (sr * 0.6f));
                for (auto& cb : s.comb[c]) cb.d.prepare (8192);
                for (auto& ap : s.ap[c]) ap.d.prepare (4096);
                s.chorus[c].prepare (4096);
                s.ch2[c].prepare (4096);
                s.flg[c].prepare (4096);
                s.bodeDelay[c].prepare (bodeMaxDelay);
            }
            s.conv.prepare();
            s.resetStates();
        }
        mixL.assign ((size_t) maxBlock, 0.f); mixR.assign ((size_t) maxBlock, 0.f);
        voiceL.assign ((size_t) maxBlock, 0.f); voiceR.assign ((size_t) maxBlock, 0.f);
        for (int b = 0; b < kMaxBuses; ++b) { busL[b].assign ((size_t) maxBlock, 0.f); busR[b].assign ((size_t) maxBlock, 0.f); }
        directBusL.assign ((size_t) maxBlock, 0.f); directBusR.assign ((size_t) maxBlock, 0.f);
        for (int bd = 0; bd < 3; ++bd) { bandL[bd].assign ((size_t) maxBlock, 0.f); bandR[bd].assign ((size_t) maxBlock, 0.f); }
        for (int i = 0; i < kMaxVoices; ++i)
        {
            voices[(size_t) i].active = false;
            voices[(size_t) i].voiceSlot = i;
            voices[(size_t) i].drift.seedForVoice (i);
        }
        for (int l = 0; l < kNumLfos; ++l)
        {
            lfoPhase[l] = lfoValue[l] = lfoRand[l] = lfoLast[l] = lfoElapsed[l] = 0.f;
            lfoDone[l] = false;
            lfoChaos[l].reset (l + 1);
        }
        for (auto& w : analogWarmth) w.reset();
        directCount = 0;
        sustainDown = false; hasLastNote = false;
        resetArpState();
        prepared = true;
    }

    static int indexOf (const char* id) { for (int i = 0; i < kNumParams; ++i) if (std::strcmp (kParams[i].id, id) == 0) return i; return -1; }
    static int slotParamIndex (int slot, int p) { return kNumParams + slot * FX::kMaxSlotParams + p; }

    // Producer only. Coalesce edits by destination, preserving each ramp's
    // revision so unrelated changes never restart a running ramp. The rack
    // and its slot values travel together, even when the host is suspended.
    void beginEdits() { assert (! batching); batching = true; }
    void endEdits() { batching = false; pendingEdits.publish (edits); }

    bool setParamTarget (int index, float value, float rampMs = 20.f)
    {
        if (index < 0 || index >= kNumParams + kNumSlotParamIds ||
            ! std::isfinite (value) || ! std::isfinite (rampMs) || rampMs < 0.f) return false;
        if (index < kNumParams)
        {
            edits.values[index] = value;
            edits.ramps[index] = std::min (rampMs, 60000.f);
            ++edits.revision[index];
        }
        else
        {
            const int id = index - kNumParams;
            edits.rack.slots[id / FX::kMaxSlotParams].p[id % FX::kMaxSlotParams] = value;
            ++edits.rack.version;
        }
        if (! batching) pendingEdits.publish (edits);
        return true;
    }
    float shadowValue (int index) const { return index >= 0 && index < kNumParams ? edits.values[index] : 0.f; }
    void publishRack (const RackSpec& spec)
    {
        const auto next = edits.rack.version + 1;
        edits.rack = spec;
        edits.rack.version = next;
        if (! batching) pendingEdits.publish (edits);
    }
    const RackSpec& rackSpec() const { return edits.rack; }
    Features getFeatures() const { return frames.read(); }

    // Audio thread
    // Apply queued parameter writes now. The processor calls this before handling a block's MIDI,
    // so a note that arrives with a parameter change starts with the new hold, phase and LFO reset.
    void applyPending() { if (prepared) consumeEdits(); }

    // Audio-thread immediate parameter update (used by DAW host automation for macros and master level).
    // Compare with the audio-owned destination, including an in-flight UI
    // ramp. A later DAW return to a former UI value must still be applied.
    void syncHostTarget (int index, float value) noexcept
    {
        if (index >= 0 && index < kNumParams && std::abs (value - target[index]) > 1e-6f)
            setParamImmediate (index, value);
    }
    void setParamImmediate (int index, float value) noexcept
    {
        if (index < 0 || index >= kNumParams) return;
        base[(size_t) index] = target[(size_t) index] = value;
        rampLeft[(size_t) index] = 0;
    }

    void setPitchBend (float bipolar) noexcept { pitchBendVal = clampf (bipolar, -1.f, 1.f); }
    void setModWheel (float v) noexcept { modWheelVal = clamp01 (v); }
    void setAftertouch (float v) noexcept { aftertouchVal = clamp01 (v); }
    void setSustainPedal (bool down) noexcept
    {
        sustainDown = down;
        if (! down)
        {
            for (auto& v : voices)
                if (v.active && v.sustained) { v.sustained = false; v.released = true; for (auto& e : v.env) e.release(); }
        }
    }

    // Audio thread only. Release tails alone should not suppress a preview.
    bool previewBusy() const noexcept
    {
        if (arpHeldCount > 0 || sustainDown) return true;
        for (const auto& v : voices)
            if (v.active && ! v.released) return true;
        return false;
    }

    void noteOn (int note, float vel)
    {
        if (base[idx (P::arp_on)] > 0.5f)
        {
            arpNoteOn (note, vel);
            return;
        }
        if (note < 0 || note > 127) return;
        removeDirectKey (note); // a repeated pitch moves to the top
        if (monoMode())
            for (int i = 0; i < directCount; ++i) directKeys[i].suspended = true;
        directKeys[directCount++] = { note, vel, false };
        triggerVoiceNoteOn (note, mapKeyboardNote (note), vel, Origin::direct);
    }
    void noteOff (int note)
    {
        if (base[idx (P::arp_on)] > 0.5f) arpNoteOff (note);
        const bool wasLast = removeDirectKey (note);
        if (wasLast && directCount > 0 && directKeys[directCount - 1].suspended)
        {
            // Reuse the still-gated voice in legato mode. A preset may have
            // switched back to poly since this key displaced its predecessor.
            if (! monoMode()) triggerVoiceNoteOff (note, Origin::direct);
            auto& key = directKeys[directCount - 1];
            key.suspended = false;
            triggerVoiceNoteOn (key.note, mapKeyboardNote (key.note), key.vel, Origin::direct);
            return;
        }
        triggerVoiceNoteOff (note, Origin::direct);
    }
    void allNotesOff()
    {
        directCount = 0;
        sustainDown = false; hasLastNote = false;
        for (int i = 0; i < kMaxVoices; ++i)
        {
            voices[(size_t) i].active = false;
            voices[(size_t) i].sustained = false;
            voices[(size_t) i].drift.seedForVoice (i);
        }
        for (int l = 0; l < kNumLfos; ++l) lfoChaos[l].reset (l + 1);
        for (auto& w : analogWarmth) w.reset();
        rng.s = 0x9E3779B9u;
        arpRng.s = 0xA5A5A5A5u;
        resetArpState();
    }

    void allSoundOff()
    {
        allNotesOff();
        if (panicMuted) return;
        panicMuted = true;
        for (auto& state : fxState)
            if (state.type >= 0) state.resetStates();
    }

    // Hosts may hand over more samples than prepare() announced; process in chunks rather than truncate.
    void process (float* outL, float* outR, int n)
    {
        if (! prepared) { std::fill (outL, outL + n, 0.f); std::fill (outR, outR + n, 0.f); return; }
        consumeEdits();
        renderPendingBlock (outL, outR, n);
    }

    // Processor takes one coherent snapshot before dispatching sample-offset MIDI.
    void renderPendingBlock (float* outL, float* outR, int n)
    {
        if (! prepared || ! activeEdits) return;
        // End a chunk exactly at each meter boundary so the control snapshot
        // cannot describe sound rendered after the reported sampleEnd.
        for (int done = 0; done < n; )
        {
            const int m = std::min ({n - done, maxBlockSize, meter.remaining()});
            processChunk (outL + done, outR + done, m);
            done += m;
        }
    }

private:
    // Modulation, ramps and envelope coefficients are refreshed every kSub samples, so an LFO at
    // 1/16 sweeping a cutoff moves in about 0.7 ms steps instead of one step per host block.
    static constexpr int kSub = 32;

    inline int mapKeyboardNote (int rawNote) const noexcept
    {
        const int transposed = std::clamp (rawNote + (int) std::round (base[idx (P::kb_transpose)]), 0, 127);
        const int keyRoot = std::clamp ((int) std::round (base[idx (P::kb_key)]), 0, 11);
        const int scaleIdx = std::clamp ((int) std::round (base[idx (P::kb_scale)]), 0, 9);
        return quantizeNoteToScale (transposed, keyRoot, scaleIdx);
    }

    // Direct keys are tracked by raw MIDI pitch, independently of generated
    // arp gates and scale quantisation. Only mono steals suspend a held key.
    struct DirectKey { int note; float vel; bool suspended; };
    DirectKey directKeys[128] {};
    int directCount = 0;

    bool removeDirectKey (int note) noexcept
    {
        for (int i = 0; i < directCount; ++i)
        {
            if (directKeys[i].note != note) continue;
            --directCount;
            for (int j = i; j < directCount; ++j) directKeys[j] = directKeys[j + 1];
            return i == directCount;
        }
        return false;
    }

    bool monoMode() const noexcept
    {
        const int mode = (int) base[idx (P::voice_mode)];
        return mode == E::voice_mode::mono || mode == E::voice_mode::legato;
    }

    enum class Origin { direct, arp };
    void triggerVoiceNoteOn (int rawNote, int note, float vel, Origin origin)
    {
        const int mode = (int) base[idx (P::voice_mode)];
        const bool isMono = monoMode();
        const bool isLegato = mode == E::voice_mode::legato;
        const int polyLimit = isMono ? 1 : std::clamp ((int) base[idx (P::voice_poly)], 1, kMaxVoices);
        const float portaMs = base[idx (P::voice_porta_time)];
        const bool portaAlways = base[idx (P::voice_porta_always)] > 0.5f;

        bool anyHeld = false;
        for (auto& x : voices) if (x.active && ! x.released) { anyHeld = true; break; }
        for (int i = polyLimit; i < kMaxVoices; ++i) voices[(size_t) i].active = false;

        Voice* v = nullptr;
        if (isMono)
        {
            v = &voices[0];
        }
        else
        {
            for (int i = 0; i < polyLimit; ++i) if (! voices[(size_t) i].active) { v = &voices[(size_t) i]; break; }
            if (! v)
            {
                float best = 2.f;
                for (int i = 0; i < polyLimit; ++i) if (voices[(size_t) i].env[0].level < best) { best = voices[(size_t) i].env[0].level; v = &voices[(size_t) i]; }
            }
        }

        const bool glide = portaMs > 0.5f && (portaAlways || anyHeld) && hasLastNote;
        const bool skipRetrig = isLegato && anyHeld && v->active;
        if (! v->active) for (auto& e : v->env) e.level = 0.f; // a free voice starts from silence; a stolen one keeps its level to avoid a click
        v->active = true; v->rawNote = rawNote; v->note = note; v->vel = vel; v->released = false; v->sustained = false; v->age = 0;
        v->origin = origin;
        v->targetNote = (float) note;
        panicMuted = false;
        if (glide)
        {
            const float startN = skipRetrig ? v->currentNote : lastNote;
            v->portaStartNote = startN;
            v->currentNote = startN;
            v->portaProgress = 0.f;
        }
        else
        {
            v->portaStartNote = (float) note;
            v->currentNote = (float) note;
            v->portaProgress = 1.f;
        }

        const float envCurve = clamp01 (base[idx (P::analog_envCurve)]);
        const float driftAmt = clamp01 (base[idx (P::analog_drift)]);
        const float envTol = lerp (1.f, v->drift.fixedEnvScale, envCurve * driftAmt);
        for (int e = 0; e < 4; ++e)
        {
            const bool invLeg = base[envBase (e) + off::eInvLeg] > 0.5f;
            if (! skipRetrig || invLeg)
            {
                if (skipRetrig && invLeg) v->env[e].level = 0.f;
                v->env[e].start (base.data(), e, sr, (float) tempo, envCurve, envTol);
            }
        }

        if (! skipRetrig)
        {
            const float startPh[3] = { base[oscBase (0) + off::oscPhase] / 360.f, base[oscBase (1) + off::oscPhase] / 360.f, base[oscBase (2) + off::oscPhase] / 360.f };
            const float randAmt[3] = { clamp01 (base[oscBase (0) + off::oscRand]), clamp01 (base[oscBase (1) + off::oscRand]), clamp01 (base[oscBase (2) + off::oscRand]) };
            for (int u = 0; u < kMaxUnison; ++u)
            {
                float pA = startPh[0] + randAmt[0] * (rng.next() * 0.5f + 0.5f); v->phA[u] = pA - std::floor (pA);
                float pB = startPh[1] + randAmt[1] * (rng.next() * 0.5f + 0.5f); v->phB[u] = pB - std::floor (pB);
                float pC = startPh[2] + randAmt[2] * (rng.next() * 0.5f + 0.5f); v->phC[u] = pC - std::floor (pC);
            }
            v->voiceRand = rng.next();
            v->phSub = 0.f;
            v->prevOsc[0] = v->prevOsc[1] = v->prevOsc[2] = 0.f;
            v->lastOscTap[0] = v->lastOscTap[1] = v->lastOscTap[2] = 0.f;
            v->lastFilterTap[0] = v->lastFilterTap[1] = 0.f;
            v->noise.s = 0x9E3779B9u; // noise restarts per note, so the noise sample plays from a fixed start
            v->analogNoise.reset (base[idx (P::noise_phase)]);
            for (auto& f : v->f1) f.reset();
            for (auto& f : v->f2) f.reset();
            for (int k = 0; k < 3; ++k) for (int w = 0; w < 2; ++w) for (int c = 0; c < 2; ++c) v->warpFlt[k][w][c].reset();
            for (int l = 0; l < kNumLfos; ++l)
            {
                const int lb = lfoBase (l);
                const int lmode = (int) base[lb + off::lMode];
                if (lmode == E::lfo1_mode::trigger || lmode == E::lfo1_mode::envelope)
                {
                    lfoPhase[l] = 0.f;
                    lfoElapsed[l] = 0.f;
                    lfoDone[l] = false;
                    lfoRand[l] = rng.next();
                }
                else if (lmode == E::lfo1_mode::lorenz || lmode == E::lfo1_mode::rossler)
                {
                    lfoElapsed[l] = 0.f;
                    lfoDone[l] = false;
                }
            }
            ++noteTriggerCounter;
        }
        lastNote = (float) note; hasLastNote = true;
    }

    void triggerVoiceNoteOff (int note, Origin origin)
    {
        for (auto& v : voices)
        {
            if (v.active && ! v.released && v.origin == origin && v.rawNote == note)
            {
                if (sustainDown) { v.sustained = true; }
                else { v.released = true; for (auto& e : v.env) e.release(); }
            }
        }
    }

    // Arpeggiator, no allocation
    struct ArpNote { int note = 0; float vel = 0.8f; bool physicallyHeld = false; };
    static constexpr int kMaxArpHeld = 16;

    void resetArpState() noexcept
    {
        arpHeldCount = 0; arpStepIndex = 0; arpRepeatCount = 0; arpTotalSteps = 0;
        arpPlayingNote = -1; arpPhaseSamples = 0.f; arpGateSamples = 0.f;
        arpStepActive = false; arpWasOn = false;
    }
    void arpNoteOn (int rawNote, float vel) noexcept
    {
        const bool latch = base[idx (P::arp_latch)] > 0.5f;
        if (latch)
        {
            bool anyPhys = false;
            for (int i = 0; i < arpHeldCount; ++i) if (arpHeld[i].physicallyHeld) { anyPhys = true; break; }
            if (! anyPhys) arpHeldCount = 0;
        }
        for (int i = 0; i < arpHeldCount; ++i)
        {
            if (arpHeld[i].note == rawNote) { arpHeld[i].vel = vel; arpHeld[i].physicallyHeld = true; return; }
        }
        if (arpHeldCount < kMaxArpHeld)
        {
            const bool wasEmpty = arpHeldCount == 0;
            arpHeld[arpHeldCount++] = { rawNote, vel, true };
            if (wasEmpty) { arpStepIndex = 0; arpRepeatCount = 0; arpTotalSteps = 0; arpPhaseSamples = 0.f; }
        }
    }
    void arpNoteOff (int rawNote) noexcept
    {
        const bool latch = base[idx (P::arp_latch)] > 0.5f;
        for (int i = 0; i < arpHeldCount; ++i)
        {
            if (arpHeld[i].note == rawNote)
            {
                if (latch) { arpHeld[i].physicallyHeld = false; }
                else
                {
                    for (int j = i; j + 1 < arpHeldCount; ++j) arpHeld[j] = arpHeld[j + 1];
                    --arpHeldCount;
                }
                break;
            }
        }
        if (arpHeldCount == 0 && arpStepActive && arpPlayingNote >= 0)
        {
            triggerVoiceNoteOff (arpPlayingNote, Origin::arp);
            arpPlayingNote = -1; arpStepActive = false;
        }
    }
    void stepArp (int m)
    {
        const bool on = base[idx (P::arp_on)] > 0.5f;
        if (! on)
        {
            if (arpWasOn || arpHeldCount > 0)
            {
                if (arpStepActive && arpPlayingNote >= 0) triggerVoiceNoteOff (arpPlayingNote, Origin::arp);
                resetArpState();
            }
            return;
        }
        arpWasOn = true;
        if (arpHeldCount <= 0) return;

        static constexpr float kArpBeats[8] = { 4.f, 2.f, 1.f, 0.5f, 0.25f, 0.125f, 1.f / 3.f, 1.f / 6.f };
        const int div = std::clamp ((int) std::round (base[idx (P::arp_division)]), 0, 7);
        const float swing = clamp01 (base[idx (P::kb_swing)]);
        const float baseStepSamp = std::max (64.f, kArpBeats[div] * 60.f / (float) std::max (20.0, tempo) * sr);

        if (arpStepActive)
        {
            arpGateSamples -= (float) m;
            if (arpGateSamples <= 0.f && arpPlayingNote >= 0)
            {
                triggerVoiceNoteOff (arpPlayingNote, Origin::arp);
                arpPlayingNote = -1; arpStepActive = false;
            }
        }

        arpPhaseSamples -= (float) m;
        if (arpPhaseSamples <= 0.f)
        {
            if (arpStepActive && arpPlayingNote >= 0) { triggerVoiceNoteOff (arpPlayingNote, Origin::arp); arpPlayingNote = -1; arpStepActive = false; }

            const int shape = std::clamp ((int) std::round (base[idx (P::arp_shape)]), 0, 6);
            const int range = std::clamp ((int) std::round (base[idx (P::arp_range)]), 1, 4);
            const int repeats = std::clamp ((int) std::round (base[idx (P::arp_repeats)]), 1, 8);
            const int offset = std::clamp ((int) std::round (base[idx (P::arp_offset)]), 0, 16);
            const int trShift = std::clamp ((int) std::round (base[idx (P::arp_transposeShift)]), -24, 24);
            const float gate = clampf (base[idx (P::arp_gate)], 0.05f, 0.98f);
            const float chance = clamp01 (base[idx (P::arp_chance)]);
            const float velDec = clampf (base[idx (P::arp_velocityDecay)], -1.f, 1.f);

            // Build sorted copy of held notes on stack (zero heap allocation)
            ArpNote sorted[kMaxArpHeld];
            for (int i = 0; i < arpHeldCount; ++i) sorted[i] = arpHeld[i];
            if (shape != E::arp_shape::order)
            {
                for (int i = 1; i < arpHeldCount; ++i)
                {
                    ArpNote key = sorted[i]; int j = i - 1;
                    while (j >= 0 && sorted[j].note > key.note) { sorted[j + 1] = sorted[j]; --j; }
                    sorted[j + 1] = key;
                }
            }

            int seqNotes[128]; float seqVels[128]; int seqLen = 0;
            auto pushNote = [&] (int n, float v) { if (seqLen < 128) { seqNotes[seqLen] = std::clamp (n, 0, 127); seqVels[seqLen] = v; ++seqLen; } };

            if (shape == E::arp_shape::down || shape == E::arp_shape::downup)
            {
                for (int oct = range - 1; oct >= 0; --oct)
                    for (int i = arpHeldCount - 1; i >= 0; --i) pushNote (sorted[i].note + oct * 12, sorted[i].vel);
                if (shape == E::arp_shape::downup && seqLen > 1)
                {
                    const int baseLen = seqLen;
                    for (int i = baseLen - 2; i >= 1; --i) pushNote (seqNotes[i], seqVels[i]);
                }
            }
            else if (shape == E::arp_shape::pattern)
            {
                static constexpr int kPatOff[4] = { 0, 12, 7, 5 };
                for (int oct = 0; oct < range; ++oct)
                    for (int i = 0; i < arpHeldCount; ++i)
                        for (int p = 0; p < 4; ++p)
                            pushNote (sorted[i].note + oct * 12 + kPatOff[p], sorted[i].vel);
            }
            else
            {
                for (int oct = 0; oct < range; ++oct)
                    for (int i = 0; i < arpHeldCount; ++i) pushNote (sorted[i].note + oct * 12, sorted[i].vel);
                if (shape == E::arp_shape::updown && seqLen > 1)
                {
                    const int baseLen = seqLen;
                    for (int i = baseLen - 2; i >= 1; --i) pushNote (seqNotes[i], seqVels[i]);
                }
            }

            if (seqLen > 0)
            {
                int idxStep = (arpStepIndex + offset) % seqLen;
                if (shape == E::arp_shape::random)
                {
                    const float u = arpRng.next() * 0.5f + 0.5f;
                    idxStep = std::clamp ((int) (u * (float) seqLen), 0, seqLen - 1);
                }
                const int cycle = (arpStepIndex / seqLen) + arpRepeatCount;
                const int shifted = std::clamp (seqNotes[idxStep] + trShift * (cycle % 4), 12, 115);
                const float velScale = clampf (1.f - velDec * 0.14f * (float) (arpTotalSteps % 8), 0.08f, 1.4f);
                const float stepVel = clampf (seqVels[idxStep] * velScale, 0.05f, 1.f);
                const float roll = arpRng.next() * 0.5f + 0.5f;
                const float stepLen = (arpTotalSteps % 2 == 0) ? baseStepSamp * (1.f + 0.45f * swing) : baseStepSamp * (1.f - 0.45f * swing);

                if (chance >= 0.999f || roll <= chance)
                {
                    const int quantized = mapKeyboardNote (shifted);
                    triggerVoiceNoteOn (shifted, quantized, stepVel, Origin::arp);
                    arpPlayingNote = shifted;
                    arpStepActive = true;
                    arpGateSamples = std::max (16.f, stepLen * gate);
                }

                ++arpRepeatCount;
                if (arpRepeatCount >= repeats) { arpRepeatCount = 0; ++arpStepIndex; }
                ++arpTotalSteps;
                arpPhaseSamples += std::max (32.f, stepLen);
            }
        }
    }

    void processChunk (float* outL, float* outR, int n)
    {
        const RackSpec& rack = activeEdits->rack;
        syncFxTypes (rack);

        for (int b = 0; b < kMaxBuses; ++b) { std::fill (busL[b].begin(), busL[b].begin() + n, 0.f); std::fill (busR[b].begin(), busR[b].begin() + n, 0.f); }
        std::fill (directBusL.begin(), directBusL.begin() + n, 0.f); std::fill (directBusR.begin(), directBusR.begin() + n, 0.f);
        std::fill (mixL.begin(), mixL.begin() + n, 0.f); std::fill (mixR.begin(), mixR.begin() + n, 0.f);

        for (int off = 0; off < n; off += kSub)
        {
            const int m = std::min (kSub, n - off);
            stepRamps (m);
            stepArp (m);
            computeGlobalEff (rack);
            advanceLfos (m, tempo);
            computeGlobalEff (rack);
            for (auto& v : voices) if (v.active) renderVoice (v, rack, off, m);

            const float warmth = clamp01 (eff[idx (P::analog_warmth)]);
            if (warmth > 1e-4f)
            {
                for (int i = 0; i < m; ++i)
                {
                    const size_t k = (size_t) (off + i);
                    for (int b = 0; b < kMaxBuses; ++b)
                        analogWarmth[b].processSample (busL[b][k], busR[b][k], warmth, sr);
                    analogWarmth[3].processSample (directBusL[k], directBusR[k], warmth, sr);
                }
            }
        }
        int activeCount = 0; for (auto& v : voices) if (v.active) ++activeCount;

        for (auto& fx : fxState) fx.processed = false;
        if (! panicMuted) processRack (rack, n);
        const float gMain   = eff[idx (P::mix_main_level)];
        const float gBus1   = eff[idx (P::mix_bus1_level)];
        const float gBus2   = eff[idx (P::mix_bus2_level)];
        const float gDirect = eff[idx (P::mix_direct_level)];
        const float master  = eff[idx (P::master_level)];
        for (int i = 0; i < n; ++i)
        {
            const size_t k = (size_t) i;
            mixL[k] = busL[0][k] * gMain + busL[1][k] * gBus1 + busL[2][k] * gBus2 + directBusL[k] * gDirect;
            mixR[k] = busR[0][k] * gMain + busR[1][k] * gBus1 + busR[2][k] * gBus2 + directBusR[k] * gDirect;
            const float left = mixL[k] * master, right = mixR[k] * master;
            const float l = std::isfinite (left) ? left : 0.f;
            const float r = std::isfinite (right) ? right : 0.f;
            if (outL == outR)
                outL[i] = 0.5f * l + 0.5f * r;
            else
            {
                outL[i] = l;
                outR[i] = r;
            }
        }
        measure (outL, outR, n, activeCount);
    }

    struct Edits
    {
        RackSpec rack;
        std::array<float, kNumParams> values {}, ramps {};
        std::array<uint64_t, kNumParams> revision {};
    };

    // Envelope coefficients are recomputed every sub-block from the live values, so "shorter
    // release" or "sustain down" changes a note that is already held.
    struct Env
    {
        enum Stage { Idle, Attack, Hold, Decay, Sustain, Release } stage = Idle;
        float level = 0.f, aInc = 0.f, aRcCoef = 0.f, envCurve = 0.5f, dCoef = 0.f, rCoef = 0.f, sus = 1.f; int holdLeft = 0;

        static inline float snapToBpmMs (float ms, float bpm) noexcept
        {
            if (ms <= 0.5f) return ms;
            const float beatMs = 60000.f / std::clamp (bpm, 20.f, 300.f);
            const float ratio = std::max (ms / beatMs, 1.f / 64.f);
            const float pow2 = std::round (std::log2 (ratio));
            return std::clamp (beatMs * std::pow (2.f, pow2), 1.f, 32000.f);
        }
        void update (const float* p, int e, float sr, float bpm = 120.f, float curve01 = 0.5f, float tolScale = 1.f)
        {
            const int b = envBase (e);
            const bool bpmOn = p[b + off::eBpm] > 0.5f;
            float atk = std::max (0.5f, p[b + off::eAtk]);
            float dec = std::max (1.f, p[b + off::eDec]);
            float rel = std::max (1.f, p[b + off::eRel]);
            if (bpmOn) { atk = snapToBpmMs (atk, bpm); dec = snapToBpmMs (dec, bpm); rel = snapToBpmMs (rel, bpm); }
            atk *= tolScale; dec *= tolScale; rel *= tolScale;
            sus = clamp01 (p[b + off::eSus]);
            envCurve = clamp01 (curve01);
            const float atkSamp = std::max (1.f, atk * 0.001f * sr);
            aInc = 1.f / atkSamp;
            aRcCoef = 1.f - std::exp (-2.6f / atkSamp); // RC charge curve that reaches 1.0 in atkSamp
            const float expShape = lerp (0.42f, 0.28f, envCurve); // centered at 0.35 when analog.envCurve = 0.5
            dCoef = std::exp (-1.f / (dec * 0.001f * sr * expShape));
            rCoef = std::exp (-1.f / (rel * 0.001f * sr * expShape));
        }
        void start (const float* p, int e, float sr, float bpm = 120.f, float curve01 = 0.5f, float tolScale = 1.f)
        {
            update (p, e, sr, bpm, curve01, tolScale);
            const int b = envBase (e);
            float holdMs = p[b + off::eHold];
            if (p[b + off::eBpm] > 0.5f && holdMs > 0.5f) holdMs = snapToBpmMs (holdMs, bpm);
            holdLeft = (int) (holdMs * tolScale * 0.001f * sr);
            stage = Attack;
        }
        void release() { if (stage != Idle) stage = Release; }
        inline float next() noexcept
        {
            switch (stage)
            {
                case Attack:
                {
                    const float step = lerp (aInc, (1.08f - level) * aRcCoef, envCurve);
                    level += std::max (1e-6f, step);
                    if (level >= 1.f) { level = 1.f; stage = holdLeft > 0 ? Hold : Decay; }
                    break;
                }
                case Hold: if (--holdLeft <= 0) stage = Decay; break;
                case Decay: level = sus + (level - sus) * dCoef; if (std::abs (level - sus) < 0.0005f) { level = sus; stage = Sustain; } break;
                case Sustain: level += (sus - level) * 0.002f; break; // follows a live sustain change in about 10 ms
                case Release: level *= rCoef; if (level < 0.0003f) { level = 0.f; stage = Idle; } break;
                default: break;
            }
            return level;
        }
    };

    struct Voice
    {
        bool active = false, released = false, sustained = false; int note = 60, rawNote = 60; float vel = 0.8f; int age = 0;
        Origin origin = Origin::direct;
        int voiceSlot = 0;
        float voiceRand = 0.f;
        float currentNote = 60.f, targetNote = 60.f, portaStartNote = 60.f, portaProgress = 1.f;
        float phA[kMaxUnison] = {}, phB[kMaxUnison] = {}, phC[kMaxUnison] = {}, phSub = 0.f;
        float prevOsc[3] = {}, lastOscTap[3] = {}, lastFilterTap[2] = {};
        Env env[4];
        SynthFilter f1[2], f2[2];
        SVF warpFlt[3][2][2];
        Rng noise;
        AnalogNoise analogNoise;
        AnalogDrift drift;
    };

    struct FxState
    {
        int type = -1;
        bool processed = false;
        float cur[FX::kMaxSlotParams] = {};
        DelayLine dl[2], pre[2], chorus[2], ch2[2], flg[2], bodeDelay[2]; Comb comb[2][4]; Allpass ap[2][4];
        OnePole lp[2], hp[2], fbLp[2], env, split[2], hc[2], lc[2], bodeBlur[2]; Biquad eq1[2], eq2[2]; SynthFilter fxFlt[2]; SVF dist[2];
        SVF xo1[2], xo2[2]; float bandEnv[3] = {}; // multiband compressor crossovers and band followers
        AdaaTanh adaaTanh[2]; AdaaSoftClip adaaSoft[2]; AdaaHardClip adaaHard[2];
        HilbertPair hilb[2];
        LR4Crossover lr1[2], lr2[2];
        CompactConvolver conv;
        float phZ[2][16] = {};
        float phFb[2] = {}, bodeFb[2] = {}, bodeBlurZ[2] = {};
        float inPow = 0.f, outPow = 0.f, autoG = 1.f;  // compressor loudness match
        float chorusPhase = 0.f, phaserPhase = 0.f, flangerPhase = 0.f, bodePhase = 0.f, revModPhase = 0.f;
        float gainReduction = 0.f, holdL = 0.f, holdR = 0.f, prevDistL = 0.f, prevDistR = 0.f;
        float dcX[2] = {}, dcY[2] = {}; bool dcPrimed = false; // distortion DC blocker
        int holdCount = 0; uint32_t lastNoteTrigger = 0;
        void resetStates()
        {
            for (int c = 0; c < 2; ++c)
            {
                dl[c].clear(); pre[c].clear(); chorus[c].clear(); ch2[c].clear(); flg[c].clear(); bodeDelay[c].clear();
                if (type == (int) FX::Type::reverb)
                {
                    for (auto& cb : comb[c]) { cb.d.clear(); cb.damp.z = 0.f; }
                    for (auto& a : ap[c]) a.d.clear();
                }
                fxFlt[c].reset(); dist[c].reset(); xo1[c].reset(); xo2[c].reset();
                lp[c].z = hp[c].z = fbLp[c].z = split[c].z = hc[c].z = lc[c].z = bodeBlur[c].z = 0.f;
                eq1[c] = Biquad(); eq2[c] = Biquad();
                adaaTanh[c].reset(); adaaSoft[c].reset(); adaaHard[c].reset();
                hilb[c].reset(); lr1[c].reset(); lr2[c].reset();
                for (int k = 0; k < 16; ++k) phZ[c][k] = 0.f;
                phFb[c] = bodeFb[c] = bodeBlurZ[c] = 0.f;
            }
            conv.clear();
            env.z = 0.f; gainReduction = 0.f; bandEnv[0] = bandEnv[1] = bandEnv[2] = 0.f;
            inPow = outPow = 0.f; autoG = 1.f; prevDistL = prevDistR = 0.f; dcX[0] = dcX[1] = dcY[0] = dcY[1] = 0.f; dcPrimed = false;
            chorusPhase = phaserPhase = flangerPhase = bodePhase = revModPhase = 0.f; holdCount = 0;
        }
    };

    float sr = 48000.f; int maxBlockSize = 512; bool prepared = false;
    Wavebank bank;
    std::array<float, kNumParams> base {}, target {}, eff {};
    std::array<float, kNumParams> rampStep {};
    std::array<int, kNumParams> rampLeft {};
    Edits edits;
    bool batching = false;
    Latest<Edits> pendingEdits;
    const Edits* activeEdits = nullptr;
    std::array<uint64_t, kNumParams> appliedRevision {};
    uint32_t lastRackVersion = 0;
    Latest<Features> frames;
    Meter meter;
    std::array<Voice, kMaxVoices> voices;
    std::array<FxState, kMaxSlots> fxState;
    float slotTarget[kMaxSlots][FX::kMaxSlotParams] = {};
    float lfoPhase[kNumLfos] = {}, lfoValue[kNumLfos] = {}, lfoRand[kNumLfos] = {}, lfoLast[kNumLfos] = {}, lfoElapsed[kNumLfos] = {};
    bool lfoDone[kNumLfos] = {};
    ChaosAttractor lfoChaos[kNumLfos];
    AnalogWarmthStage analogWarmth[4]; // 0 main, 1 bus1, 2 bus2, 3 direct
    float pitchBendVal = 0.f, modWheelVal = 0.f, aftertouchVal = 0.f, lastNote = 60.f;
    bool panicMuted = false;
    bool sustainDown = false, hasLastNote = false;
    uint32_t noteTriggerCounter = 0;
    ArpNote arpHeld[kMaxArpHeld];
    int arpHeldCount = 0, arpStepIndex = 0, arpRepeatCount = 0, arpTotalSteps = 0, arpPlayingNote = -1;
    float arpPhaseSamples = 0.f, arpGateSamples = 0.f;
    bool arpStepActive = false, arpWasOn = false;
    std::vector<float> mixL, mixR, voiceL, voiceR;
    std::vector<float> busL[kMaxBuses], busR[kMaxBuses], directBusL, directBusR;
    std::vector<float> bandL[3], bandR[3];
    Rng rng, arpRng;
    void consumeEdits() noexcept
    {
        if (! pendingEdits.changed() && activeEdits != nullptr) return;
        const bool wasLatched = base[idx (P::arp_latch)] > 0.5f;
        activeEdits = &pendingEdits.read();
        for (int i = 0; i < kNumParams; ++i)
        {
            if (appliedRevision[i] == activeEdits->revision[i]) continue;
            appliedRevision[i] = activeEdits->revision[i];
            target[i] = activeEdits->values[i];
            const float ms = activeEdits->ramps[i];
            if (kParams[i].type == 0 && ms > 0.f)
            {
                rampLeft[i] = std::max (1, (int) (ms * 0.001f * sr));
                rampStep[i] = (target[i] - base[i]) / (float) rampLeft[i];
            }
            else setParamImmediate (i, target[i]);
        }
        if (wasLatched && base[idx (P::arp_latch)] <= 0.5f)
        {
            int kept = 0;
            for (int i = 0; i < arpHeldCount; ++i)
                if (arpHeld[i].physicallyHeld) arpHeld[kept++] = arpHeld[i];
            arpHeldCount = kept;
            if (kept == 0)
            {
                if (arpStepActive && arpPlayingNote >= 0) triggerVoiceNoteOff (arpPlayingNote, Origin::arp);
                resetArpState();
            }
        }
    }
    void stepRamps (int m)
    {
        for (int i = 0; i < kNumParams; ++i)
        {
            int& left = rampLeft[(size_t) i]; if (left <= 0) continue;
            const int k = std::min (m, left); base[(size_t) i] += rampStep[(size_t) i] * (float) k; left -= k;
            if (left == 0) base[(size_t) i] = target[(size_t) i];
        }
    }

    void syncFxTypes (const RackSpec& rack)
    {
        const bool fresh = rack.version != lastRackVersion; lastRackVersion = rack.version;
        for (int s = 0; s < kMaxSlots; ++s)
        {
            auto& st = fxState[(size_t) s];
            const int t = s < rack.slotCount ? rack.slots[s].type : -1;
            if (t != st.type) { st.type = t; st.resetStates(); if (t >= 0) for (int p = 0; p < FX::kMaxSlotParams; ++p) { st.cur[p] = rack.slots[s].p[p]; slotTarget[s][p] = rack.slots[s].p[p]; } }
            else if (t >= 0 && fresh)
                for (int p = 0; p < FX::kMaxSlotParams; ++p) slotTarget[s][p] = rack.slots[s].p[p];
        }
    }
    // Matrix rows into a slot parameter move the value the slot smooths toward. The rack runs after the voices, so
    // an LFO reaches slot parameters once per processed chunk and the 15 ms smoothing joins the steps.
    void smoothFxSlot (int s, FxState& st, int m, const RackSpec& rack)
    {
        const int t = st.type; if (t < 0) return;
        float goal[FX::kMaxSlotParams];
        for (int p = 0; p < FX::kMaxSlotParams; ++p) goal[p] = slotTarget[s][p];
        const int first = kNumParams + s * FX::kMaxSlotParams;
        for (int r = 0; r < rack.rowCount; ++r)
        {
            const auto& row = rack.rows[r]; const int p = row.target - first;
            if (row.bypass || p < 0 || p >= FX::kTypes[t].numParams || isVoiceRow (row)) continue;
            const auto& info = FX::kTypes[t].params[p];
            if (! info.modTarget) continue;
            goal[p] = denormOf (info, normOf (info, goal[p]) + rowContribution (row, nullptr));
        }
        const float alpha = 1.f - std::exp (-(float) m / (0.015f * sr));
        for (int p = 0; p < FX::kMaxSlotParams; ++p)
        {
            const bool smooth = p < FX::kTypes[t].numParams && FX::kTypes[t].params[p].type == 0;
            if (smooth) st.cur[p] += (goal[p] - st.cur[p]) * alpha;
            else st.cur[p] = goal[p];
        }
    }

    inline float lfoShape (int shape, float ph, int l) noexcept
    {
        switch (shape)
        {
            case E::lfo1_shape::sine: return std::sin (kTwoPi * ph);
            case E::lfo1_shape::triangle: return 1.f - 4.f * std::abs (ph - 0.5f);
            case E::lfo1_shape::saw_up: return 2.f * ph - 1.f;
            case E::lfo1_shape::saw_down: return 1.f - 2.f * ph;
            case E::lfo1_shape::square: return ph < 0.5f ? 1.f : -1.f;
            case E::lfo1_shape::random: return lfoRand[l];
            case E::lfo1_shape::drawn:
            {
                // fixed 8-step descending staircase
                static constexpr float kDrawn[8] = { 1.0f, 0.72f, 0.85f, 0.35f, 0.52f, -0.15f, -0.58f, -0.95f };
                return kDrawn[std::clamp ((int) (ph * 8.f), 0, 7)];
            }
            default: return std::sin (kTwoPi * ph);
        }
    }
    static float divisionBeats (int div)
    {
        static const float beats[13] = { 16.f, 8.f, 4.f, 2.f, 1.f, 0.5f, 0.25f, 0.125f, 1.f / 1.5f, 0.5f / 1.5f, 0.25f / 1.5f, 1.5f, 0.75f };
        return beats[std::clamp (div, 0, 12)];
    }
    void advanceLfos (int n, double bpm)
    {
        const float dt = (float) n / sr;
        for (int l = 0; l < kNumLfos; ++l)
        {
            const int b = lfoBase (l);
            const bool sync = base[b + off::lSync] > 0.5f;
            const int div = (int) base[b + off::lDiv];
            const float rateHz = std::max (0.01f, eff[b + off::lRate]);
            const float hz = sync ? (float) (bpm / 60.0) / divisionBeats (div) : rateHz;
            const int mode = (int) base[b + off::lMode];
            const float delaySec = std::max (0.f, base[b + off::lDelay] * 0.001f);
            const float riseSec = std::max (0.f, base[b + off::lRise] * 0.001f);

            lfoElapsed[l] += dt;
            if (lfoElapsed[l] < delaySec)
            {
                const float smooth = clamp01 (eff[b + off::lSmooth]);
                lfoValue[l] = lfoLast[l] + (0.f - lfoLast[l]) * (1.f - 0.95f * smooth);
                lfoLast[l] = lfoValue[l];
                continue;
            }

            const float inc = hz * dt;
            if (mode == E::lfo1_mode::envelope)
            {
                if (! lfoDone[l])
                {
                    lfoPhase[l] += inc;
                    if (lfoPhase[l] >= 1.f) { lfoPhase[l] = 1.f; lfoDone[l] = true; }
                }
            }
            else
            {
                lfoPhase[l] += inc;
                if (lfoPhase[l] >= 1.f) { lfoPhase[l] -= std::floor (lfoPhase[l]); lfoRand[l] = rng.next(); }
            }

            float evalPh = lfoPhase[l] + eff[b + off::lPhase] / 360.f;
            evalPh -= std::floor (evalPh);

            float v = 0.f;
            if (mode == E::lfo1_mode::lorenz)
                v = lfoChaos[l].stepLorenz (dt * std::max (0.25f, hz * 0.5f));
            else if (mode == E::lfo1_mode::rossler)
                v = lfoChaos[l].stepRossler (dt * std::max (0.25f, hz * 0.5f));
            else if (mode == E::lfo1_mode::path)
                v = std::sin (kTwoPi * evalPh) * 0.65f + std::cos (kTwoPi * evalPh * 1.5f + 0.7f) * 0.35f; // HEURISTIC 2D orbital path projection
            else
            {
                v = lfoShape ((int) base[b + off::lShape], evalPh, l);
                if (mode == E::lfo1_mode::envelope) v = 0.5f + 0.5f * v; // unipolar one-shot envelope contour
            }

            const float activeSec = lfoElapsed[l] - delaySec;
            const float riseGain = riseSec > 0.0005f ? clamp01 (activeSec / riseSec) : 1.f;
            v *= riseGain;

            const float smooth = clamp01 (eff[b + off::lSmooth]);
            lfoValue[l] = lfoLast[l] + (v - lfoLast[l]) * (1.f - 0.95f * smooth);
            lfoLast[l] = lfoValue[l];
        }
    }

    inline float sourceValue (int src, const Voice* v) const noexcept
    {
        // Order follows catalogs.modSources: env1..4, lfo1..10, macro1..8, velocity, note, modwheel, aftertouch, pitchbend, random, voices, oscA..C, filter1..2
        if (src < 4) return v ? v->env[src].level : 0.f;
        if (src < 14) { const int l = src - 4; return (l >= 0 && l < kNumLfos) ? lfoValue[l] : 0.f; }
        if (src < 22) return base[macroBase (src - 14)];
        if (src == Cat::modSources::velocity) return v ? v->vel : 0.f;
        if (src == Cat::modSources::note) return v ? (float) v->note / 127.f : 0.f;
        if (src == Cat::modSources::modwheel) return modWheelVal;
        if (src == Cat::modSources::aftertouch) return aftertouchVal;
        if (src == Cat::modSources::pitchbend) return pitchBendVal;
        if (src == Cat::modSources::random) return v ? v->voiceRand : 0.f;
        if (src == Cat::modSources::voices) return v ? ((float) v->voiceSlot / 15.f * 2.f - 1.f) : 0.f;
        if (src == Cat::modSources::oscA) return v ? v->lastOscTap[0] : 0.f;
        if (src == Cat::modSources::oscB) return v ? v->lastOscTap[1] : 0.f;
        if (src == Cat::modSources::oscC) return v ? v->lastOscTap[2] : 0.f;
        if (src == Cat::modSources::filter1) return v ? v->lastFilterTap[0] : 0.f;
        if (src == Cat::modSources::filter2) return v ? v->lastFilterTap[1] : 0.f;
        return 0.f;
    }
    static bool isVoiceSource (int src) noexcept { return src >= 0 && src < kNumModSources && kModSourcePerVoice[src]; }
    static bool isVoiceRow (const RackSpec::Row& row) noexcept { return isVoiceSource (row.source) || (row.aux > 0 && isVoiceSource (row.aux - 1)); }
    static inline float applyModCurve (float s, float curve) noexcept
    {
        if (std::abs (curve) < 1e-4f) return s;
        const float sign = s < 0.f ? -1.f : 1.f;
        const float mag = clamp01 (std::abs (s));
        return sign * std::pow (mag, std::pow (4.f, clampf (curve, -1.f, 1.f)));
    }
    inline float rowContribution (const RackSpec::Row& row, const Voice* v) const noexcept
    {
        float val = applyModCurve (sourceValue (row.source, v), row.curve);
        if (row.aux > 0) val *= sourceValue (row.aux - 1, v);
        return row.amount * val;
    }

    void computeGlobalEff (const RackSpec& rack)
    {
        eff = base;
        for (int r = 0; r < rack.rowCount; ++r)
        {
            const auto& row = rack.rows[r];
            if (row.bypass || row.target < 0 || row.target >= kNumParams || isVoiceRow (row)) continue;
            const auto& info = kParams[row.target];
            if (info.type > 1) continue;
            eff[(size_t) row.target] = denormOf (info, normOf (info, eff[(size_t) row.target]) + rowContribution (row, nullptr));
        }
    }
    // Only targets marked modPerVoice in the schema may be read here; the validator lets per-voice sources reach exactly those.
    inline float vp (int index, const Voice& v, const RackSpec& rack) const noexcept
    {
        assert (kParams[index].modPerVoice);
        float x = eff[(size_t) index];
        for (int r = 0; r < rack.rowCount; ++r)
        {
            const auto& row = rack.rows[r];
            if (row.bypass || row.target != index || ! isVoiceRow (row)) continue;
            const auto& info = kParams[index];
            x = denormOf (info, normOf (info, x) + rowContribution (row, &v));
        }
        return x;
    }

    inline int mipFor (float hz) const noexcept
    {
        const float lim = sr * 0.45f; int m = 0;
        while (m < kMips - 1 && hz * (float) Wavebank::harmLimit (m) > lim) ++m;
        return m;
    }

    // Renders n samples of one voice and adds them to the bus buffers at offset off. Called once per sub-block,
    // so every modulated value below (cutoff, WT position, warp amount, levels) is refreshed every kSub samples.
    void renderVoice (Voice& v, const RackSpec& rack, int off, int n)
    {
        const float portaMs = base[idx (P::voice_porta_time)];
        if (portaMs > 0.5f && v.portaProgress < 1.f)
        {
            v.portaProgress = std::min (1.f, v.portaProgress + (float) n / (portaMs * 0.001f * sr));
            const float curve = clampf (base[idx (P::voice_porta_curve)], -1.f, 1.f);
            const float shaped = std::pow (v.portaProgress, std::pow (4.f, curve));
            v.currentNote = lerp (v.portaStartNote, v.targetNote, shaped);
        }
        else { v.currentNote = v.targetNote; v.portaProgress = 1.f; }

        const float driftAmt = clamp01 (vp (idx (P::analog_drift), v, rack));
        const float envCurve = clamp01 (vp (idx (P::analog_envCurve), v, rack));
        const float driftCents = v.drift.stepCents (driftAmt, n, sr);
        const float envTol = lerp (1.f, v.drift.fixedEnvScale, envCurve * driftAmt);
        const float cutoffTol = lerp (1.f, v.drift.fixedCutoffRatio, driftAmt);

        const float noteHz = 440.f * std::pow (2.f, (v.currentNote + pitchBendVal * 2.f + driftCents * 0.01f - 69.f) / 12.f);
        std::fill (voiceL.begin(), voiceL.begin() + n, 0.f); std::fill (voiceR.begin(), voiceR.begin() + n, 0.f);
        for (int e = 0; e < 4; ++e) v.env[e].update (eff.data(), e, sr, (float) tempo, envCurve, envTol);

        // Oscillator settings for this sub-block, for A, B and C with two warps each.
        static constexpr int mixOscLvl[3] = { (int) P::mix_oscA_level, (int) P::mix_oscB_level, (int) P::mix_oscC_level };
        static constexpr int mixOscPan[3] = { (int) P::mix_oscA_pan,   (int) P::mix_oscB_pan,   (int) P::mix_oscC_pan };
        struct OscCfg
        {
            bool on; int table; float pos; float hz; int uni; float det; float blend; float width; float pan; float level;
            int warp1Mode; float warp1Amt; int warp1Src;
            int warp2Mode; float warp2Amt; int warp2Src;
            int route; int mip;
        } o[3];
        for (int k = 0; k < 3; ++k)
        {
            const int b = oscBase (k);
            o[k].on = base[b] > 0.5f;
            o[k].table = (int) base[b + off::oscTable];
            o[k].pos = vp (b + off::oscPos, v, rack);
            const float semis = vp (b + off::oscOct, v, rack) * 12.f + vp (b + off::oscSemi, v, rack) + vp (b + off::oscCoarse, v, rack) + vp (b + off::oscFine, v, rack) * 0.01f;
            o[k].hz = noteHz * std::pow (2.f, semis / 12.f);
            o[k].uni = std::clamp ((int) base[b + off::oscUni], 1, kMaxUnison);
            o[k].det = vp (b + off::oscDet, v, rack); o[k].blend = vp (b + off::oscBlend, v, rack); o[k].width = vp (b + off::oscWidth, v, rack);
            o[k].pan = clampf (vp (b + off::oscPan, v, rack) + vp (mixOscPan[k], v, rack), -1.f, 1.f);
            o[k].level = vp (b + off::oscLevel, v, rack) * vp (mixOscLvl[k], v, rack);
            o[k].warp1Mode = (int) base[b + off::oscWarpMode]; o[k].warp1Amt = vp (b + off::oscWarpAmt, v, rack); o[k].warp1Src = (int) base[b + off::oscWarpSrc];
            o[k].warp2Mode = (int) base[b + off::oscWarp2Mode]; o[k].warp2Amt = vp (b + off::oscWarp2Amt, v, rack); o[k].warp2Src = (int) base[b + off::oscWarp2Src];
            o[k].route = (int) base[b + off::oscRoute];
            o[k].mip = mipFor (o[k].hz * (1.f + o[k].det * 0.06f));
            if (o[k].warp1Mode == Cat::warpModes::filter)
            {
                const float wfHz = 180.f * std::pow (80.f, 1.f - clamp01 (o[k].warp1Amt));
                for (int c = 0; c < 2; ++c) v.warpFlt[k][0][c].set (wfHz, 0.55f, sr);
            }
            if (o[k].warp2Mode == Cat::warpModes::filter)
            {
                const float wfHz = 180.f * std::pow (80.f, 1.f - clamp01 (o[k].warp2Amt));
                for (int c = 0; c < 2; ++c) v.warpFlt[k][1][c].set (wfHz, 0.55f, sr);
            }
        }

        const bool subOn = base[idx (P::sub_on)] > 0.5f; const int subShape = (int) base[idx (P::sub_shape)];
        const float subHz = noteHz * std::pow (2.f, base[idx (P::sub_oct)]);
        const float subLevel = vp (idx (P::sub_level), v, rack) * vp (idx (P::mix_sub_level), v, rack);
        const bool subDirect = base[idx (P::sub_directOut)] > 0.5f;
        const float subPan = clampf (vp (idx (P::sub_pan), v, rack) + vp (idx (P::mix_sub_pan), v, rack), -1.f, 1.f);
        const float subPanAng = (subPan + 1.f) * 0.25f * kPi; // equal power, unity at centre
        const float subGL = std::cos (subPanAng) * 1.41421356f, subGR = std::sin (subPanAng) * 1.41421356f;

        const bool noiseOn = base[idx (P::noise_on)] > 0.5f;
        const int noiseSample = std::clamp ((int) base[idx (P::noise_sample)], 0, 3);
        const bool noiseOneShot = base[idx (P::noise_oneShot)] > 0.5f;
        const bool noiseKeyTrack = base[idx (P::noise_keyTrack)] > 0.5f;
        const float noisePitchSemi = vp (idx (P::noise_pitch), v, rack) + (noiseKeyTrack ? (v.currentNote - 60.f) : 0.f);
        const float noisePitchRatio = 0.5f * std::pow (2.f, noisePitchSemi / 12.f);
        const float noiseLevel = vp (idx (P::noise_level), v, rack) * vp (idx (P::mix_noise_level), v, rack);
        const float noisePan = clampf (vp (idx (P::noise_pan), v, rack) + vp (idx (P::mix_noise_pan), v, rack), -1.f, 1.f);
        const float noisePanAng = (noisePan + 1.f) * 0.25f * kPi;
        const float noiseGL = std::cos (noisePanAng) * 1.41421356f, noiseGR = std::sin (noisePanAng) * 1.41421356f;

        // Filters (per voice, stereo).
        struct FCfg { bool on; float mix; float level; float mixLevel; float drive; bool driveClean; float fat; float panGL; float panGR; int route; } fc[2];
        for (int f = 0; f < 2; ++f)
        {
            const int b = filterBase (f);
            fc[f].on = base[b] > 0.5f; const int type = (int) base[b + off::fType];
            const float cutoff = vp (b + off::fCutoff, v, rack) * cutoffTol;
            const float res = vp (b + off::fRes, v, rack);
            fc[f].drive = vp (b + off::fDrive, v, rack);
            fc[f].driveClean = base[b + off::fDriveClean] > 0.5f;
            fc[f].fat = vp (b + off::fFat, v, rack);
            fc[f].mix = vp (b + off::fMix, v, rack);
            fc[f].level = vp (b + off::fLevel, v, rack);
            fc[f].mixLevel = vp (f == 0 ? idx (P::mix_filter1_level) : idx (P::mix_filter2_level), v, rack);
            const float fPan = clampf (vp (b + off::fPan, v, rack), -1.f, 1.f);
            const float fAng = (fPan + 1.f) * 0.25f * kPi;
            fc[f].panGL = std::cos (fAng) * 1.41421356f; fc[f].panGR = std::sin (fAng) * 1.41421356f;
            fc[f].route = std::clamp ((int) base[f == 0 ? idx (P::mix_filter1_route) : idx (P::mix_filter2_route)], 0, 3);
            for (int c = 0; c < 2; ++c) (f == 0 ? v.f1[c] : v.f2[c]).set (type, cutoff, res, sr, fc[f].fat);
        }
        const bool parallel = (int) base[idx (P::filters_routing)] == E::filters_routing::parallel;

        auto applyPhaseWarp = [] (float phase, int wMode, float wAmt, float modSig) noexcept -> float {
            if (wMode == Cat::warpModes::off || wAmt <= 1e-5f) return phase;
            if (wMode == Cat::warpModes::fm) return phase + wAmt * 1.0f * modSig;
            if (wMode == Cat::warpModes::sync) return std::fmod (phase * (1.f + wAmt * 6.f), 1.f);
            if (wMode == Cat::warpModes::pd) return phase + wAmt * 0.3f * std::sin (kTwoPi * phase + wAmt * modSig * 2.5f);
            if (wMode == Cat::warpModes::alt_warp)
            {
                const float pw = phase - std::floor (phase);
                return std::pow (std::max (pw, 1e-6f), 1.f + clamp01 (wAmt) * 3.5f);
            }
            return phase;
        };
        auto applyAmpWarp = [] (float s, int wMode, float wAmt, float modSig) noexcept -> float {
            if (wMode == Cat::warpModes::off || wAmt <= 1e-5f) return s;
            if (wMode == Cat::warpModes::rm) return lerp (s, s * modSig, wAmt);
            if (wMode == Cat::warpModes::am) return lerp (s, s * (0.5f + 0.5f * modSig), wAmt);
            if (wMode == Cat::warpModes::distortion) return std::tanh (s * (1.f + wAmt * 8.f));
            return s;
        };

        // 50% velocity-to-amp sensitivity so normal MIDI controller playing stays full
        // while preserving soft-to-hard dynamics and raw velocity for the mod matrix.
        const float ampVel = v.vel > 0.f ? (0.50f + 0.50f * clamp01 (v.vel)) : 0.f;

        for (int i = 0; i < n; ++i)
        {
            const float env = v.env[0].next(); for (int e = 1; e < 4; ++e) v.env[e].next();
            if (v.env[0].stage == Env::Idle) { v.active = false; break; }

            float toF1L = 0.f, toF1R = 0.f, toF2L = 0.f, toF2R = 0.f;
            float oscDirectL = 0.f, oscDirectR = 0.f;
            float subDirectL = 0.f, subDirectR = 0.f;

            // Sub and Noise computed first so they can act as zero-delay warp sources for Osc A/B/C.
            float subRaw = 0.f;
            if (subOn)
            {
                const float p = v.phSub;
                switch (subShape)
                {
                    case E::sub_shape::sine: subRaw = std::sin (kTwoPi * p); break;
                    case E::sub_shape::triangle: subRaw = 1.f - 4.f * std::abs (p - 0.5f); break;
                    case E::sub_shape::saw: subRaw = 2.f * p - 1.f; break;
                    case E::sub_shape::square: subRaw = p < 0.5f ? 1.f : -1.f; break;
                    case E::sub_shape::pulse: subRaw = p < 0.25f ? 1.f : -1.f; break;
                    default: subRaw = std::tanh (3.f * std::sin (kTwoPi * p)); break; // rounded rect, heuristic
                }
                const float subS = subRaw * subLevel * 0.8f;
                v.phSub += subHz / sr; if (v.phSub >= 1.f) v.phSub -= 1.f;
                if (subDirect) { subDirectL += subS * subGL; subDirectR += subS * subGR; }
                else { toF1L += subS * subGL; toF1R += subS * subGR; }
            }
            float noiseRaw = 0.f;
            if (noiseOn)
            {
                noiseRaw = v.analogNoise.next (noiseSample, noisePitchRatio, noiseOneShot, sr);
                const float nz = noiseRaw * noiseLevel * 0.5f;
                toF1L += nz * noiseGL; toF1R += nz * noiseGR;
            }

            // Snapshot previous oscillator center samples for symmetric mutual A<->B<->C cross-FM without instability.
            const float prevSnap[3] = { v.prevOsc[0], v.prevOsc[1], v.prevOsc[2] };
            auto warpModOf = [&] (int src) noexcept -> float {
                switch (src)
                {
                    case 0: return prevSnap[0];
                    case 1: return prevSnap[1];
                    case 2: return prevSnap[2];
                    case 3: return subRaw;
                    case 4: return noiseRaw;
                    default: return 0.f;
                }
            };

            for (int k = 0; k < 3; ++k)
            {
                if (! o[k].on) { v.prevOsc[k] = 0.f; v.lastOscTap[k] = 0.f; continue; }
                float l = 0.f, r = 0.f, center = 0.f;
                float* ph = k == 0 ? v.phA : (k == 1 ? v.phB : v.phC);
                const int uni = o[k].uni; const float gain = o[k].level / std::sqrt ((float) uni);
                const float mod1 = warpModOf (o[k].warp1Src);
                const float mod2 = warpModOf (o[k].warp2Src);
                const int centerIdx = uni / 2;
                for (int u = 0; u < uni; ++u)
                {
                    const float spread = uni == 1 ? 0.f : ((float) u / (float) (uni - 1)) * 2.f - 1.f;
                    const float cents = spread * o[k].det * 100.f;
                    const float hz = o[k].hz * std::pow (2.f, cents / 1200.f);
                    float phase = ph[u];
                    phase = applyPhaseWarp (phase, o[k].warp1Mode, o[k].warp1Amt, mod1);
                    phase = applyPhaseWarp (phase, o[k].warp2Mode, o[k].warp2Amt, mod2);
                    float s = bank.read (o[k].table, o[k].pos, o[k].mip, phase);
                    s = applyAmpWarp (s, o[k].warp1Mode, o[k].warp1Amt, mod1);
                    s = applyAmpWarp (s, o[k].warp2Mode, o[k].warp2Amt, mod2);
                    const float edgeGain = (spread == 0.f) ? 1.f : o[k].blend;
                    const float panPos = std::clamp (spread * o[k].width + o[k].pan, -1.f, 1.f);
                    const float pa = (panPos + 1.f) * 0.25f * kPi; // equal power
                    l += s * edgeGain * gain * std::cos (pa);
                    r += s * edgeGain * gain * std::sin (pa);
                    if (u == centerIdx) center = s;
                    ph[u] += hz / sr; if (ph[u] >= 1.f) ph[u] -= 1.f;
                }
                if (o[k].warp1Mode == Cat::warpModes::filter && o[k].warp1Amt > 1e-4f)
                {
                    l = lerp (l, v.warpFlt[k][0][0].process (l, 0), o[k].warp1Amt);
                    r = lerp (r, v.warpFlt[k][0][1].process (r, 0), o[k].warp1Amt);
                }
                if (o[k].warp2Mode == Cat::warpModes::filter && o[k].warp2Amt > 1e-4f)
                {
                    l = lerp (l, v.warpFlt[k][1][0].process (l, 0), o[k].warp2Amt);
                    r = lerp (r, v.warpFlt[k][1][1].process (r, 0), o[k].warp2Amt);
                }
                v.prevOsc[k] = center;
                v.lastOscTap[k] = clampf (center, -1.f, 1.f);
                switch (o[k].route)
                {
                    case E::oscA_route::filter1: toF1L += l; toF1R += r; break;
                    case E::oscA_route::filter2: toF2L += l; toF2R += r; break;
                    case E::oscA_route::both: toF1L += l; toF1R += r; toF2L += l; toF2R += r; break;
                    default: oscDirectL += l; oscDirectR += r; break;
                }
            }

            float f1L = toF1L, f1R = toF1R, f2L = toF2L, f2R = toF2R;
            if (fc[0].on)
            {
                float inL = f1L, inR = f1R;
                if (fc[0].drive > 0.f)
                {
                    const float dg = 1.f + fc[0].drive * 4.f;
                    if (fc[0].driveClean) { inL *= dg; inR *= dg; }
                    else { inL = std::tanh (inL * dg); inR = std::tanh (inR * dg); }
                }
                float yL = v.f1[0].process (inL), yR = v.f1[1].process (inR);
                f1L = lerp (f1L, yL, fc[0].mix) * fc[0].level * fc[0].panGL;
                f1R = lerp (f1R, yR, fc[0].mix) * fc[0].level * fc[0].panGR;
            }
            f1L *= fc[0].mixLevel; f1R *= fc[0].mixLevel;
            v.lastFilterTap[0] = clampf (0.5f * (f1L + f1R), -1.f, 1.f);

            if (! parallel && fc[1].on) { f2L += f1L; f2R += f1R; f1L = f1R = 0.f; }
            if (fc[1].on)
            {
                float inL = f2L, inR = f2R;
                if (fc[1].drive > 0.f)
                {
                    const float dg = 1.f + fc[1].drive * 4.f;
                    if (fc[1].driveClean) { inL *= dg; inR *= dg; }
                    else { inL = std::tanh (inL * dg); inR = std::tanh (inR * dg); }
                }
                float yL = v.f2[0].process (inL), yR = v.f2[1].process (inR);
                f2L = lerp (f2L, yL, fc[1].mix) * fc[1].level * fc[1].panGL;
                f2R = lerp (f2R, yR, fc[1].mix) * fc[1].level * fc[1].panGR;
            }
            f2L *= fc[1].mixLevel; f2R *= fc[1].mixLevel;
            v.lastFilterTap[1] = clampf (0.5f * (f2L + f2R), -1.f, 1.f);

            const float g = env * ampVel * 0.35f;
            const size_t idxOut = (size_t) (off + i);
            busL[0][idxOut] += (oscDirectL + subDirectL) * g;
            busR[0][idxOut] += (oscDirectR + subDirectR) * g;

            auto routeFilterOut = [&] (int rt, float fl, float fr) noexcept {
                if (rt == 3) { directBusL[idxOut] += fl * g; directBusR[idxOut] += fr * g; }
                else { const int b = std::clamp (rt, 0, kMaxBuses - 1); busL[b][idxOut] += fl * g; busR[b][idxOut] += fr * g; }
            };
            routeFilterOut (fc[0].route, f1L, f1R);
            routeFilterOut (fc[1].route, f2L, f2R);
        }
        v.age += n;
    }

    // FX rack on three buses with splitters, processed in kSub sub-blocks so smoothing does not depend on the host block size
    static inline bool isSplitterType (int t) noexcept
    {
        return t == (int) FX::Type::splitter_lh || t == (int) FX::Type::splitter_lmh || t == (int) FX::Type::splitter_ms;
    }

    void processSingleFx (FxState& st, const float* p, float* bufL, float* bufR, int m)
    {
        st.processed = true;
        switch ((FX::Type) st.type)
        {
            case FX::Type::distortion: fxDistortion (st, p, bufL, bufR, m); break;
            case FX::Type::filter: fxFilter (st, p, bufL, bufR, m); break;
            case FX::Type::hyper: fxHyper (st, p, bufL, bufR, m); break;
            case FX::Type::delay: fxDelay (st, p, bufL, bufR, m); break;
            case FX::Type::reverb: fxReverb (st, p, bufL, bufR, m); break;
            case FX::Type::compressor: fxCompressor (st, p, bufL, bufR, m); break;
            case FX::Type::eq: fxEq (st, p, bufL, bufR, m); break;
            case FX::Type::utility: fxUtility (st, p, bufL, bufR, m); break;
            case FX::Type::chorus: fxChorus (st, p, bufL, bufR, m); break;
            case FX::Type::phaser: fxPhaser (st, p, bufL, bufR, m); break;
            case FX::Type::flanger: fxFlanger (st, p, bufL, bufR, m); break;
            case FX::Type::bode: fxBode (st, p, bufL, bufR, m); break;
            case FX::Type::convolve: fxConvolve (st, p, bufL, bufR, m); break;
            default: break;
        }
    }

    void processBusRack (const RackSpec& rack, int busIdx, float* fullL, float* fullR, int n)
    {
        int busSlots[kMaxSlots];
        int busSlotCount = 0;
        for (int s = 0; s < rack.slotCount && s < kMaxSlots; ++s)
            if (std::clamp (rack.slots[s].bus, 0, kMaxBuses - 1) == busIdx && fxState[(size_t) s].type >= 0)
                busSlots[busSlotCount++] = s;
        if (busSlotCount == 0) return;

        for (int off = 0; off < n; off += kSub)
        {
            const int m = std::min (kSub, n - off);
            float* bufL = fullL + off;
            float* bufR = fullR + off;

            for (int bi = 0; bi < busSlotCount; ++bi)
            {
                const int s = busSlots[bi];
                auto& st = fxState[(size_t) s]; const int t = st.type; if (t < 0) continue;
                smoothFxSlot (s, st, m, rack);
                const float* p = st.cur;
                const int bypassIdx = FX::kTypes[t].numParams - 1; // bypass is always last in every template
                const bool bypassed = p[bypassIdx] > 0.5f;

                if (isSplitterType (t))
                {
                    // Collect immediately following band-targeted slots on this bus (band > 0)
                    int endBi = bi + 1;
                    while (endBi < busSlotCount && rack.slots[busSlots[endBi]].band > 0 && ! isSplitterType (fxState[(size_t) busSlots[endBi]].type))
                    {
                        const int cs = busSlots[endBi];
                        smoothFxSlot (cs, fxState[(size_t) cs], m, rack);
                        ++endBi;
                    }
                    if (! bypassed)
                    {
                        if (t == (int) FX::Type::splitter_lh)
                        {
                            const float xoHz = p[FX::splitter_lh::crossover];
                            for (int c = 0; c < 2; ++c) st.lr1[c].set (xoHz, sr);
                            for (int q = 0; q < m; ++q)
                            {
                                st.lr1[0].split (bufL[q], bandL[0][(size_t) q], bandL[1][(size_t) q]);
                                st.lr1[1].split (bufR[q], bandR[0][(size_t) q], bandR[1][(size_t) q]);
                            }
                            for (int ci = bi + 1; ci < endBi; ++ci)
                            {
                                const int cs = busSlots[ci];
                                auto& cst = fxState[(size_t) cs];
                                const int cByp = FX::kTypes[cst.type].numParams - 1;
                                if (cst.cur[cByp] > 0.5f) continue;
                                const int bIdx = std::clamp (rack.slots[cs].band - 1, 0, 1);
                                processSingleFx (cst, cst.cur, bandL[bIdx].data(), bandR[bIdx].data(), m);
                            }
                            for (int q = 0; q < m; ++q)
                            {
                                bufL[q] = bandL[0][(size_t) q] + bandL[1][(size_t) q];
                                bufR[q] = bandR[0][(size_t) q] + bandR[1][(size_t) q];
                            }
                        }
                        else if (t == (int) FX::Type::splitter_lmh)
                        {
                            const float loHz = std::min (p[FX::splitter_lmh::low], p[FX::splitter_lmh::high]);
                            const float hiHz = std::max (p[FX::splitter_lmh::low], p[FX::splitter_lmh::high]);
                            for (int c = 0; c < 2; ++c) { st.lr1[c].set (loHz, sr); st.lr2[c].set (hiHz, sr); }
                            for (int q = 0; q < m; ++q)
                            {
                                float hi1L, hi1R;
                                st.lr1[0].split (bufL[q], bandL[0][(size_t) q], hi1L);
                                st.lr2[0].split (hi1L, bandL[1][(size_t) q], bandL[2][(size_t) q]);
                                st.lr1[1].split (bufR[q], bandR[0][(size_t) q], hi1R);
                                st.lr2[1].split (hi1R, bandR[1][(size_t) q], bandR[2][(size_t) q]);
                            }
                            for (int ci = bi + 1; ci < endBi; ++ci)
                            {
                                const int cs = busSlots[ci];
                                auto& cst = fxState[(size_t) cs];
                                const int cByp = FX::kTypes[cst.type].numParams - 1;
                                if (cst.cur[cByp] > 0.5f) continue;
                                const int bIdx = std::clamp (rack.slots[cs].band - 1, 0, 2);
                                processSingleFx (cst, cst.cur, bandL[bIdx].data(), bandR[bIdx].data(), m);
                            }
                            for (int q = 0; q < m; ++q)
                            {
                                bufL[q] = bandL[0][(size_t) q] + bandL[1][(size_t) q] + bandL[2][(size_t) q];
                                bufR[q] = bandR[0][(size_t) q] + bandR[1][(size_t) q] + bandR[2][(size_t) q];
                            }
                        }
                        else // splitter_ms: band 1 = Mid, band 2 = Side
                        {
                            for (int q = 0; q < m; ++q)
                            {
                                const float mid = 0.5f * (bufL[q] + bufR[q]);
                                const float side = 0.5f * (bufL[q] - bufR[q]);
                                bandL[0][(size_t) q] = bandR[0][(size_t) q] = mid;
                                bandL[1][(size_t) q] = bandR[1][(size_t) q] = side;
                            }
                            for (int ci = bi + 1; ci < endBi; ++ci)
                            {
                                const int cs = busSlots[ci];
                                auto& cst = fxState[(size_t) cs];
                                const int cByp = FX::kTypes[cst.type].numParams - 1;
                                if (cst.cur[cByp] > 0.5f) continue;
                                const int bIdx = std::clamp (rack.slots[cs].band - 1, 0, 1);
                                processSingleFx (cst, cst.cur, bandL[bIdx].data(), bandR[bIdx].data(), m);
                            }
                            for (int q = 0; q < m; ++q)
                            {
                                bufL[q] = bandL[0][(size_t) q] + bandL[1][(size_t) q];
                                bufR[q] = bandR[0][(size_t) q] - bandR[1][(size_t) q];
                            }
                        }
                    }
                    bi = endBi - 1;
                    continue;
                }

                if (bypassed) continue;
                processSingleFx (st, p, bufL, bufR, m);
            }
        }
    }

    void processRack (const RackSpec& rack, int n)
    {
        for (int b = 0; b < kMaxBuses; ++b)
            processBusRack (rack, b, busL[b].data(), busR[b].data(), n);
    }

    template <class Adaa> static void primeAdaa (Adaa& a, double x) noexcept { a.xPrev = x; a.FPrev = Adaa::F1 (x); }
    inline float shaper (FxState& st, int c, int mode, float x, float g, float bias) noexcept
    {
        using namespace FX::distortion_mode;
        const float y = (x + bias * 0.3f) * g;
        switch (mode)
        {
            case tube: return st.adaaTanh[c].process (y);
            case soft_clip: return st.adaaSoft[c].process (y);
            case hard_clip: return st.adaaHard[c].process (y);
            case diode1: return y >= 0.f ? std::tanh (y * 1.4f) : std::tanh (y * 0.45f) * 0.7f;
            case diode2:
            {
                const float a = std::abs (y);
                const float d = std::tanh (a * 1.8f) - 0.15f * std::tanh (a * 5.f);
                return y >= 0.f ? d : -d * 0.78f;
            }
            case lin_fold: { float z = std::fmod (std::abs (y) + 1.f, 4.f); z = z > 2.f ? 4.f - z : z; return (z - 1.f) * (y < 0 ? -1.f : 1.f); }
            case sin_fold: return std::sin (y * 1.2f);
            case zero_square: return (y >= 0.f ? 1.f : -1.f) * std::tanh (std::abs (y) * 6.f);
            case downsample: return st.adaaTanh[c].process (y); // sample hold handled in fxDistortion
            case asym: return y >= 0.f ? std::tanh (y * 1.35f) : (y / (1.f + std::abs (y) * 0.65f));
            case rectify: return std::tanh (std::abs (y) * 1.6f) * (1.f - 0.3f * std::exp (-std::abs (y) * 4.f));
            case x_shaper: return std::tanh (y + 0.55f * std::sin (y * 2.5f));
            case x_shaper2: return std::tanh (y * 0.8f + 0.45f * std::sin (y * 4.2f) - 0.25f * std::sin (y * 2.1f));
            case sine_shaper: return std::sin (std::clamp (y, -kPi * 0.5f, kPi * 0.5f)) * 0.8f + 0.2f * std::sin (y * 2.5f);
            case overdrive: return std::tanh (y * 1.6f) * 0.9f + 0.1f * std::tanh (y * 6.f);
            default: return st.adaaTanh[c].process (y);
        }
    }
    void fxDistortion (FxState& st, const float* p, float* bufL, float* bufR, int n)
    {
        using namespace FX::distortion;
        const int mode = (int) p[FX::distortion::mode]; const float drive = clamp01 (p[FX::distortion::drive]);
        const float g = 1.f + drive * 18.f; const float comp = 1.f / std::sqrt (1.f + drive * 12.f); const float mixv = clamp01 (p[mix]);
        const int pre = (int) p[preFilter];
        if (pre != 0) for (int c = 0; c < 2; ++c) st.dist[c].set (p[freq], clamp01 ((p[q] - 0.1f) / 9.9f), sr);
        const int holdN = mode == FX::distortion_mode::downsample ? std::max (1, (int) (1.f + drive * 24.f)) : 1;
        const bool oversample = mode != FX::distortion_mode::downsample;
        // dcBias and the asymmetric shapers leave a constant offset; a one-pole high-pass at 7 Hz removes it.
        const float dcR = std::exp (-kTwoPi * 7.f / sr);
        for (int i = 0; i < n; ++i)
        {
            float l = bufL[i], r = bufR[i];
            float xl = l, xr = r;
            if (pre == 1) { xl = st.dist[0].process (xl, 2); xr = st.dist[1].process (xr, 2); }
            if (holdN > 1) { if (st.holdCount++ % holdN == 0) { st.holdL = xl; st.holdR = xr; } xl = st.holdL; xr = st.holdR; }
            if (! st.dcPrimed)
            {
                // A fresh slot starts its shaper state where a steady input would have left it, so a bias alone gives no step.
                st.prevDistL = xl; st.prevDistR = xr;
                const float in0[2] = { xl, xr };
                for (int c = 0; c < 2; ++c)
                {
                    const double y0 = (double) ((in0[c] + p[dcBias] * 0.3f) * g);
                    primeAdaa (st.adaaTanh[c], y0); primeAdaa (st.adaaSoft[c], y0); primeAdaa (st.adaaHard[c], y0);
                }
            }
            float yl, yr;
            if (oversample)
            {
                const float midL = 0.5f * (st.prevDistL + xl), midR = 0.5f * (st.prevDistR + xr);
                st.prevDistL = xl; st.prevDistR = xr;
                const float yMidL = shaper (st, 0, mode, midL, g, p[dcBias]);
                const float yCurL = shaper (st, 0, mode, xl, g, p[dcBias]);
                const float yMidR = shaper (st, 1, mode, midR, g, p[dcBias]);
                const float yCurR = shaper (st, 1, mode, xr, g, p[dcBias]);
                const bool isAdaa = mode == FX::distortion_mode::tube || mode == FX::distortion_mode::soft_clip || mode == FX::distortion_mode::hard_clip;
                const float wMid = isAdaa ? 0.15f : 0.5f;
                yl = (wMid * yMidL + (1.f - wMid) * yCurL) * comp;
                yr = (wMid * yMidR + (1.f - wMid) * yCurR) * comp;
            }
            else
            {
                yl = shaper (st, 0, mode, xl, g, p[dcBias]) * comp;
                yr = shaper (st, 1, mode, xr, g, p[dcBias]) * comp;
            }
            if (! st.dcPrimed) { st.dcX[0] = yl; st.dcX[1] = yr; st.dcPrimed = true; }
            { const float hl = yl - st.dcX[0] + dcR * st.dcY[0]; st.dcX[0] = yl; st.dcY[0] = hl; yl = hl; }
            { const float hr = yr - st.dcX[1] + dcR * st.dcY[1]; st.dcX[1] = yr; st.dcY[1] = hr; yr = hr; }
            if (pre == 2) { yl = st.dist[0].process (yl, 0); yr = st.dist[1].process (yr, 0); }
            bufL[i] = lerp (l, yl, mixv); bufR[i] = lerp (r, yr, mixv);
        }
    }
    void fxFilter (FxState& st, const float* p, float* bufL, float* bufR, int n)
    {
        using namespace FX::filter;
        const int ty = (int) p[type]; const float mixv = clamp01 (p[mix]);
        const float fatv = clamp01 (p[fat]);
        const float panAng = (clampf (p[pan], -1.f, 1.f) + 1.f) * 0.25f * kPi;
        const float panGL = std::cos (panAng) * 1.41421356f, panGR = std::sin (panAng) * 1.41421356f;
        for (int c = 0; c < 2; ++c) st.fxFlt[c].set (ty, p[cutoff], p[res], sr, fatv);
        for (int i = 0; i < n; ++i)
        {
            float l = bufL[i], r = bufR[i];
            float xl = p[drive] > 0.f ? std::tanh (l * (1.f + p[drive] * 4.f)) : l, xr = p[drive] > 0.f ? std::tanh (r * (1.f + p[drive] * 4.f)) : r;
            float yl = st.fxFlt[0].process (xl) * panGL, yr = st.fxFlt[1].process (xr) * panGR;
            bufL[i] = lerp (l, yl, mixv); bufR[i] = lerp (r, yr, mixv);
        }
    }
    void fxHyper (FxState& st, const float* p, float* bufL, float* bufR, int n)
    {
        // HEURISTIC: hyper = detuned chorus voices; dimension = widened side via a short delay.
        using namespace FX::hyper;
        if (p[retrig] > 0.5f && st.lastNoteTrigger != noteTriggerCounter)
        {
            st.chorusPhase = 0.f;
            st.lastNoteTrigger = noteTriggerCounter;
        }
        const float rate = p[FX::hyper::rate], depth = clamp01 (p[detune]) * 0.004f * sr, voicesN = std::clamp (p[unison], 1.f, 7.f);
        const float hmix = clamp01 (p[hyperMix]), dmix = clamp01 (p[dimMix]), dsize = 0.004f * sr + clamp01 (p[dimSize]) * 0.02f * sr;
        for (int i = 0; i < n; ++i)
        {
            const float l = bufL[i], r = bufR[i];
            st.chorus[0].push (l); st.chorus[1].push (r);
            st.chorusPhase += rate / sr; if (st.chorusPhase >= 1.f) st.chorusPhase -= 1.f;
            float cl = 0.f, cr = 0.f;
            // Keep writing history and advancing phase at zero mix. The taps have no state.
            for (int k = 0; hmix > 0.f && k < (int) voicesN; ++k)
            {
                const float ph = st.chorusPhase + (float) k / voicesN;
                const float d = 0.006f * sr + depth * (0.5f + 0.5f * std::sin (kTwoPi * ph));
                cl += st.chorus[0].read (d) * (k % 2 == 0 ? 1.f : 0.7f); cr += st.chorus[1].read (d * 1.03f) * (k % 2 == 0 ? 0.7f : 1.f);
            }
            cl /= std::sqrt (voicesN); cr /= std::sqrt (voicesN);
            float hl = lerp (l, cl, hmix), hr = lerp (r, cr, hmix);
            const float mid = 0.5f * (hl + hr); float side = 0.5f * (hl - hr);
            side += dmix * 0.6f * (st.chorus[0].read (dsize) - st.chorus[1].read (dsize * 1.17f)) * 0.5f;
            bufL[i] = mid + side * (1.f + dmix * 0.6f); bufR[i] = mid - side * (1.f + dmix * 0.6f);
        }
    }
    void fxDelay (FxState& st, const float* p, float* bufL, float* bufR, int n)
    {
        using namespace FX::delay;
        const bool syncOn = p[sync] > 0.5f; const double bpm = tempo;
        static const float beats[8] = { 2.f, 1.f, 0.5f, 0.25f, 1.5f, 0.75f, 1.f / 1.5f, 0.5f / 1.5f };
        const float tL = syncOn ? beats[std::clamp ((int) p[divL], 0, 7)] * 60.f / (float) bpm * sr : p[timeMs] * 0.001f * sr;
        const float tR = syncOn ? beats[std::clamp ((int) p[divR], 0, 7)] * 60.f / (float) bpm * sr : p[timeMs] * 0.001f * sr;
        const float fb = clamp01 (p[feedback]) * 0.95f; const float mixv = clamp01 (p[mix]);
        const int md = (int) p[FX::delay::mode];
        for (int c = 0; c < 2; ++c) st.fbLp[c].setLP (p[freq], sr);
        for (int i = 0; i < n; ++i)
        {
            const float l = bufL[i], r = bufR[i];
            const float dl = st.dl[0].read (tL), dr = st.dl[1].read (tR);
            if (md == FX::delay_mode::pingpong)
            {
                st.dl[0].push (l * 0.5f + r * 0.5f + st.fbLp[0].lp (dr) * fb);
                st.dl[1].push (st.fbLp[1].lp (dl) * fb);
                bufL[i] = l + dl * mixv; bufR[i] = r + dr * mixv;
            }
            else if (md == FX::delay_mode::tap_tap)
            {
                const float dl2 = st.dl[0].read (std::max (2.f, tL * 0.5f));
                const float dr2 = st.dl[1].read (std::max (2.f, tR * 0.5f));
                st.dl[0].push (l + st.fbLp[0].lp (0.6f * dl + 0.4f * dr2) * fb);
                st.dl[1].push (r + st.fbLp[1].lp (0.6f * dr + 0.4f * dl2) * fb);
                bufL[i] = l + (0.65f * dl + 0.45f * dl2) * mixv;
                bufR[i] = r + (0.65f * dr + 0.45f * dr2) * mixv;
            }
            else
            {
                st.dl[0].push (l + st.fbLp[0].lp (dl) * fb);
                st.dl[1].push (r + st.fbLp[1].lp (dr) * fb);
                bufL[i] = l + dl * mixv; bufR[i] = r + dr * mixv;
            }
        }
    }
    void fxReverb (FxState& st, const float* p, float* bufL, float* bufR, int n)
    {
        // HEURISTIC stereo reverb: four combs per side with prime lengths that differ L and R, four allpasses, and a modulated tail.
        using namespace FX::reverb;
        static const float combLen[2][4] = {
            { 1117.f, 1361.f, 1619.f, 1933.f },
            { 1231.f, 1487.f, 1759.f, 2089.f }
        };
        static const float apLen[2][4] = {
            { 211.f, 353.f, 523.f, 709.f },
            { 263.f, 409.f, 601.f, 797.f }
        };
        const int md = (int) p[FX::reverb::mode];
        const float modeScale = md == FX::reverb_mode::plate ? 0.72f : md == FX::reverb_mode::hall ? 1.28f : md == FX::reverb_mode::vintage ? 0.92f : md == FX::reverb_mode::nitrous ? 1.55f : 2.1f;
        const float modDepth = md == FX::reverb_mode::vintage ? 10.f : md == FX::reverb_mode::hall ? 6.f : 3.5f;
        const float sizev = 0.6f + clamp01 (p[size]) * 1.2f; const float scale = sr / 44100.f * sizev * modeScale;
        const float fb = 0.75f + 0.23f * clamp01 (p[size]); const float dampHz = 1400.f + (1.f - clamp01 (p[damp])) * 14000.f * (md == FX::reverb_mode::vintage ? 0.45f : 1.f);
        const float mixv = clamp01 (p[mix]); const float widthv = clamp01 (p[width]); const float pd = p[preDelay] * 0.001f * sr;
        st.revModPhase += 0.45f * (float) n / sr; if (st.revModPhase >= 1.f) st.revModPhase -= 1.f;
        for (int c = 0; c < 2; ++c)
        {
            for (int k = 0; k < 4; ++k)
            {
                const float mod = modDepth * std::sin (kTwoPi * (st.revModPhase + 0.17f * (float) k + 0.37f * (float) c));
                st.comb[c][k].len = std::clamp (combLen[c][k] * scale + mod, 32.f, 8000.f);
                st.comb[c][k].fb = fb; st.comb[c][k].damp.setLP (dampHz, sr);
            }
            for (int k = 0; k < 4; ++k) st.ap[c][k].len = std::clamp (apLen[c][k] * (sr / 44100.f), 16.f, 3900.f);
            st.lc[c].setLP (p[lowCut], sr); st.hc[c].setLP (p[highCut], sr);
        }
        for (int i = 0; i < n; ++i)
        {
            const float l = bufL[i], r = bufR[i];
            float in[2] = { l, r }; float wet[2];
            for (int c = 0; c < 2; ++c)
            {
                st.pre[c].push (in[c]); float x = pd > 1.f ? st.pre[c].read (pd) : in[c];
                x = st.hc[c].lp (x); x = x - st.lc[c].lp (x);
                float y = 0.f; for (int k = 0; k < 4; ++k) y += st.comb[c][k].process (x * 0.25f) * (k % 2 == 0 ? 1.f : -1.f);
                for (int k = 0; k < 4; ++k) y = st.ap[c][k].process (y);
                wet[c] = y;
            }
            const float wm = 0.5f * (wet[0] + wet[1]), ws = 0.5f * (wet[0] - wet[1]) * widthv;
            bufL[i] = l + (wm + ws) * mixv * 1.55f; bufR[i] = r + (wm - ws) * mixv * 1.55f;
        }
    }
    void fxCompressor (FxState& st, const float* p, float* bufL, float* bufR, int n)
    {
        using namespace FX::compressor;
        const float thr = p[threshold], ratiov = std::max (1.f, p[ratio]), atkMs = std::max (0.1f, p[attack]), relMs = std::max (1.f, p[release]);
        const float makeup = std::pow (10.f, p[gain] / 20.f); const float mixv = clamp01 (p[mix]); const bool mb = p[multiband] > 0.5f;
        const float slope = 1.f - 1.f / ratiov;
        // HEURISTIC auto makeup: the compressed signal is loudness-matched to its input over about
        // 300 ms (limits -12 to +18 dB), so "add a compressor" changes the character, not the volume,
        // and a sentence is judged on tone rather than on being quieter. The gain parameter adds on top.
        const float powCoef = 1.f - std::exp (-1.f / (0.3f * sr)), autoCoef = 1.f - std::exp (-1.f / (0.05f * sr));
        auto match = [&] (float l, float r, float yl, float yr) {
            st.inPow += (0.5f * (l * l + r * r) - st.inPow) * powCoef; st.outPow += (0.5f * (yl * yl + yr * yr) - st.outPow) * powCoef;
            const float want = std::clamp (std::sqrt ((st.inPow + 1e-10f) / (st.outPow + 1e-10f)), 0.25f, 8.f);
            st.autoG += (want - st.autoG) * autoCoef; return st.autoG * makeup;
        };
        if (! mb)
        {
            const float atk = std::exp (-1.f / (atkMs * 0.001f * sr)), rel = std::exp (-1.f / (relMs * 0.001f * sr));
            for (int i = 0; i < n; ++i)
            {
                const float l = bufL[i], r = bufR[i];
                const float m = std::max (std::abs (l), std::abs (r)); const float env = m > st.env.z ? m + atk * (st.env.z - m) : m + rel * (st.env.z - m); st.env.z = env;
                const float over = 20.f * std::log10 (std::max (env, 1e-6f)) - thr;
                const float gr = over > 0.f ? -over * slope : 0.f;
                const float g = std::pow (10.f, gr / 20.f);
                st.gainReduction = gr;
                const float k = match (l, r, l * g, r * g);
                bufL[i] = lerp (l, l * g * k, mixv); bufR[i] = lerp (r, r * g * k, mixv);
            }
            return;
        }
        // HEURISTIC, upward and downward multiband compression (our own design, tuned by measurement
        // only): three bands split at 120 Hz and 2.5 kHz with complementary filters, so the bands sum
        // back to the input exactly when nothing is compressed. Each band is pushed down above the
        // threshold and lifted below threshold - 18 dB (by at most 18 dB, and nothing under -70 dB is
        // lifted, so silence stays silent). Lows react twice as slowly as the mids, highs twice as fast.
        for (int c = 0; c < 2; ++c) { st.xo1[c].set (120.f, 0.31f, sr); st.xo2[c].set (2500.f, 0.31f, sr); }
        float aC[3], rC[3]; const float tScale[3] = { 2.f, 1.f, 0.5f };
        for (int b = 0; b < 3; ++b) { aC[b] = std::exp (-1.f / (atkMs * tScale[b] * 0.001f * sr)); rC[b] = std::exp (-1.f / (relMs * tScale[b] * 0.001f * sr)); }
        const float upThr = thr - 18.f; float grMin = 0.f;
        for (int i = 0; i < n; ++i)
        {
            const float l = bufL[i], r = bufR[i];
            const float lowL = st.xo1[0].process (l, 0), lowR = st.xo1[1].process (r, 0);
            const float restL = l - lowL, restR = r - lowR;
            const float midL = st.xo2[0].process (restL, 0), midR = st.xo2[1].process (restR, 0);
            const float bL[3] = { lowL, midL, restL - midL }, bR[3] = { lowR, midR, restR - midR };
            float yl = 0.f, yr = 0.f;
            for (int b = 0; b < 3; ++b)
            {
                const float m = std::max (std::abs (bL[b]), std::abs (bR[b]));
                float& e = st.bandEnv[b]; e = m > e ? m + aC[b] * (e - m) : m + rC[b] * (e - m);
                const float db = 20.f * std::log10 (std::max (e, 1e-7f));
                float g = 0.f;
                if (db > thr) g = -(db - thr) * slope;
                else if (db < upThr && db > -70.f) g = std::min (18.f, (upThr - db) * slope);
                const float lin = std::pow (10.f, g / 20.f);
                yl += bL[b] * lin; yr += bR[b] * lin; grMin = std::min (grMin, g);
            }
            const float k = match (l, r, yl, yr);
            bufL[i] = lerp (l, yl * k, mixv); bufR[i] = lerp (r, yr * k, mixv);
        }
        st.gainReduction = grMin;
    }
    void fxEq (FxState& st, const float* p, float* bufL, float* bufR, int n)
    {
        using namespace FX::eq;
        for (int c = 0; c < 2; ++c) { st.eq1[c].setPeak (p[f1], p[q1], p[g1], sr); st.eq2[c].setPeak (p[f2], p[q2], p[g2], sr); }
        for (int i = 0; i < n; ++i) { bufL[i] = st.eq2[0].process (st.eq1[0].process (bufL[i])); bufR[i] = st.eq2[1].process (st.eq1[1].process (bufR[i])); }
    }
    void fxUtility (FxState& st, const float* p, float* bufL, float* bufR, int n)
    {
        using namespace FX::utility;
        const float pl = p[polarityL] > 0.5f ? -1.f : 1.f, pr = p[polarityR] > 0.5f ? -1.f : 1.f; const float mixv = clamp01 (p[mix]);
        const bool doLp = p[lpf] < sr * 0.45f, doHp = p[hpf] > 25.f; const float monoHz = p[monoBassFreq]; const float widthv = std::clamp (p[width], 0.f, 2.f); const float panv = std::clamp (p[pan], -1.f, 1.f);
        for (int c = 0; c < 2; ++c) { st.lp[c].setLP (p[lpf], sr); st.hp[c].setLP (p[hpf], sr); st.split[c].setLP (std::max (monoHz, 1.f), sr); }
        for (int i = 0; i < n; ++i)
        {
            const float l0 = bufL[i], r0 = bufR[i];
            float l = l0 * pl, r = r0 * pr;
            if (doHp) { l = st.hp[0].hp (l); r = st.hp[1].hp (r); }
            if (doLp) { l = st.lp[0].lp (l); r = st.lp[1].lp (r); }
            if (monoHz > 0.f) { const float lowL = st.split[0].lp (l), lowR = st.split[1].lp (r); const float mono = 0.5f * (lowL + lowR); l = l - lowL + mono; r = r - lowR + mono; }
            const float mid = 0.5f * (l + r), side = 0.5f * (l - r) * widthv; l = mid + side; r = mid - side;
            l *= std::min (1.f, 1.f - panv); r *= std::min (1.f, 1.f + panv);
            bufL[i] = lerp (l0, l, mixv); bufR[i] = lerp (r0, r, mixv);
        }
    }
    void fxChorus (FxState& st, const float* p, float* bufL, float* bufR, int n)
    {
        using namespace FX::chorus;
        const float rateHz = std::clamp (p[rate], 0.01f, 20.f);
        const float d1Samp = std::clamp (p[delay1], 0.1f, 50.f) * 0.001f * sr;
        const float d2Samp = std::clamp (p[delay2], 0.1f, 50.f) * 0.001f * sr;
        const float depthSamp = clamp01 (p[depth]) * 0.0045f * sr;
        const float fb = clamp01 (p[feedback]) * 0.75f;
        const float mixv = clamp01 (p[mix]);
        for (int c = 0; c < 2; ++c) st.lp[c].setLP (std::clamp (p[lp], 200.f, 20000.f), sr);
        for (int i = 0; i < n; ++i)
        {
            const float l = bufL[i], r = bufR[i];
            st.chorusPhase += rateHz / sr; if (st.chorusPhase >= 1.f) st.chorusPhase -= 1.f;
            const float sn = std::sin (kTwoPi * st.chorusPhase);
            const float cs = std::cos (kTwoPi * st.chorusPhase);
            const float t1L = std::max (2.f, d1Samp + depthSamp * sn);
            const float t1R = std::max (2.f, d1Samp + depthSamp * cs);
            const float t2L = std::max (2.f, d2Samp - depthSamp * cs);
            const float t2R = std::max (2.f, d2Samp - depthSamp * sn);
            const float y1L = st.chorus[0].read (t1L), y1R = st.chorus[1].read (t1R);
            const float y2L = st.ch2[0].read (t2L),    y2R = st.ch2[1].read (t2R);
            const float wetL = st.lp[0].lp (0.5f * (y1L + y2L));
            const float wetR = st.lp[1].lp (0.5f * (y1R + y2R));
            st.chorus[0].push (std::tanh (l + wetL * fb));
            st.chorus[1].push (std::tanh (r + wetR * fb));
            st.ch2[0].push (std::tanh (l + wetR * fb * 0.7f));
            st.ch2[1].push (std::tanh (r + wetL * fb * 0.7f));
            bufL[i] = lerp (l, wetL, mixv);
            bufR[i] = lerp (r, wetR, mixv);
        }
    }
    void fxPhaser (FxState& st, const float* p, float* bufL, float* bufR, int n)
    {
        using namespace FX::phaser;
        const float rateHz = std::clamp (p[rate], 0.01f, 20.f);
        const float depthv = clamp01 (p[depth]);
        const float centerHz = std::clamp (p[freq], 20.f, 20000.f);
        const float fb = clamp01 (p[feedback]) * 0.85f;
        const int numStages = std::clamp ((int) std::round (p[stages]), 2, 16);
        const float mixv = clamp01 (p[mix]);
        for (int i = 0; i < n; ++i)
        {
            st.phaserPhase += rateHz / sr; if (st.phaserPhase >= 1.f) st.phaserPhase -= 1.f;
            const float lfoL = std::sin (kTwoPi * st.phaserPhase);
            const float lfoR = std::cos (kTwoPi * st.phaserPhase);
            const float fcL = std::clamp (centerHz * std::pow (4.f, depthv * lfoL), 25.f, sr * 0.42f);
            const float fcR = std::clamp (centerHz * std::pow (4.f, depthv * lfoR), 25.f, sr * 0.42f);
            const float tL = std::tan (kPi * fcL / sr), aL = std::clamp ((tL - 1.f) / (tL + 1.f), -0.98f, 0.98f);
            const float tR = std::tan (kPi * fcR / sr), aR = std::clamp ((tR - 1.f) / (tR + 1.f), -0.98f, 0.98f);
            const float in[2] = { bufL[i], bufR[i] };
            const float coef[2] = { aL, aR };
            float out[2];
            for (int c = 0; c < 2; ++c)
            {
                float y = in[c] + st.phFb[c] * fb;
                const float a = coef[c];
                for (int k = 0; k < numStages; ++k)
                {
                    const float ap = -a * y + st.phZ[c][k];
                    st.phZ[c][k] = y + a * ap;
                    y = ap;
                }
                st.phFb[c] = std::tanh (y);
                out[c] = 0.5f * (in[c] + y);
            }
            bufL[i] = lerp (in[0], out[0], mixv);
            bufR[i] = lerp (in[1], out[1], mixv);
        }
    }
    void fxFlanger (FxState& st, const float* p, float* bufL, float* bufR, int n)
    {
        using namespace FX::flanger;
        const float rateHz = std::clamp (p[rate], 0.01f, 20.f);
        const float depthv = clamp01 (p[depth]);
        const float fb = clampf (p[feedback], -0.92f, 0.92f);
        const float phaseOff = p[phase] / 360.f;
        const float mixv = clamp01 (p[mix]);
        for (int i = 0; i < n; ++i)
        {
            const float l = bufL[i], r = bufR[i];
            st.flangerPhase += rateHz / sr; if (st.flangerPhase >= 1.f) st.flangerPhase -= 1.f;
            const float mL = 0.5f + 0.5f * std::sin (kTwoPi * st.flangerPhase);
            const float mR = 0.5f + 0.5f * std::sin (kTwoPi * (st.flangerPhase + phaseOff));
            const float dL = (0.0003f + depthv * 0.0075f * mL) * sr;
            const float dR = (0.0003f + depthv * 0.0075f * mR) * sr;
            const float yL = st.flg[0].read (dL), yR = st.flg[1].read (dR);
            st.flg[0].push (std::tanh (l + yL * fb));
            st.flg[1].push (std::tanh (r + yR * fb));
            bufL[i] = lerp (l, 0.5f * (l + yL), mixv);
            bufR[i] = lerp (r, 0.5f * (r + yR), mixv);
        }
    }
    void fxBode (FxState& st, const float* p, float* bufL, float* bufR, int n)
    {
        // Single-sideband frequency shifter on the HilbertPair in AnalogDsp.h
        using namespace FX::bode;
        static constexpr float kRangeHz[4] = { 10.f, 100.f, 1000.f, 10000.f };
        static constexpr float kDelBeats[4] = { 0.f, 0.25f, 0.5f, 1.f };
        const int rngIdx = std::clamp ((int) std::round (p[range]), 0, 3);
        const float shiftHz = clampf (p[shift], -1.f, 1.f) * kRangeHz[rngIdx];
        const int dir = std::clamp ((int) std::round (p[direction]), 0, 2);
        const float widthOff = clamp01 (p[width]) * 0.25f;
        const int delIdx = std::clamp ((int) std::round (p[delayDiv]), 0, 3);
        const float delSamp = delIdx > 0 ? kDelBeats[delIdx] * 60.f / (float) std::max (20.0, tempo) * sr : 0.f;
        const float fbAmt = clamp01 (p[feed]) * 0.82f;
        const float bal = clampf (p[balance], -1.f, 1.f);
        const float balGL = std::min (1.f, 1.f - bal), balGR = std::min (1.f, 1.f + bal);
        const float blurv = clamp01 (p[blur]);
        const float blurA = blurv * 0.78f;
        const float mixv = clamp01 (p[mix]);
        for (int i = 0; i < n; ++i)
        {
            st.bodePhase += shiftHz / sr;
            st.bodePhase -= std::floor (st.bodePhase);
            const float in[2] = { bufL[i], bufR[i] };
            float wet[2];
            for (int c = 0; c < 2; ++c)
            {
                const float fbSig = delIdx > 0 ? st.bodeDelay[c].read (delSamp) : st.bodeFb[c];
                float x = in[c] + fbSig * fbAmt;
                if (blurv > 1e-4f)
                {
                    const float ap = -blurA * x + st.bodeBlurZ[c];
                    st.bodeBlurZ[c] = x + blurA * ap;
                    x = lerp (x, ap, blurv);
                }
                float re = 0.f, im = 0.f;
                st.hilb[c].process (x, re, im);
                const float ph = st.bodePhase + (c == 1 ? widthOff : 0.f);
                const float cs = std::cos (kTwoPi * ph), sn = std::sin (kTwoPi * ph);
                const float up = re * cs - im * sn;
                const float dn = re * cs + im * sn;
                const float y = (dir == FX::bode_direction::up) ? up
                              : (dir == FX::bode_direction::down) ? dn
                              : 0.5f * (up + dn);
                const float fbStore = std::tanh (y);
                st.bodeFb[c] = fbStore;
                st.bodeDelay[c].push (fbStore);
                wet[c] = y;
            }
            bufL[i] = lerp (in[0], wet[0] * balGL, mixv);
            bufR[i] = lerp (in[1], wet[1] * balGR, mixv);
        }
    }
    void fxConvolve (FxState& st, const float* p, float* bufL, float* bufR, int n)
    {
        using namespace FX::convolve;
        for (int i = 0; i < n; ++i)
            st.conv.processSample ((int) p[ir], bufL[i], bufR[i], p[size], p[tone], p[preDelay], p[attack], p[damp], p[decay], p[irGain], p[mix], sr, bufL[i], bufR[i]);
    }

    // Features
    void measure (const float* L, const float* R, int n, int activeCount)
    {
        Features f;
        bool ready = false;
        for (int i = 0; i < n; ++i)
            if (meter.sample (L[i], R[i], f)) ready = true;
        if (! ready) return;
        f.voices = activeCount;
        f.warmth = eff[idx (P::analog_warmth)];
        const auto& rack = activeEdits->rack;
        // Max over sounding voices for polyphonic destinations. At rest use
        // the globally modulated setting so a silent instrument stays editable.
        auto effective = [&] (int id) {
            if (! activeCount || ! kParams[id].modPerVoice) return eff[id];
            float value = 0.f;
            for (const auto& voice : voices)
                if (voice.active) value = std::max (value, vp (id, voice, rack));
            return value;
        };
        f.drift = effective (idx (P::analog_drift));
        f.lfoRate = effective (idx (P::lfo1_rate));
        f.cutoffNorm = 1.f;
        if (base[idx (P::filter1_on)] > 0.5f)
        {
            f.cutoffNorm = normOf (kParams[idx (P::filter1_cutoff)], effective (idx (P::filter1_cutoff)));
            const float wet = effective (idx (P::filter1_mix));
            f.cutoffNorm = lerp (1.f, f.cutoffNorm, wet);
            f.resonance = wet * effective (idx (P::filter1_res));
            f.drive = wet * effective (idx (P::filter1_drive));
        }
        if (base[idx (P::filter2_on)] > 0.5f)
            f.resonance = std::max (f.resonance, effective (idx (P::filter2_mix)) * effective (idx (P::filter2_res)));
        for (int k = 0; k < 3; ++k)
        {
            const int b = oscBase (k);
            if (base[b] < 0.5f || effective (b + off::oscLevel) == 0.f) continue;
            if (base[b + off::oscUni] > 1.f)
            {
                f.widthNorm = std::max (f.widthNorm, effective (b + off::oscWidth) * std::min (1.f, (base[b + off::oscUni] - 1.f) / 3.f));
                f.detune = std::max (f.detune, effective (b + off::oscDet));
            }
            auto warp = [&] (int mode, int amount) {
                const int type = (int) base[b + mode];
                if (type == Cat::warpModes::off) return;
                auto& trait = type == Cat::warpModes::distortion ? f.drive : f.warp;
                trait = std::max (trait, effective (b + amount));
            };
            warp (off::oscWarpMode, off::oscWarpAmt);
            warp (off::oscWarp2Mode, off::oscWarp2Amt);
        }
        float reverb = 0.f, delay = 0.f, bode = 0.f;
        for (int s = 0; s < rack.slotCount; ++s)
        {
            const auto& st = fxState[s];
            const auto* p = st.cur;
            if (! st.processed) continue; // includes bypassed splitters and children
            const int bus = rack.slots[s].bus;
            if (eff[idx (bus == 0 ? P::mix_main_level : bus == 1 ? P::mix_bus1_level : P::mix_bus2_level)] <= 0.f) continue;
            switch ((FX::Type) st.type)
            {
                case FX::Type::filter:
                {
                    const float mix = clamp01 (p[FX::filter::mix]);
                    const int cutoff = FX::filter::cutoff;
                    const float norm = normOf (FX::kTypes[st.type].params[cutoff], p[cutoff]);
                    f.rackCutoff = std::min (f.rackCutoff, lerp (1.f, clamp01 (2.f * norm), mix));
                    f.resonance = std::max (f.resonance, mix * p[FX::filter::res]);
                    for (int j = 0; j < rack.rowCount; ++j)
                    {
                        const auto& row = rack.rows[j];
                        if (! row.bypass && row.source == Cat::modSources::lfo1 && row.target == slotParamIndex (s, cutoff))
                            f.wobble += mix * std::abs (row.amount) * (row.aux ? std::abs (sourceValue (row.aux - 1, nullptr)) : 1.f);
                    }
                    break;
                }
                case FX::Type::distortion: f.drive = std::max (f.drive, p[FX::distortion::drive] * p[FX::distortion::mix]); break;
                case FX::Type::hyper: f.spread = std::max (f.spread, p[FX::hyper::dimMix]); break;
                case FX::Type::reverb: reverb = std::max (reverb, p[FX::reverb::mix]); break;
                case FX::Type::delay: delay = std::max (delay, p[FX::delay::mix]); break;
                case FX::Type::bode: bode = std::max (bode, p[FX::bode::mix]); break;
                default: break;
            }
        }
        f.space = clamp01 (reverb * 0.85f + delay * 0.65f + bode);
        f.edge = clamp01 (eff[idx (P::oscA_wtPos)] * 0.7f + eff[idx (P::oscA_warp1_amount)] * 0.5f);
        f.tempo = (float) tempo;
        f.lfo1Out = lfoValue[0];
        for (int l = 0; l < kNumLfos; ++l) { f.lfoOut[l] = lfoValue[l]; f.lfoPh[l] = lfoPhase[l]; }
        for (int e = 0; e < kNumEnvs; ++e)
        {
            float mx = 0.f;
            for (const auto& v : voices) if (v.active && v.env[e].level > mx) mx = v.env[e].level;
            f.envOut[e] = mx;
        }
        frames.publish (f);
    }

public:
    double tempo = 120.0; // set by the host before process()
};

} // namespace evo
