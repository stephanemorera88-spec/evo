// clang++ -std=c++20 -O2 -Idsp dsp/test/rack_change_test.cpp -o build/rack_change_test
#include "EvoCore.h"
#include <chrono>
#include <cstdio>
#include <memory>

static evo::RackSpec rack (int offset)
{
    evo::RackSpec spec;
    for (auto& slot : spec.slots)
    {
        slot.type = (spec.slotCount++ + offset) % (int) evo::FX::Type::COUNT;
        const auto& type = evo::FX::kTypes[slot.type];
        for (int j = 0; j < type.numParams; ++j) slot.p[j] = type.params[j].def;
    }
    return spec;
}

int main()
{
    // Compare reused storage to a fresh line, including the fractional tap
    // that straddles the boundary between old and new audio.
    evo::DelayLine dirty, clean;
    dirty.prepare (64);
    clean.prepare (64);
    for (int i = 0; i < 99; ++i) dirty.push (1.f);
    dirty.clear();
    for (int i = 0; i < 130; ++i)
    {
        for (float d : { 1.f, 2.5f, 61.f })
            if (dirty.read (d) != clean.read (d)) return 3;
        dirty.push ((float) i);
        clean.push ((float) i);
    }
    bool pass = true;
    for (int rate : { 48000, 96000 }) for (int n : { 64, 128 })
    {
        auto core = std::make_unique<evo::Core>();
        core->prepare (rate, n);
        const auto full = rack (0), preset = rack (3);
        auto removed = full;
        --removed.slotCount;
        for (int i = evo::kMaxSlots / 2; i < removed.slotCount; ++i) removed.slots[i] = full.slots[i + 1];
        float l[128], r[128];
        core->noteOn (48, 0.8f);
        std::array<double, 101> times[2];
        for (size_t i = 0; i < times[0].size(); ++i)
        {
            core->publishRack (full);
            core->process (l, r, n);
            for (int change : { 0, 1 })
            {
                core->publishRack (change ? preset : removed);
                const auto start = std::chrono::steady_clock::now();
                core->process (l, r, n);
                const auto elapsed = std::chrono::steady_clock::now() - start;
                times[change][i] = std::chrono::duration<double, std::micro> (elapsed).count();
                if (! std::isfinite (l[n - 1] + r[n - 1])) return 2;
            }
        }
        const double limit = n * 250000.0 / rate;
        for (int change : { 0, 1 })
        {
            auto& t = times[change];
            std::sort (t.begin(), t.end());
            std::printf ("%d %d %s us median %.1f p95 %.1f max %.1f limit %.1f\n",
                         rate, n, change ? "preset" : "remove", t[50], t[95], t.back(), limit);
            pass &= t[95] < limit;
        }
    }
    return pass ? 0 : 1;
}
