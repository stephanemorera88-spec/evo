// Built means audible, for the rack. Build and run from the repo root:
//   clang++ -std=c++20 -O2 -I dsp dsp/test/rack_sweep_test.cpp -o build/rack_sweep_test && ./build/rack_sweep_test
//
// For each of the 16 rack module types, on each of main, bus1 and bus2: insert the module on that bus of a
// stereo, audible patch (for bus1 and bus2 the oscillators are routed there through Filter 1, which is off and
// passes), render a reference on a fresh Core, then set each built parameter to other values and render again.
// Values tried: every built value of an enum or toggle; for numbers the points 0, 1/3, 2/3 and 1 of the
// normalised range, minus any within a tenth of the range of the reference. A value is SILENT when the relative
// difference is at or under 1e-3, the tolerance render_test.cpp uses. A built parameter that offers no value to
// set is a failure too. Each module is also checked on the bus that carries no signal (must stay silent), and
// each splitter band with a child module on it. Exit code 0 only when nothing is silent.
#include "test_common.h"

struct Ctx { const char* key; float v; };

// Context applied to every render of a module, unless the key is the parameter under test.
static std::vector<Ctx> moduleCtx (FX::Type t)
{
    switch (t)
    {
        case FX::Type::compressor: return { { "threshold", -30.f } };              // the signal crosses the threshold, so ratio, attack and release act
        case FX::Type::eq:         return { { "g1", 12.f }, { "g2", -12.f } };     // a peak at 0 dB is an identity filter
        case FX::Type::bode:       return { { "shift", 0.5f }, { "feed", 0.3f } }; // shift 0 shifts nothing, feed 0 leaves the delay unused
        default: return {};
    }
}
static std::vector<Ctx> paramCtx (FX::Type t, const std::string& k)
{
    if (t == FX::Type::distortion && (k == "freq" || k == "q")) return { { "preFilter", 1.f } };
    if (t == FX::Type::filter && k == "fat") return { { "type", (float) Cat::filterTypes::ladder }, { "res", 0.6f } };
    if (t == FX::Type::delay && k == "timeMs") return { { "sync", 0.f } };
    return {};
}
static void applyCtx (RackSpec::Slot& s, int type, const std::vector<Ctx>& ctx, const std::string& skip)
{
    for (auto& c : ctx) if (skip != c.key) s.p[slotIndex (type, c.key)] = c.v;
}

static bool isSplitter (FX::Type t) { return t == FX::Type::splitter_lh || t == FX::Type::splitter_lmh || t == FX::Type::splitter_ms; }

// A splitter alone re-sums its bands. A utility with both polarities inverted on one band makes a
// crossover change heard as a change in which part of the spectrum is inverted.
static void addSplitterChild (RackSpec& r, int band)
{
    auto child = defaultSlot ((int) FX::Type::utility, r.slots[0].bus, band);
    child.p[slotIndex ((int) FX::Type::utility, "polarityL")] = 1.f;
    child.p[slotIndex ((int) FX::Type::utility, "polarityR")] = 1.f;
    child.p[slotIndex ((int) FX::Type::utility, "monoBassFreq")] = 0.f;
    r.slots[r.slotCount++] = child;
}
static int splitterSweepBand (FX::Type t) { return t == FX::Type::splitter_lh ? 1 : 2; } // low band for L/H, mid for L/M/H, side for M/S

static std::vector<float> valuesFor (const FX::SlotParamInfo& s, float ref)
{
    std::vector<float> out;
    if (s.built == 0u) return out;
    if (s.type == 2 || s.type == 3)
    {
        for (int k = 0; k <= (int) s.max; ++k) if ((float) k != ref && ((s.built >> k) & 1u)) out.push_back ((float) k);
        return out;
    }
    if (s.type != 0 && s.type != 1) return out;
    const float refT = slotNorm (s, ref);
    for (float t : { 0.f, 1.f / 3.f, 2.f / 3.f, 1.f })
    {
        if (std::abs (t - refT) < 0.1f) continue;
        float v = slotDenorm (s, t); if (s.type == 1) v = std::round (v);
        bool dup = v == ref; for (float o : out) if (o == v) dup = true;
        if (! dup) out.push_back (v);
    }
    return out;
}

static Patch routedTo (int bus)
{
    Patch p = stereoBasePatch();
    if (bus == 0) return p;
    setStatic (p, "oscA.route", (float) E::oscA_route::filter1); setStatic (p, "oscB.route", (float) E::oscB_route::filter1);
    setStatic (p, "sub.directOut", 0.f);
    setStatic (p, "mix.filter1.route", (float) bus);
    return p;
}

int main()
{
    const int nTypes = (int) FX::Type::COUNT;
    const char* busName[3] = { "main", "bus1", "bus2" };
    int tested = 0, silent = 0, untestable = 0, nondeterministic = 0, busFail = 0, bandFail = 0;

    for (int bus = 0; bus < 3; ++bus)
    for (int t = 0; t < nTypes; ++t)
    {
        const auto ft = (FX::Type) t; const auto& ti = FX::kTypes[t];
        const auto mctx = moduleCtx (ft);
        auto build = [&] (int pi, bool withValue, float v) {
            Patch p = routedTo (bus); p.rack.slotCount = 1;
            auto& s = p.rack.slots[0]; s = defaultSlot (t, bus);
            const std::string key = pi >= 0 ? ti.params[pi].key : "";
            applyCtx (s, t, mctx, key);
            if (pi >= 0) applyCtx (s, t, paramCtx (ft, key), key);
            if (withValue) s.p[pi] = v;
            if (isSplitter (ft)) addSplitterChild (p.rack, splitterSweepBand (ft));
            return p;
        };
        if (bus == 0)
        {
            const auto p = build (-1, false, 0.f);
            if (relDiff (renderPatch (p), renderPatch (p)) != 0.0) { ++nondeterministic; std::printf ("  NOT DETERMINISTIC: %s renders differently twice\n", ti.name); }
        }
        for (int pi = 0; pi < ti.numParams; ++pi)
        {
            const auto& sp = ti.params[pi];
            if (sp.built == 0u) continue;
            const Patch refPatch = build (pi, false, 0.f);
            const float ref = refPatch.rack.slots[0].p[pi];
            const auto vals = valuesFor (sp, ref);
            if (vals.empty()) { ++untestable; std::printf ("  UNTESTABLE: %s.%s on %s is built but offers no value to set\n", ti.name, sp.key, busName[bus]); continue; }
            const Phrase ph = (ft == FX::Type::hyper && std::string (sp.key) == "retrig") ? Phrase::TwoNotes : Phrase::Held;
            const auto a = renderPatch (refPatch, ph);
            for (float v : vals)
            {
                const double rel = relDiff (a, renderPatch (build (pi, true, v), ph));
                ++tested;
                if (! audible (rel)) { ++silent; std::printf ("  SILENT: %s.%s = %g on %s (reference %g) changes nothing (rel diff %.2e)\n", ti.name, sp.key, (double) v, busName[bus], (double) ref, rel); }
            }
        }
    }

    // Each module on bus1 or bus2 must be heard when the signal goes there, and not when it goes to the other bus.
    for (int t = 0; t < nTypes; ++t)
    {
        const auto ft = (FX::Type) t;
        for (int bus = 1; bus <= 2; ++bus)
        {
            auto withModuleOn = [&] (int moduleBus) {
                Patch p = routedTo (bus); p.rack.slotCount = 1; p.rack.slots[0] = defaultSlot (t, moduleBus); applyCtx (p.rack.slots[0], t, moduleCtx (ft), "");
                if (isSplitter (ft)) addSplitterChild (p.rack, splitterSweepBand (ft));
                return p;
            };
            const auto a = renderPatch (routedTo (bus));
            const double relOn = relDiff (a, renderPatch (withModuleOn (bus))), relOther = relDiff (a, renderPatch (withModuleOn (bus == 1 ? 2 : 1)));
            if (! audible (relOn) || audible (relOther) || rmsOf (a) < 1e-3)
            {
                ++busFail;
                std::printf ("  BUS FAIL: %s with the signal on bus%d: on-bus rel %.2e, other-bus rel %.2e, signal rms %.4f\n", FX::kTypes[t].name, bus, relOn, relOther, rmsOf (a));
            }
        }
    }

    // A child on each band of each splitter must change the output.
    for (auto ft : { FX::Type::splitter_lh, FX::Type::splitter_lmh, FX::Type::splitter_ms })
    {
        const int t = (int) ft; const int bands = ft == FX::Type::splitter_lmh ? 3 : 2;
        Patch alone = stereoBasePatch(); alone.rack.slotCount = 1; alone.rack.slots[0] = defaultSlot (t);
        const auto a = renderPatch (alone);
        for (int b = 1; b <= bands; ++b)
        {
            Patch p = alone; addSplitterChild (p.rack, b);
            const double rel = relDiff (a, renderPatch (p));
            if (! audible (rel)) { ++bandFail; std::printf ("  BAND SILENT: %s band %d (rel diff %.2e)\n", FX::kTypes[t].name, b, rel); }
        }
    }

    // A macro route into each modulation target of each module on main must be heard: macro 1 at 1 with the row against
    // macro 1 at 1 without it. The row moves the parameter 0.6 of its range toward the far end from the reference.
    int routes = 0, routesSilent = 0;
    const int macro1 = Cat::modSources::macro1;
    for (int t = 0; t < nTypes; ++t)
    {
        const auto ft = (FX::Type) t; const auto& ti = FX::kTypes[t];
        for (int pi = 0; pi < ti.numParams; ++pi)
        {
            const auto& sp = ti.params[pi];
            if (! sp.modTarget) continue;
            Patch p = stereoBasePatch(); setStatic (p, "macro1.value", 1.f);
            p.rack.slotCount = 1; auto& s = p.rack.slots[0]; s = defaultSlot (t);
            applyCtx (s, t, moduleCtx (ft), sp.key); applyCtx (s, t, paramCtx (ft, sp.key), sp.key);
            const Phrase ph = ft == FX::Type::hyper && std::string (sp.key) == "retrig" ? Phrase::TwoNotes : Phrase::Held;
            const auto a = renderPatch (p, ph);
            auto& row = p.rack.rows[p.rack.rowCount++];
            row.source = macro1; row.target = kNumParams + pi; row.amount = slotNorm (sp, s.p[pi]) < 0.5f ? 0.6f : -0.6f;
            const double rel = relDiff (a, renderPatch (p, ph));
            ++routes;
            if (! audible (rel)) { ++routesSilent; std::printf ("  ROUTE SILENT: macro 1 on %s.%s (reference %g) changes nothing (rel diff %.2e)\n", ti.name, sp.key, (double) s.p[pi], rel); }
        }
    }
    std::printf ("rack routes: %d macro routes into module parameters tested, %d silent\n", routes, routesSilent);

    const bool ok = silent + untestable + nondeterministic + busFail + bandFail + routesSilent == 0;
    std::printf ("rack sweep, main bus1 bus2: %d changes tested, %d silent, %d untestable; bus checks failed %d of %d; splitter band checks failed %d  %s\n",
        tested, silent, untestable, busFail, 2 * nTypes, bandFail, ok ? "PASS" : "FAIL");
    return ok ? 0 : 1;
}
