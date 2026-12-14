// DSP building blocks used by EvoCore.h. Header only, no JUCE. Nothing here allocates on the
// audio thread; CompactConvolver::prepare allocates and is called from prepare().
//
// - First-order antiderivative anti-aliasing (ADAA) for tanh, soft clip and hard clip (Parker et al., DAFx-16)
// - Hilbert pair from Olli Niemitalo's polyphase IIR coefficients, for the frequency shifter
// - Linkwitz-Riley 4th-order crossover (two cascaded Butterworth 2nd-order sections) for the splitters
// - Per-voice filters: diode ladder, CMOS-style saturating state variable filter, comb, allpass diffusor
// - Noise: white, pink (Paul Kellet's filter), brown and crackle
// - Lorenz and Rossler attractors for the LFO chaos modes
// - CompactConvolver, a 16-tap stereo delay network that stands in for convolution
// - Scale quantizer for the keyboard, per-voice pitch drift, and the warmth saturator

#pragma once
#include <array>
#include <cmath>
#include <cstdint>
#include <algorithm>
#include <vector>

namespace evo {

inline constexpr float kDspPi = 3.14159265358979323846f;
inline constexpr float kDspTwoPi = 6.28318530717958647692f;

// First-order ADAA waveshapers (Parker et al., DAFx-16).
struct AdaaTanh
{
    double xPrev = 0.0;
    double FPrev = 0.0;
    void reset() noexcept { xPrev = 0.0; FPrev = 0.0; }
    static inline double F1 (double x) noexcept
    {
        const double ax = std::abs (x);
        if (ax < 0.05)
        {
            const double x2 = x * x;
            return x2 * (0.5 - x2 * (1.0 / 12.0 - x2 / 45.0));
        }
        return ax + std::log1p (std::exp (-2.0 * ax)) - 0.69314718055994530942;
    }
    inline float process (float xf) noexcept
    {
        const double x = (double) xf;
        const double F = F1 (x);
        const double dx = x - xPrev;
        double y;
        if (std::abs (dx) < 1e-4) y = std::tanh (0.5 * (x + xPrev));
        else y = (F - FPrev) / dx;
        xPrev = x;
        FPrev = F;
        return (float) y;
    }
};

struct AdaaSoftClip
{
    double xPrev = 0.0;
    double FPrev = 0.0;
    void reset() noexcept { xPrev = 0.0; FPrev = 0.0; }
    static inline double f0 (double x) noexcept
    {
        const double c = std::clamp (x, -1.5, 1.5);
        return c - (c * c * c) / 6.75;
    }
    static inline double F1 (double x) noexcept
    {
        const double ax = std::abs (x);
        if (ax <= 1.5) return 0.5 * x * x - (x * x * x * x) / 27.0;
        // Outside [-1.5, 1.5] f0 is +/- 1, so the antiderivative continues linearly from F1(1.5).
        const double atBoundary = 0.9375;
        return atBoundary + (ax - 1.5);
    }
    inline float process (float xf) noexcept
    {
        const double x = (double) xf;
        const double F = F1 (x);
        const double dx = x - xPrev;
        const double y = std::abs (dx) < 1e-4 ? f0 (0.5 * (x + xPrev)) : (F - FPrev) / dx;
        xPrev = x; FPrev = F;
        return (float) y;
    }
};

struct AdaaHardClip
{
    double xPrev = 0.0;
    double FPrev = 0.0;
    void reset() noexcept { xPrev = 0.0; FPrev = 0.0; }
    static inline double F1 (double x) noexcept
    {
        const double ax = std::abs (x);
        return ax <= 1.0 ? 0.5 * x * x : ax - 0.5;
    }
    inline float process (float xf) noexcept
    {
        const double x = (double) xf;
        const double F = F1 (x);
        const double dx = x - xPrev;
        const double y = std::abs (dx) < 1e-4 ? std::clamp (0.5 * (x + xPrev), -1.0, 1.0) : (F - FPrev) / dx;
        xPrev = x; FPrev = F;
        return (float) y;
    }
};

// Saturator for analog.warmth: ADAA tanh with a small level-dependent bias for even harmonics,
// a DC blocker and a one-pole high-frequency rolloff.
struct AnalogWarmthStage
{
    AdaaTanh adaa[2];
    float dcState[2] = {};
    float sheenState[2] = {};
    void reset() noexcept
    {
        for (int c = 0; c < 2; ++c) { adaa[c].reset(); dcState[c] = 0.f; sheenState[c] = 0.f; }
    }
    inline void processSample (float& l, float& r, float warmth01, float sr) noexcept
    {
        if (warmth01 <= 1e-4f) return;
        const float w = std::clamp (warmth01, 0.f, 1.f);
        const float excess = std::max (0.f, (w - 0.25f) / 0.75f);
        const float drive = 1.f + w * 2.4f + excess * 3.2f;
        const float makeup = 1.f + excess * 0.28f;
        const float bias = 0.08f * w + 0.14f * excess;
        const float cutoffHz = 14500.f - 4500.f * w - 6800.f * excess * excess;
        const float lpAlpha = 1.f - std::exp (-kDspTwoPi * cutoffHz / std::max (sr, 8000.f));
        const float dcAlpha = 1.f - std::exp (-kDspTwoPi * 12.f / std::max (sr, 8000.f));
        const float roll = std::min (0.82f, 0.35f * w * w + 0.47f * excess * excess);
        float ch[2] = { l, r };
        for (int c = 0; c < 2; ++c)
        {
            const float dry = ch[c];
            // The bias scales with level so silence stays exactly zero.
            const float asymBias = bias * std::tanh (std::abs (dry) * 6.f);
            // Dividing by drive keeps small signals near unity gain; gentle makeup above 0.25 preserves body.
            float sat = (adaa[c].process (dry * drive + asymBias) / drive) * makeup;
            dcState[c] += (sat - dcState[c]) * dcAlpha;
            sat -= dcState[c];
            // The rolloff stays bright at default warmth (0.25) and rounds into warm tape sheen toward 1.0.
            sheenState[c] += (sat - sheenState[c]) * lpAlpha;
            const float warm = sat * (1.f - roll) + sheenState[c] * roll;
            ch[c] = dry + (warm - dry) * w;
        }
        l = ch[0]; r = ch[1];
    }
};

// Per-voice pitch drift: two low-passed noise sources plus fixed per-voice offsets for pitch,
// cutoff and envelope time.
struct AnalogDrift
{
    uint32_t rngState = 0x12345678u;
    float slow = 0.f, med = 0.f;
    float fixedPitchCents = 0.f;
    float fixedCutoffRatio = 1.f;
    float fixedEnvScale = 1.f;

    void seedForVoice (int voiceIndex) noexcept
    {
        uint32_t z = (uint32_t) (voiceIndex + 1) * 0x9E3779B9u + 0x7F4A7C15u;
        z = (z ^ (z >> 16)) * 0x85EBCA6Bu;
        z = (z ^ (z >> 13)) * 0xC2B2AE35u;
        rngState = (z ^ (z >> 16)) | 1u;
        auto nextU = [&] () {
            rngState ^= rngState << 13; rngState ^= rngState >> 17; rngState ^= rngState << 5;
            return (float) (rngState & 0xFFFFFF) / 8388608.f - 1.f;
        };
        fixedPitchCents = nextU() * 4.5f;             // +/- 4.5 cents static voice-card tuning tolerance
        fixedCutoffRatio = 1.f + nextU() * 0.045f;    // +/- 4.5 percent filter capacitor tolerance
        fixedEnvScale = 1.f + nextU() * 0.04f;        // +/- 4 percent RC envelope timing tolerance
        slow = nextU() * 0.3f;
        med = nextU() * 0.2f;
    }

    inline float stepCents (float drift01, int subSamples, float sr) noexcept
    {
        if (drift01 <= 1e-4f) return 0.f;
        rngState ^= rngState << 13; rngState ^= rngState >> 17; rngState ^= rngState << 5;
        const float white = (float) (rngState & 0xFFFFFF) / 8388608.f - 1.f;
        const float dt = (float) subSamples / std::max (sr, 8000.f);
        if (drift01 <= 0.1501f)
        {
            slow += (white - slow) * std::min (1.f, dt * 0.45f);
            med += (white - med) * std::min (1.f, dt * 2.2f);
            return drift01 * (fixedPitchCents + slow * 14.f + med * 4.f);
        }
        const float excess = std::clamp ((drift01 - 0.15f) / 0.85f, 0.f, 1.f);
        const float aSlow = std::min (1.f, dt * (0.45f + 0.65f * excess));
        const float aMed = std::min (1.f, dt * (2.2f + 4.0f * excess));
        // Blend smoothly into variance-preserving Ornstein-Uhlenbeck diffusion above default 0.15 drift.
        const float gSlow = (1.f - excess) * aSlow + excess * std::sqrt (aSlow * (2.f - aSlow));
        const float gMed = (1.f - excess) * aMed + excess * std::sqrt (aMed * (2.f - aMed));
        slow = std::clamp (slow * (1.f - aSlow) + white * gSlow, -1.5f, 1.5f);
        med = std::clamp (med * (1.f - aMed) - white * gMed, -1.5f, 1.5f);
        return drift01 * (fixedPitchCents + slow * (14.f + 4.f * excess) + med * (4.f + 5.f * excess));
    }
};

// Noise source: white, pink, brown and crackle.
struct AnalogNoise
{
    uint32_t s = 0x9E3779B9u;
    float b0 = 0.f, b1 = 0.f, b2 = 0.f, b3 = 0.f, b4 = 0.f, b5 = 0.f, b6 = 0.f;
    float brown = 0.f;
    float holdVal = 0.f;
    float phaseAcc = 0.f;
    float oneShotEnv = 1.f;

    void reset (float phaseDeg) noexcept
    {
        const uint32_t phOff = (uint32_t) (std::max (0.f, phaseDeg) * 7919.f);
        s = (0x9E3779B9u ^ (phOff * 2654435761u)) | 1u;
        b0 = b1 = b2 = b3 = b4 = b5 = b6 = 0.f;
        brown = 0.f; holdVal = 0.f; phaseAcc = 0.f;
        oneShotEnv = 1.f;
    }

    inline float rawWhite() noexcept
    {
        s ^= s << 13; s ^= s >> 17; s ^= s << 5;
        return (float) (s & 0xFFFFFF) / 8388608.f - 1.f;
    }

    // sampleMode: 0 white, 1 pink, 2 brown, 3 geiger
    inline float next (int sampleMode, float pitchRatio, bool oneShot, float sr) noexcept
    {
        if (oneShot)
        {
            oneShotEnv *= std::exp (-1.f / (0.09f * std::max (sr, 8000.f)));
            if (oneShotEnv < 1e-4f) return 0.f;
        }
        else oneShotEnv = 1.f;

        const float rate = std::clamp (pitchRatio, 0.02f, 4.f);
        phaseAcc += rate;
        int steps = 0;
        while (phaseAcc >= 1.f && steps++ < 4)
        {
            phaseAcc -= 1.f;
            const float w = rawWhite();
            if (sampleMode == 1) // Paul Kellet's refined pink noise filter
            {
                b0 = 0.99886f * b0 + w * 0.0555179f;
                b1 = 0.99332f * b1 + w * 0.0750759f;
                b2 = 0.96900f * b2 + w * 0.1538520f;
                b3 = 0.86650f * b3 + w * 0.3104856f;
                b4 = 0.55000f * b4 + w * 0.5329522f;
                b5 = -0.7616f * b5 - w * 0.0168980f;
                const float pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362f) * 0.18f;
                b6 = w * 0.115926f;
                holdVal = pink;
            }
            else if (sampleMode == 2) // brown: leaky integrator
            {
                brown = std::clamp (brown * 0.985f + w * 0.16f, -1.f, 1.f);
                holdVal = brown * 1.4f;
            }
            else if (sampleMode == 3) // crackle: rare clicks over quiet noise
            {
                const float aw = std::abs (w);
                holdVal = aw > 0.975f ? (w > 0.f ? 1.f : -1.f) * (aw - 0.96f) * 28.f : w * 0.06f;
            }
            else holdVal = w;
        }
        return holdVal * oneShotEnv;
    }
};

// Four-stage nonlinear diode ladder, stepped twice per sample at twice the rate. plainMode (the diode_ladder
// type) selects the voicing without the high-pass in the feedback path; off is the acid_ladder voicing.
struct DiodeLadderFilter
{
    float s[4] = {};
    float hpState = 0.f;
    float g = 0.1f, res = 0.f, fat = 0.f;
    bool isPlain = false;

    void set (float cutoffHz, float res01, float fat01, bool plainMode, float sr) noexcept
    {
        isPlain = plainMode;
        const float fc = std::clamp (cutoffHz, 18.f, sr * 0.42f);
        g = std::min (0.94f, 1.f - std::exp (-kDspTwoPi * fc / (sr * 2.f)));
        res = std::clamp (res01, 0.f, 1.f) * (plainMode ? 3.9f : 4.2f);
        fat = std::clamp (fat01, 0.f, 1.f);
    }
    void reset() noexcept { s[0] = s[1] = s[2] = s[3] = 0.f; hpState = 0.f; }
    inline float step (float x) noexcept
    {
        // A high-pass in the resonance feedback takes the low end out of the resonance.
        hpState += 0.04f * (s[3] - hpState);
        const float fbSig = isPlain ? s[3] : (s[3] - 0.45f * hpState);
        const float fb = res * fbSig;
        const float asym = isPlain ? 0.08f : 0.14f;
        float u = std::tanh ((x - fb) * (isPlain ? 1.15f : 1.35f) + asym * (x * x));
        // Cascaded diode ladder stages with mild inter-stage coupling
        const float d0 = std::tanh (s[0] + 0.12f * s[1]);
        const float d1 = std::tanh (s[1] + 0.12f * s[2]);
        const float d2 = std::tanh (s[2] + 0.12f * s[3]);
        const float d3 = std::tanh (s[3]);
        s[0] += g * (u - d0);
        s[1] += g * (d0 - d1);
        s[2] += g * (d1 - d2);
        s[3] += g * (d2 - d3);
        const float bassComp = fat * res * 0.18f * s[0];
        return s[3] * (1.f + 0.4f * res) + bassComp;
    }
    inline float process (float x) noexcept { step (x); return step (x); }
};

// State variable filter with tanh saturation on the input and both integrators.
struct CmosFilter
{
    float ic1 = 0.f, ic2 = 0.f, g = 0.1f, k = 1.f, a1 = 0.f, a2 = 0.f, a3 = 0.f, fat = 0.f;
    void set (float cutoffHz, float res01, float fat01, float sr) noexcept
    {
        const float fc = std::clamp (cutoffHz, 15.f, sr * 0.45f);
        g = std::tan (kDspPi * fc / sr);
        k = 2.f - 1.88f * std::clamp (res01, 0.f, 1.f);
        a1 = 1.f / (1.f + g * (g + k)); a2 = g * a1; a3 = g * a2;
        fat = std::clamp (fat01, 0.f, 1.f);
    }
    void reset() noexcept { ic1 = ic2 = 0.f; }
    inline float process (float v0) noexcept
    {
        const float driveIn = std::tanh (v0 * 1.35f);
        const float v3 = driveIn - ic2;
        const float v1 = std::tanh ((a1 * ic1 + a2 * v3) * 1.15f);
        const float v2 = ic2 + a2 * ic1 + a3 * v3;
        ic1 = 2.f * v1 - ic1;
        ic2 = std::tanh (2.f * v2 - ic2);
        return v2 * (1.f + 0.35f * fat) + 0.18f * v1;
    }
};

// Resonant comb on a fixed buffer, so each voice owns one without allocating. comb2 inverts the feedback.
struct VoiceCombFilter
{
    static constexpr int kBufSize = 2048;
    static constexpr int kMask = kBufSize - 1;
    std::array<float, kBufSize> buf {};
    int w = 0;
    float damp = 0.f;
    float delaySamples = 64.f;
    float fb = 0.5f;
    bool invertFb = false;

    void set (float cutoffHz, float res01, bool comb2, float sr) noexcept
    {
        const float fc = std::clamp (cutoffHz, 25.f, sr * 0.45f);
        delaySamples = std::clamp (sr / fc, 2.f, (float) (kBufSize - 4));
        fb = (0.25f + 0.72f * std::clamp (res01, 0.f, 1.f)) * (comb2 ? -1.f : 1.f);
        invertFb = comb2;
    }
    void reset() noexcept { buf.fill (0.f); w = 0; damp = 0.f; }
    inline float process (float x) noexcept
    {
        const int di = (int) delaySamples;
        const float fr = delaySamples - (float) di;
        const int r0 = (w - di - 1) & kMask;
        const int r1 = (r0 - 1) & kMask;
        const float y = buf[(size_t) r0] + fr * (buf[(size_t) r1] - buf[(size_t) r0]);
        damp = damp + 0.35f * (y - damp);
        const float fbVal = std::tanh (x + damp * fb);
        buf[(size_t) w] = fbVal;
        w = (w + 1) & kMask;
        return 0.55f * x + 0.65f * y;
    }
};

// Up to 12 first-order allpass stages in series; resonance sets how many run.
struct DiffusorFilter
{
    static constexpr int kStages = 12;
    float z[kStages] = {};
    float coef = 0.5f;
    int activeStages = 8;

    void set (float cutoffHz, float res01, float sr) noexcept
    {
        const float fc = std::clamp (cutoffHz, 30.f, sr * 0.45f);
        const float t = std::tan (kDspPi * fc / sr);
        coef = std::clamp ((t - 1.f) / (t + 1.f), -0.98f, 0.98f);
        activeStages = 4 + (int) (std::clamp (res01, 0.f, 1.f) * (float) (kStages - 4));
    }
    void reset() noexcept { for (float& s : z) s = 0.f; }
    inline float process (float x) noexcept
    {
        float y = x;
        for (int i = 0; i < activeStages; ++i)
        {
            const float out = -coef * y + z[i];
            z[i] = y + coef * out;
            y = out;
        }
        return y;
    }
};

// Hilbert pair for the frequency shifter, from Olli Niemitalo's polyphase IIR design: two paths of
// four allpass sections whose outputs stay about 90 degrees apart from about 20 Hz to 20 kHz.
struct HilbertPair
{
    static constexpr float kA[4] = { 0.6923878f, 0.9360654322959f, 0.9882295226860f, 0.9987488452737f };
    static constexpr float kB[4] = { 0.4021921162426f, 0.8561710882420f, 0.9722909545651f, 0.9952884791278f };
    float xa[4][2] = {}, ya[4][2] = {};
    float xb[4][2] = {}, yb[4][2] = {};
    float delayA = 0.f;

    void reset() noexcept
    {
        for (int i = 0; i < 4; ++i) { xa[i][0] = xa[i][1] = ya[i][0] = ya[i][1] = 0.f; xb[i][0] = xb[i][1] = yb[i][0] = yb[i][1] = 0.f; }
        delayA = 0.f;
    }

    inline void process (float in, float& outRe, float& outIm) noexcept
    {
        float a = in;
        for (int i = 0; i < 4; ++i)
        {
            const float c = kA[i];
            const float y = c * (ya[i][1] - a) + xa[i][1];
            xa[i][1] = xa[i][0]; xa[i][0] = a;
            ya[i][1] = ya[i][0]; ya[i][0] = y;
            a = y;
        }
        const float re = delayA;
        delayA = a;

        float b = in;
        for (int i = 0; i < 4; ++i)
        {
            const float c = kB[i];
            const float y = c * (yb[i][1] - b) + xb[i][1];
            xb[i][1] = xb[i][0]; xb[i][0] = b;
            yb[i][1] = yb[i][0]; yb[i][0] = y;
            b = y;
        }
        outRe = re;
        outIm = -b;
    }
};

// Linkwitz-Riley 4th-order (24 dB/oct) crossover from two cascaded Butterworth 2nd-order sections.
// The two bands sum flat, with no notch at the crossover frequency.
struct LR4Crossover
{
    struct Bw2
    {
        float ic1 = 0.f, ic2 = 0.f, g = 0.f, a1 = 0.f, a2 = 0.f, a3 = 0.f;
        static constexpr float k = 1.41421356237f; // Butterworth Q = 1/sqrt(2) -> k = sqrt(2)
        void set (float hz, float sr) noexcept
        {
            const float fc = std::clamp (hz, 20.f, sr * 0.45f);
            g = std::tan (kDspPi * fc / sr);
            a1 = 1.f / (1.f + g * (g + k)); a2 = g * a1; a3 = g * a2;
        }
        void reset() noexcept { ic1 = ic2 = 0.f; }
        inline void process (float v0, float& lp, float& hp) noexcept
        {
            const float v3 = v0 - ic2;
            const float v1 = a1 * ic1 + a2 * v3;
            const float v2 = ic2 + a2 * ic1 + a3 * v3;
            ic1 = 2.f * v1 - ic1; ic2 = 2.f * v2 - ic2;
            lp = v2;
            hp = v0 - k * v1 - v2;
        }
    };
    Bw2 lp1, lp2, hp1, hp2;
    void set (float hz, float sr) noexcept { lp1.set (hz, sr); lp2.set (hz, sr); hp1.set (hz, sr); hp2.set (hz, sr); }
    void reset() noexcept { lp1.reset(); lp2.reset(); hp1.reset(); hp2.reset(); }
    inline void split (float x, float& lowOut, float& highOut) noexcept
    {
        float l1, h1, l2, h2, dum;
        lp1.process (x, l1, dum); lp2.process (l1, l2, dum);
        hp1.process (x, dum, h1); hp2.process (h1, dum, h2);
        lowOut = l2;
        highOut = h2;
    }
};

// Lorenz and Rossler attractors for the LFO chaos modes, integrated with forward Euler steps and
// clamped state.
struct ChaosAttractor
{
    float x = 0.1f, y = 0.f, z = 0.f;
    void reset (int seed) noexcept { x = 0.1f + 0.03f * (float) (seed % 7); y = 0.1f; z = 0.1f; }
    inline float stepLorenz (float dt) noexcept
    {
        const float h = std::clamp (dt * 12.f, 0.0005f, 0.015f);
        constexpr float sigma = 10.f, rho = 28.f, beta = 8.f / 3.f;
        const float dx = sigma * (y - x);
        const float dy = x * (rho - z) - y;
        const float dz = x * y - beta * z;
        x = std::clamp (x + dx * h, -40.f, 40.f);
        y = std::clamp (y + dy * h, -40.f, 40.f);
        z = std::clamp (z + dz * h, 0.f, 60.f);
        return std::clamp (x / 20.f, -1.f, 1.f);
    }
    inline float stepRossler (float dt) noexcept
    {
        const float h = std::clamp (dt * 24.f, 0.0005f, 0.03f);
        constexpr float a = 0.2f, b = 0.2f, c = 5.7f;
        const float dx = -y - z;
        const float dy = x + a * y;
        const float dz = b + z * (x - c);
        x = std::clamp (x + dx * h, -25.f, 25.f);
        y = std::clamp (y + dy * h, -25.f, 25.f);
        z = std::clamp (z + dz * h, -5.f, 35.f);
        return std::clamp (x / 12.f, -1.f, 1.f);
    }
};

// Scale quantizer; the scale order matches the kb.scale enum in gen-schema.mjs.
inline int quantizeNoteToScale (int midiNote, int keyRoot, int scaleIdx) noexcept
{
    if (scaleIdx <= 0) return std::clamp (midiNote, 0, 127); // chromatic
    // Bitmask of semitones 0..11 in scale: major, minor, dorian, phrygian, lydian, mixolydian, pent_maj, pent_min, blues
    static constexpr uint16_t kMasks[10] = {
        0x0FFFu, // 0 chromatic
        0x0AB5u, // 1 major: 0,2,4,5,7,9,11
        0x05ADu, // 2 minor: 0,2,3,5,7,8,10
        0x06ADu, // 3 dorian: 0,2,3,5,7,9,10
        0x05ABu, // 4 phrygian: 0,1,3,5,7,8,10
        0x0AD5u, // 5 lydian: 0,2,4,6,7,9,11
        0x06B5u, // 6 mixolydian: 0,2,4,5,7,9,10
        0x0295u, // 7 pentatonic_major: 0,2,4,7,9
        0x04A9u, // 8 pentatonic_minor: 0,3,5,7,10
        0x04E9u, // 9 blues: 0,3,5,6,7,10
    };
    const uint16_t mask = kMasks[std::clamp (scaleIdx, 0, 9)];
    const int rel = ((midiNote - keyRoot) % 12 + 12) % 12;
    if ((mask >> rel) & 1u) return std::clamp (midiNote, 0, 127);
    for (int d = 1; d <= 6; ++d)
    {
        if ((mask >> ((rel + d) % 12)) & 1u) return std::clamp (midiNote + d, 0, 127);
        if ((mask >> ((rel - d + 12) % 12)) & 1u) return std::clamp (midiNote - d, 0, 127);
    }
    return std::clamp (midiNote, 0, 127);
}

// Stand-in for the convolve module: a 16-tap stereo delay line with signed weights shaped by attack
// and decay, damped feedback and a tilt EQ. It runs no impulse response. The ir parameter picks one of
// four tap and decay voicings (hall, plate, spring, cabinet); the hall voicing is the original network.
// prepare() allocates the buffers; processSample does not.
struct CompactConvolver
{
    static constexpr int kTaps = 16;
    static constexpr int kVoicings = 4;
    static constexpr int kBufSize = 65536;
    static constexpr int kMask = kBufSize - 1;
    std::vector<float> buf[2];
    int w = 0, valid = 0;
    float dampState[2] = {}, tiltState[2] = {}, diffuse[2][4] = {};

    struct Voicing { float tapMsL[kTaps]; float tapMsR[kTaps]; float sign[kTaps]; float decayShape; float feedback; float dampScale; };
    static const Voicing& voicing (int v) noexcept
    {
        static constexpr Voicing kV[kVoicings] = {
            // hall: prime-spaced taps out to about 300 ms
            { { 3.1f, 7.3f, 11.7f, 17.9f, 23.3f, 31.1f, 41.9f, 53.7f, 67.3f, 83.9f, 103.1f, 127.7f, 157.1f, 193.3f, 239.9f, 293.1f },
              { 3.7f, 8.1f, 13.1f, 19.3f, 26.7f, 35.3f, 46.1f, 59.3f, 73.9f, 91.1f, 113.3f, 139.9f, 171.7f, 211.1f, 257.9f, 317.3f },
              { 1.f, -1.f, 1.f, -1.f, -1.f, 1.f, 1.f, -1.f, 1.f, -1.f, 1.f, -1.f, -1.f, 1.f, -1.f, 1.f }, 1.f, 0.22f, 1.f },
            // plate: dense taps inside 60 ms, slow decay across taps, more feedback, bright
            { { 0.9f, 2.3f, 4.1f, 5.9f, 8.3f, 10.7f, 13.9f, 17.3f, 21.1f, 25.7f, 30.1f, 35.3f, 40.9f, 46.1f, 52.3f, 58.7f },
              { 1.3f, 2.9f, 4.7f, 6.7f, 9.1f, 11.9f, 15.1f, 18.7f, 22.9f, 27.1f, 31.9f, 37.1f, 42.7f, 48.1f, 54.7f, 61.3f },
              { 1.f, 1.f, -1.f, 1.f, -1.f, -1.f, 1.f, -1.f, 1.f, 1.f, -1.f, 1.f, -1.f, 1.f, -1.f, -1.f }, 0.45f, 0.42f, 1.15f },
            // spring: evenly spaced taps about 26 ms apart, alternating sign, a repeating flutter; dark
            { { 26.f, 52.f, 78.f, 104.f, 130.f, 156.f, 182.f, 208.f, 234.f, 260.f, 286.f, 312.f, 338.f, 364.f, 390.f, 416.f },
              { 27.5f, 55.f, 82.5f, 110.f, 137.5f, 165.f, 192.5f, 220.f, 247.5f, 275.f, 302.5f, 330.f, 357.5f, 385.f, 412.5f, 440.f },
              { 1.f, -1.f, 1.f, -1.f, 1.f, -1.f, 1.f, -1.f, 1.f, -1.f, 1.f, -1.f, 1.f, -1.f, 1.f, -1.f }, 0.7f, 0.35f, 0.45f },
            // cabinet: early reflections inside 5 ms and no tail
            { { 0.21f, 0.43f, 0.67f, 0.89f, 1.13f, 1.41f, 1.69f, 1.97f, 2.31f, 2.63f, 2.99f, 3.37f, 3.71f, 4.09f, 4.43f, 4.87f },
              { 0.27f, 0.51f, 0.73f, 0.97f, 1.23f, 1.49f, 1.79f, 2.11f, 2.41f, 2.77f, 3.11f, 3.47f, 3.83f, 4.19f, 4.57f, 4.97f },
              { 1.f, 1.f, 1.f, -1.f, 1.f, -1.f, 1.f, 1.f, -1.f, 1.f, -1.f, 1.f, -1.f, -1.f, 1.f, -1.f }, 3.f, 0.f, 0.55f },
        };
        return kV[std::clamp (v, 0, kVoicings - 1)];
    }

    void prepare()
    {
        for (int c = 0; c < 2; ++c) { buf[c].assign (kBufSize, 0.f); dampState[c] = tiltState[c] = 0.f; for (float& d : diffuse[c]) d = 0.f; }
        w = valid = 0;
    }
    void clear() noexcept
    {
        for (int c = 0; c < 2; ++c) { dampState[c] = tiltState[c] = 0.f; for (float& d : diffuse[c]) d = 0.f; }
        w = valid = 0;
    }
    inline void processSample (int voicingIndex, float inL, float inR, float size01, float tone, float preDelayMs, float attack01, float damp01, float decay01, float irGainDb, float mix01, float sr, float& outL, float& outR) noexcept
    {
        if (buf[0].empty()) { outL = inL; outR = inR; return; }
        const Voicing& vc = voicing (voicingIndex);

        const float stretch = 0.25f + 1.85f * std::clamp (size01, 0.f, 1.f);
        const float preSamp = std::clamp (preDelayMs * 0.001f * sr, 0.f, 24000.f);
        const float dec = 0.2f + 1.8f * std::clamp (decay01, 0.f, 1.f);
        const float atk = std::clamp (attack01, 0.f, 1.f);
        const float dampCoef = std::min (1.f, 0.1f + 0.85f * (1.f - std::clamp (damp01, 0.f, 1.f)) * vc.dampScale);
        const float gainLin = std::pow (10.f, std::clamp (irGainDb, -24.f, 24.f) / 20.f);
        const float tiltAlpha = 1.f - std::exp (-kDspTwoPi * 1200.f / std::max (sr, 8000.f));

        buf[0][(size_t) w] = inL + diffuse[0][0] * vc.feedback * std::clamp (decay01, 0.f, 1.f);
        buf[1][(size_t) w] = inR + diffuse[1][0] * vc.feedback * std::clamp (decay01, 0.f, 1.f);

        float sumL = 0.f, sumR = 0.f;
        for (int t = 0; t < kTaps; ++t)
        {
            const float normT = (float) t / (float) (kTaps - 1);
            const float envAttack = atk > 0.01f ? std::min (1.f, (normT + 0.05f) / (atk + 0.05f)) : 1.f;
            const float envDecay = std::exp (-normT * 3.2f * vc.decayShape / dec);
            const float weight = vc.sign[t] * envAttack * envDecay * 0.22f;
            const int dL = std::clamp ((int) (preSamp + vc.tapMsL[t] * stretch * 0.001f * sr), 1, kMask - 2);
            const int dR = std::clamp ((int) (preSamp + vc.tapMsR[t] * stretch * 0.001f * sr), 1, kMask - 2);
            if (dL <= valid) sumL += buf[0][(size_t) ((w - dL) & kMask)] * weight;
            if (dR <= valid) sumR += buf[1][(size_t) ((w - dR) & kMask)] * weight;
        }
        w = (w + 1) & kMask;
        valid = std::min (valid + 1, kMask);

        dampState[0] += (sumL - dampState[0]) * dampCoef;
        dampState[1] += (sumR - dampState[1]) * dampCoef;
        diffuse[0][0] = dampState[0]; diffuse[1][0] = dampState[1];

        float wet[2] = { dampState[0], dampState[1] };
        for (int c = 0; c < 2; ++c)
        {
            tiltState[c] += (wet[c] - tiltState[c]) * tiltAlpha;
            const float lo = tiltState[c], hi = wet[c] - lo;
            const float tBias = std::clamp (tone, -1.f, 1.f);
            wet[c] = (lo * (1.f - 0.55f * tBias) + hi * (1.f + 0.75f * tBias)) * gainLin;
        }
        const float m = std::clamp (mix01, 0.f, 1.f);
        outL = inL + (wet[0] - inL) * m;
        outR = inR + (wet[1] - inR) * m;
    }
};

} // namespace evo
