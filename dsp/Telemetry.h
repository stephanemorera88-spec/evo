#pragma once
#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <cstdint>

namespace evo {

// Single producer, single consumer. The middle index owns the only exchangeable
// slot. Neither endpoint may retain a reference after its next exchange.
template<class T>
class Latest
{
    static_assert (std::atomic<unsigned>::is_always_lock_free);
    static constexpr unsigned dirty = 4;
    std::array<T, 3> slots {};
    mutable std::atomic<unsigned> middle { 1 };
    unsigned writer = 0;
    mutable unsigned reader = 2;
public:
    void publish (const T& value) noexcept
    {
        slots[writer] = value;
        writer = middle.exchange (writer | dirty, std::memory_order_acq_rel) & ~dirty;
    }
    bool changed() const noexcept { return (middle.load (std::memory_order_acquire) & dirty) != 0; }
    const T& read() const noexcept
    {
        if (middle.load (std::memory_order_acquire) & dirty)
            reader = middle.exchange (reader, std::memory_order_acq_rel) & ~dirty;
        return slots[reader];
    }
};

// Sample-clock metering. Integrate every sample of both channels, including
// anti-phase bass. The filter memories persist across publication boundaries.
class Meter
{
    struct Energy {
        double sum = 0, peak = 0, ll = 0, rr = 0, lr = 0;
        double band[6] {};
        unsigned count = 0;
    } e;
    double rate = 48000, phase = 0;
    uint64_t samples = 0;
    double a[6] {}, z[2][6] {};

public:
    void prepare (double sr)
    {
        *this = Meter {};
        rate = sr;
        constexpr double hz[] = {60,250,500,2000,6000,150};
        for (int i = 0; i < 6; ++i)
            a[i] = std::exp (-6.283185307179586 * std::min (hz[i], sr * 0.49) / sr);
    }

    int remaining() const noexcept
    {
        return std::max (1, (int) std::ceil ((rate - phase) / 60.0));
    }

    template<class Frame>
    bool sample (double l, double r, Frame& f) noexcept
    {
        // Keep a bad sample out of the recursive filters as well as the current window.
        if (! std::isfinite (l)) l = 0;
        if (! std::isfinite (r)) r = 0;
        ++samples;
        ++e.count;
        e.sum += (l*l + r*r) * 0.5;
        e.peak = std::max (e.peak, std::max (std::abs (l), std::abs (r)));
        for (int c = 0; c < 2; ++c)
        {
            const double x = c == 0 ? l : r;
            double prev = 0;
            for (int i = 0; i < 6; ++i)
            {
                z[c][i] = x + a[i] * (z[c][i] - x);
                const double band = (i == 5 ? x : z[c][i]) - prev;
                e.band[i] += 0.5 * band * band;
                prev = z[c][i];
            }
        }
        const double left = z[0][5], right = z[1][5];
        e.ll += left*left; e.rr += right*right; e.lr += left*right;
        phase += 60;
        if (phase < rate) return false;
        phase -= rate;
        f.sampleEnd = samples;
        f.sampleRate = rate;
        f.windowSamples = e.count;
        f.peak = (float) e.peak;
        f.rms = (float) std::sqrt (e.sum / e.count);
        auto rms = [&] (int i) { return (float) std::sqrt (e.band[i] / e.count); };
        f.sub = rms (0); f.bass = rms (1); f.lowMid = rms (2);
        f.mid = rms (3); f.presence = rms (4); f.air = rms (5);
        f.lowMidRatioDb = 20.f * std::log10 ((f.lowMid + 1e-5f) / (f.bass + 1e-5f));
        f.crest = 20.f * std::log10 ((f.peak + 1e-6f) / (f.rms + 1e-6f));
        f.correlationLow = e.ll + e.rr > 1e-7 ? (float) (e.lr / (std::sqrt (e.ll * e.rr) + 1e-9)) : 1.f;
        f.brightness = (f.presence + f.air) / (f.sub + f.bass + f.lowMid + f.mid + f.presence + f.air + 1e-6f);
        e = {};
        return true;
    }
};
}
