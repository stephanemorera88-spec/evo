// Offline render-and-measure test for the EVO core. No JUCE. Build and run:
//   clang++ -std=c++20 -O2 -I dsp dsp/test/render_test.cpp -o build/render_test && ./build/render_test
//
// Each case renders a held C2 (note 36) for one second, applies parameter writes
// that the language layer would produce, renders another second, and prints
// measurements. The expectation column states which measurement should move
// and which way. A case fails when it does not. These are measurements, not
// listening; the Standalone is still the final check.

#include "test_common.h"
#include <map>

struct Case { const char* name; std::function<void (Core&)> apply; const char* expect; std::function<bool (const Metrics&, const Metrics&)> check; };

// Built means audible. Every static parameter the schema marks built, and every built value of
// an enum or catalog, is rendered on a fresh note against a reference value; the test fails when the
// two renders are the same (relative difference under -60 dB). Noise restarts per note, so it compares too.
static void builtSweep (float sr, int block, int& pass, int& fail)
{
    Core c; c.prepare (sr, block);
    auto id = [] (const char* s) { return Core::indexOf (s); };
    auto setNow = [&] (int i, float v) { c.setParamTarget (i, v, 0.f); c.applyPending(); };
    const std::pair<const char*, float> setup[] = {
        { "oscA.rand", 0.f }, { "oscA.unison.count", 3.f }, { "oscB.unison.count", 3.f }, { "oscC.unison.count", 3.f },
        { "oscA.route", (float) E::oscA_route::filter1 }, { "oscB.route", (float) E::oscA_route::filter1 }, { "oscC.route", (float) E::oscC_route::filter1 },
        { "oscA.warp1.amount", 0.5f }, { "oscA.warp2.amount", 0.5f },
        { "oscB.warp1.amount", 0.5f }, { "oscB.warp2.amount", 0.5f },
        { "oscC.warp1.amount", 0.5f }, { "oscC.warp2.amount", 0.5f },
        { "filter1.on", 1.f }, { "filter1.cutoff", 3000.f }, { "filter1.res", 0.3f },
        { "filter2.on", 1.f }, { "filter2.cutoff", 8000.f }, { "filter2.res", 0.3f },
        { "env1.decay", 300.f }, { "env1.sustain", 0.5f }, { "env2.decay", 300.f }, { "env2.sustain", 0.5f },
        { "env3.decay", 300.f }, { "env3.sustain", 0.5f }, { "env4.decay", 300.f }, { "env4.sustain", 0.5f },
        { "lfo1.rate", 5.f }, { "lfo2.rate", 5.f }, { "lfo3.rate", 5.f }, { "lfo4.rate", 5.f },
        { "lfo5.rate", 5.f }, { "lfo6.rate", 5.f }, { "lfo7.rate", 5.f }, { "lfo8.rate", 5.f }, { "lfo9.rate", 5.f }, { "lfo10.rate", 5.f },
    };
    for (auto& [k, v] : setup) setNow (id (k), v);
    RackSpec r; // every built modulation source on a row (source indices follow catalogs.modSources)
    const std::pair<int, const char*> rows[] = { { 4, "filter1.cutoff" }, { 5, "oscA.wtPos" }, { 6, "oscB.level" }, { 7, "oscA.pan" },
        { 8, "oscA.fine" }, { 9, "oscB.fine" }, { 10, "filter1.res" }, { 11, "filter2.res" }, { 12, "oscB.wtPos" }, { 13, "oscB.pan" },
        { 1, "filter2.cutoff" }, { 2, "oscB.wtPos" }, { 3, "oscB.pan" },
        { 14, "oscA.level" }, { 15, "oscB.level" }, { 16, "sub.level" }, { 17, "filter1.res" }, { 18, "filter2.res" }, { 19, "oscA.fine" }, { 20, "oscB.fine" }, { 21, "master.level" } };
    for (auto& [src, tgt] : rows) r.rows[r.rowCount++] = { src, id (tgt), src == 1 ? -0.5f : 0.5f }; // env2 pulls filter 2 down from 8 kHz, so its shape is not lost at the 20 kHz ceiling
    c.publishRack (r);

    const int len1 = (int) (sr * 0.2f), len2 = (int) (sr * 0.1f), len = len1 + len2;
    std::vector<float> L ((size_t) len), R ((size_t) len);
    auto renderNote = [&] () {
        c.allNotesOff(); c.applyPending(); c.noteOn (48, 0.8f);
        for (int i = 0; i < len1; i += block) c.process (L.data() + i, R.data() + i, std::min (block, len1 - i));
        c.noteOff (48);
        for (int i = len1; i < len; i += block) c.process (L.data() + i, R.data() + i, std::min (block, len - i));
        std::vector<float> both (L); both.insert (both.end(), R.begin(), R.end()); return both;
    };
    int tested = 0, silent = 0, skipped = 0;
    for (int i = 0; i < kNumParams; ++i)
    {
        const ParamInfo& info = kParams[i];
        if (info.built == 0u || info.type >= 5) continue;
        const std::string pid = info.id;
        std::vector<std::pair<int, float>> ctx;
        if (pid == "oscA.warp1.amount") ctx.push_back ({ id ("oscA.warp1.mode"), (float) Cat::warpModes::fm });
        if (pid.rfind ("oscC.", 0) == 0 && pid != "oscC.on") { ctx.push_back ({ id ("oscC.on"), 1.f }); if (pid != "oscC.rand") ctx.push_back ({ id ("oscC.rand"), 0.f }); }
        if (pid.rfind ("mix.oscC.", 0) == 0) ctx.push_back ({ id ("oscC.on"), 1.f });
        if (pid.rfind ("mix.noise.", 0) == 0) ctx.push_back ({ id ("noise.on"), 1.f });
        if (pid.find (".warp1.amount") != std::string::npos && pid != "oscA.warp1.amount") { const std::string pfx = pid.substr (0, pid.find ('.')); ctx.push_back ({ id ((pfx + ".warp1.mode").c_str()), (float) Cat::warpModes::fm }); ctx.push_back ({ id ("oscC.on"), 1.f }); ctx.push_back ({ id ("oscB.semi"), 5.f }); ctx.push_back ({ id ("oscC.semi"), 9.f }); }
        if (pid.find (".warp2.amount") != std::string::npos) { const std::string pfx = pid.substr (0, pid.find ('.')); ctx.push_back ({ id ((pfx + ".warp2.mode").c_str()), (float) Cat::warpModes::fm }); ctx.push_back ({ id ("oscC.on"), 1.f }); ctx.push_back ({ id ("oscB.semi"), 5.f }); ctx.push_back ({ id ("oscC.semi"), 9.f }); }
        if (pid.find (".warp1.source") != std::string::npos || pid.find (".warp2.source") != std::string::npos)
        {
            const std::string pfx = pid.substr (0, pid.find (".source"));
            ctx.push_back ({ id ((pfx + ".mode").c_str()), (float) Cat::warpModes::fm });
            ctx.push_back ({ id ((pfx + ".amount").c_str()), 0.7f });
            ctx.push_back ({ id ("oscC.on"), 1.f }); ctx.push_back ({ id ("noise.on"), 1.f });
            ctx.push_back ({ id ("oscB.semi"), 5.f }); ctx.push_back ({ id ("oscC.semi"), 9.f });
        }
        if (pid.find (".warp1.mode") != std::string::npos || pid.find (".warp2.mode") != std::string::npos) { ctx.push_back ({ id ("oscC.on"), 1.f }); ctx.push_back ({ id ("oscB.semi"), 5.f }); ctx.push_back ({ id ("oscC.semi"), 9.f }); }
        if (pid.rfind ("lfo", 0) == 0 && pid.find (".rate") != std::string::npos) ctx.push_back ({ id ((pid.substr (0, pid.find ('.')) + ".sync").c_str()), 0.f });
        if (pid.rfind ("lfo", 0) == 0 && pid.find (".smooth") != std::string::npos) ctx.push_back ({ id ((pid.substr (0, pid.find ('.')) + ".shape").c_str()), (float) E::lfo1_shape::square });
        if (pid.rfind ("noise.", 0) == 0 && pid != "noise.on") ctx.push_back ({ id ("noise.on"), 1.f }); // noise restarts per note, so waveforms compare
        if (pid == "filter1.driveClean") ctx.push_back ({ id ("filter1.drive"), 0.7f });
        if (pid == "filter2.driveClean") ctx.push_back ({ id ("filter2.drive"), 0.7f });
        if (pid == "filter1.fat") { ctx.push_back ({ id ("filter1.type"), (float) Cat::filterTypes::ladder }); ctx.push_back ({ id ("filter1.res"), 0.6f }); }
        if (pid == "filter2.fat") { ctx.push_back ({ id ("filter2.type"), (float) Cat::filterTypes::ladder }); ctx.push_back ({ id ("filter2.res"), 0.6f }); }
        if (pid == "mix.filter1.route") { ctx.push_back ({ id ("filters.routing"), (float) E::filters_routing::parallel }); ctx.push_back ({ id ("mix.bus1.level"), 0.6f }); ctx.push_back ({ id ("mix.bus2.level"), 0.3f }); ctx.push_back ({ id ("mix.direct.level"), 0.15f }); }
        if (pid == "mix.filter2.route") { ctx.push_back ({ id ("filters.routing"), (float) E::filters_routing::parallel }); ctx.push_back ({ id ("oscB.route"), (float) E::oscB_route::filter2 }); ctx.push_back ({ id ("mix.bus1.level"), 0.6f }); ctx.push_back ({ id ("mix.bus2.level"), 0.3f }); ctx.push_back ({ id ("mix.direct.level"), 0.15f }); }
        if (pid == "mix.bus1.level") ctx.push_back ({ id ("mix.filter2.route"), (float) E::mix_filter2_route::bus1 });
        if (pid == "mix.bus2.level") ctx.push_back ({ id ("mix.filter2.route"), (float) E::mix_filter2_route::bus2 });
        if (pid == "mix.direct.level") ctx.push_back ({ id ("mix.filter2.route"), (float) E::mix_filter2_route::direct });
        if (pid.rfind ("env", 0) == 0 && pid.find (".bpm") != std::string::npos) ctx.push_back ({ id ((pid.substr (0, pid.find ('.')) + ".attack").c_str()), 150.f });
        if (pid.rfind ("env", 0) == 0 && pid.find (".invertLegato") != std::string::npos) { ctx.push_back ({ id ("voice.mode"), (float) E::voice_mode::legato }); ctx.push_back ({ id ((pid.substr (0, pid.find ('.')) + ".attack").c_str()), 120.f }); }
        if (pid == "voice.porta.always") ctx.push_back ({ id ("voice.porta.time"), 120.f });
        if (pid == "voice.porta.curve") { ctx.push_back ({ id ("voice.mode"), (float) E::voice_mode::mono }); ctx.push_back ({ id ("voice.porta.time"), 120.f }); }
        if (pid == "voice.mode") ctx.push_back ({ id ("env1.attack"), 80.f });
        if (pid == "analog.envCurve") ctx.push_back ({ id ("env1.attack"), 120.f });
        if (pid == "kb.key") ctx.push_back ({ id ("kb.scale"), (float) E::kb_scale::pentatonic_major });
        if (pid == "kb.swing") { ctx.push_back ({ id ("arp.on"), 1.f }); ctx.push_back ({ id ("arp.division"), (float) E::arp_division::_1_32 }); }
        if (pid.rfind ("arp.", 0) == 0)
        {
            if (pid != "arp.on") ctx.push_back ({ id ("arp.on"), 1.f });
            if (pid != "arp.division") ctx.push_back ({ id ("arp.division"), (float) E::arp_division::_1_32 });
            if (pid == "arp.transposeShift") ctx.push_back ({ id ("arp.range"), 2.f });
        }
        std::vector<std::pair<int, float>> saved; for (auto& [k, v] : ctx) { saved.push_back ({ k, c.shadowValue (k) }); setNow (k, v); }

        const float ref = c.shadowValue (i);
        std::vector<float> tries;
        if (info.type == 3 || info.type == 4) { for (int k = 0; k <= (int) info.max; ++k) if ((info.built >> k) & 1u && k != (int) ref) tries.push_back ((float) k); }
        else if (info.type == 2) tries.push_back (ref > 0.5f ? 0.f : 1.f);
        else if (pid == "voice.poly") tries.push_back (1.f);
        else { const float t = normOf (info, ref); float v = denormOf (info, t < 0.5f ? 0.85f : 0.15f); if (info.type == 1) v = std::round (v); if (v == ref) v = ref + 1.f; tries.push_back (v); }
        if (tries.empty()) { ++skipped; for (auto& [k, v] : saved) setNow (k, v); continue; }
        auto renderVoicePhrase = [&] () {
            c.allNotesOff(); c.applyPending();
            const bool detached = pid == "voice.porta.always";
            c.noteOn (48, 0.8f);
            const int seg = len1 / 2;
            for (int j = 0; j < seg; j += block) c.process (L.data() + j, R.data() + j, std::min (block, seg - j));
            if (detached) c.noteOff (48);
            c.noteOn (60, 0.8f);
            for (int j = seg; j < len1; j += block) c.process (L.data() + j, R.data() + j, std::min (block, len1 - j));
            c.noteOff (48); c.noteOff (60);
            for (int j = len1; j < len; j += block) c.process (L.data() + j, R.data() + j, std::min (block, len - j));
            std::vector<float> both (L); both.insert (both.end(), R.begin(), R.end()); return both;
        };
        auto renderKbScalePhrase = [&] () {
            c.allNotesOff(); c.applyPending();
            if (pid == "kb.key")
            {
                // C3, D3, E3, G3 all belong to C pentatonic major; every other key (1..11) quantizes at least one of them.
                const int notes[4] = { 48, 50, 52, 55 };
                const int seg = len1 / 4;
                for (int q = 0; q < 4; ++q)
                {
                    c.noteOn (notes[q], 0.8f);
                    for (int j = q * seg; j < (q + 1) * seg; j += block) c.process (L.data() + j, R.data() + j, std::min (block, (q + 1) * seg - j));
                    c.noteOff (notes[q]);
                }
                for (int j = len1; j < len; j += block) c.process (L.data() + j, R.data() + j, std::min (block, len - j));
                std::vector<float> both (L); both.insert (both.end(), R.begin(), R.end()); return both;
            }
            const int seg = len1 / 2;
            c.noteOn (49, 0.8f); // C#3 (outside C major / C natural minor)
            for (int j = 0; j < seg; j += block) c.process (L.data() + j, R.data() + j, std::min (block, seg - j));
            c.noteOff (49); c.noteOn (54, 0.8f); // F#3 (outside C phrygian too)
            for (int j = seg; j < len1; j += block) c.process (L.data() + j, R.data() + j, std::min (block, len1 - j));
            c.noteOff (54);
            for (int j = len1; j < len; j += block) c.process (L.data() + j, R.data() + j, std::min (block, len - j));
            std::vector<float> both (L); both.insert (both.end(), R.begin(), R.end()); return both;
        };
        auto renderArpPhrase = [&] () {
            c.allNotesOff(); c.applyPending();
            const int arpLen = (int) (sr * 0.45f);
            std::vector<float> aL ((size_t) arpLen), aR ((size_t) arpLen);
            c.noteOn (52, 0.8f); c.noteOn (48, 0.8f); c.noteOn (55, 0.8f); // unsorted 3-note chord
            const int relAt = pid == "arp.latch" ? (int) (sr * 0.10f) : (int) (sr * 0.40f);
            for (int j = 0; j < relAt; j += block) c.process (aL.data() + j, aR.data() + j, std::min (block, relAt - j));
            c.noteOff (52); c.noteOff (48); c.noteOff (55);
            for (int j = relAt; j < arpLen; j += block) c.process (aL.data() + j, aR.data() + j, std::min (block, arpLen - j));
            std::vector<float> both (aL); both.insert (both.end(), aR.begin(), aR.end()); return both;
        };
        const bool isVoiceParam = pid.rfind ("voice.", 0) == 0 || (pid.rfind ("env", 0) == 0 && pid.find (".invertLegato") != std::string::npos);
        const bool isKbScaleParam = pid == "kb.key" || pid == "kb.scale";
        const bool isArpParam = pid.rfind ("arp.", 0) == 0 || pid == "kb.swing";
        auto renderActive = [&] () {
            if (isVoiceParam) return renderVoicePhrase();
            if (isKbScaleParam) return renderKbScalePhrase();
            if (isArpParam) return renderArpPhrase();
            return renderNote();
        };
        const auto a = renderActive();
        for (float v : tries)
        {
            setNow (i, v); const auto b = renderActive(); setNow (i, ref);
            double d = 0, e = 1e-12; for (size_t k = 0; k < a.size(); ++k) { d += ((double) a[k] - b[k]) * ((double) a[k] - b[k]); e += (double) a[k] * a[k]; }
            const double rel = std::sqrt (d / e);
            const bool changed = rel > 1e-3;
            ++tested; if (! changed) { ++silent; std::printf ("  SILENT: %s = %g (reference %g) changes nothing (rel diff %.2e)\n", info.id, (double) v, (double) ref, rel); }
        }
        for (auto& [k, v] : saved) setNow (k, v);
    }
    const bool ok = silent == 0;
    std::printf ("%-60s %d changes tested, %d silent, %d skipped (no other built value)  %s\n", "built means audible: every built parameter and value", tested, silent, skipped, ok ? "PASS" : "FAIL");
    ok ? ++pass : ++fail;
}

// Accepted routes are heard. Every built modulation target gets a row from a global source (an LFO), and
// a row from velocity, a per-voice source. The validator accepts the velocity row only when the generated
// modPerVoice flag is set; an accepted row that renders the same as no row fails, and so does a refused row
// that changes the sound (the flag would then be refusing something the engine does). Every per-voice source
// is also sampled on Filter 1 cutoff, and the LFOs and Macro 1 on Oscillator A level.
static Patch modContext (const std::string& tgt, int src)
{
    Patch p;
    const std::pair<const char*, float> base[] = {
        { "oscA.rand", 0.f }, { "oscB.rand", 0.f }, { "oscA.unison.count", 3.f }, { "oscB.unison.count", 3.f }, { "oscC.unison.count", 3.f },
        { "oscA.route", (float) E::oscA_route::filter1 }, { "oscB.route", (float) E::oscB_route::filter1 },
        { "filter1.on", 1.f }, { "filter1.cutoff", 3000.f }, { "filter1.res", 0.3f },
        { "filter2.on", 1.f }, { "filter2.cutoff", 8000.f }, { "filter2.res", 0.3f },
        { "env1.attack", 30.f }, { "env1.decay", 300.f }, { "env1.sustain", 0.5f },
        { "macro1.value", 0.7f },
    };
    for (auto& [k, v] : base) setStatic (p, k, v);
    for (int l = 1; l <= 10; ++l) { setStatic (p, "lfo" + std::to_string (l) + ".sync", 0.f); setStatic (p, "lfo" + std::to_string (l) + ".rate", 5.f + (float) l); }
    const std::string pfx = tgt.substr (0, tgt.find ('.'));
    if (pfx == "oscC" || tgt.rfind ("mix.oscC.", 0) == 0 || src == Cat::modSources::oscC) { setStatic (p, "oscC.on", 1.f); setStatic (p, "oscC.rand", 0.f); setStatic (p, "oscC.route", (float) E::oscC_route::filter1); }
    if (pfx == "noise" || tgt.rfind ("mix.noise.", 0) == 0) setStatic (p, "noise.on", 1.f);
    if (tgt.find (".warp1.amount") != std::string::npos) { setStatic (p, pfx + ".warp1.mode", (float) Cat::warpModes::fm); setStatic (p, "oscC.on", 1.f); setStatic (p, "oscB.semi", 5.f); }
    if (tgt.find (".warp2.amount") != std::string::npos) { setStatic (p, pfx + ".warp2.mode", (float) Cat::warpModes::fm); setStatic (p, "oscC.on", 1.f); setStatic (p, "oscB.semi", 5.f); }
    if (tgt == "filter1.fat" || tgt == "filter2.fat") { setStatic (p, pfx + ".type", (float) Cat::filterTypes::ladder); setStatic (p, pfx + ".res", 0.6f); }
    if (tgt == "mix.bus1.level") { setStatic (p, "mix.filter2.route", (float) E::mix_filter2_route::bus1); }
    if (tgt == "mix.bus2.level") { setStatic (p, "mix.filter2.route", (float) E::mix_filter2_route::bus2); }
    if (tgt == "mix.direct.level") { setStatic (p, "mix.filter2.route", (float) E::mix_filter2_route::direct); }
    if (tgt == "analog.envCurve") setStatic (p, "env1.attack", 120.f);
    if (tgt.rfind ("env", 0) == 0) setStatic (p, pfx + ".sustain", 0.5f);
    if (tgt.rfind ("lfo", 0) == 0 && tgt.find (".smooth") != std::string::npos) setStatic (p, pfx + ".shape", (float) E::lfo1_shape::square);
    // An envelope or LFO under test drives something, so its own timing is heard.
    if (tgt.rfind ("env", 0) == 0 && pfx != "env1") p.rack.rows[p.rack.rowCount++] = { Cat::modSources::env1 + (pfx[3] - '1'), pid ("filter1.cutoff"), -0.6f };
    if (tgt.rfind ("lfo", 0) == 0) p.rack.rows[p.rack.rowCount++] = { Cat::modSources::lfo1 + std::stoi (pfx.substr (3)) - 1, pid ("filter1.cutoff"), 0.6f };
    return p;
}

static void modRouteSweep (int& pass, int& fail)
{
    RenderOpts o; o.heldSec = 0.3f; o.tailSec = 0.3f;
    int accepted = 0, silentAccepted = 0, refused = 0, audibleRefused = 0;
    std::map<std::string, std::vector<float>> refs;
    auto tryRoute = [&] (const std::string& tgt, int src) {
        const int ti = pid (tgt);
        const bool acceptedByValidator = ! kModSourcePerVoice[src] || kParams[ti].modPerVoice;
        Patch p = modContext (tgt, src);
        const std::string key = tgt + (src == Cat::modSources::oscC ? "+oscC" : "");
        if (refs.find (key) == refs.end()) refs[key] = renderPatch (p, Phrase::Held, o);
        const auto& a = refs[key];
        const float defNorm = normOf (kParams[ti], kParams[ti].def);
        p.rack.rows[p.rack.rowCount++] = { src, ti, defNorm > 0.5f ? -0.5f : 0.5f };
        const double rel = relDiff (a, renderPatch (p, Phrase::Held, o));
        if (acceptedByValidator)
        {
            ++accepted;
            if (! audible (rel)) { ++silentAccepted; std::printf ("  SILENT ROUTE: source %d into %s is accepted but changes nothing (rel diff %.2e)\n", src, tgt.c_str(), rel); }
        }
        else
        {
            ++refused;
            if (audible (rel)) { ++audibleRefused; std::printf ("  REFUSED BUT HEARD: source %d into %s is refused but changes the sound (rel diff %.2e)\n", src, tgt.c_str(), rel); }
        }
    };
    for (int i = 0; i < kNumParams; ++i)
    {
        if (! kParams[i].modTarget) continue;
        const std::string tgt = kParams[i].id;
        tryRoute (tgt, tgt.rfind ("lfo1.", 0) == 0 ? Cat::modSources::lfo2 : Cat::modSources::lfo1);
        tryRoute (tgt, Cat::modSources::velocity);
    }
    for (int src = 0; src < kNumModSources; ++src) if (kModSourcePerVoice[src]) tryRoute ("filter1.cutoff", src);
    for (int src = Cat::modSources::lfo1; src <= Cat::modSources::lfo10; ++src) tryRoute ("oscA.level", src);
    tryRoute ("oscA.level", Cat::modSources::macro1);
    const bool ok = silentAccepted == 0 && audibleRefused == 0 && refused > 0;
    std::printf ("%-60s %d accepted (%d silent), %d refused (%d heard)  %s\n", "accepted modulation routes are heard, refused ones are not", accepted, silentAccepted, refused, audibleRefused, ok ? "PASS" : "FAIL");
    ok ? ++pass : ++fail;
}

// Compare against the same samples of an untouched held note. Comparing adjacent
// windows would count free-running LFOs and oscillator drift as successful edits.
static void heldEdits (int& pass, int& fail)
{
    for (int mode : { E::voice_mode::mono, E::voice_mode::poly })
    {
        Patch patch;
        patch.statics = { { "voice.mode", (float) mode }, { "oscA.route", (float) E::oscA_route::filter1 },
                          { "oscB.route", (float) E::oscB_route::filter1 }, { "filter1.on", 1.f },
                          { "filter1.cutoff", 915.f }, { "lfo1.sync", 0.f }, { "lfo1.rate", 1.2f } };
        auto& slot = patch.rack.slots[patch.rack.slotCount++];
        slot.type = (int) FX::Type::distortion;
        for (int i = 0; i < FX::kTypes[slot.type].numParams; ++i) slot.p[i] = FX::kTypes[slot.type].params[i].def;
        slot.p[FX::distortion::drive] = 0.18f;
        slot.p[FX::distortion::mix] = 0.42f;
        patch.rack.rows[patch.rack.rowCount++] = { Cat::modSources::lfo1, pid ("filter1.cutoff"), 0.28f };
        patch.rack.rows[patch.rack.rowCount++] = { Cat::modSources::macro1, pid ("oscA.level"), -0.5f };

        auto render = [&] (auto edit) {
            auto core = makeCore (patch, {});
            std::vector<float> l (24000), r (24000);
            core->noteOn (48, 0.8f);
            core->process (l.data(), r.data(), 24000);
            edit (*core);
            core->process (l.data(), r.data(), 24000);
            const bool held = core->previewBusy() && core->getFeatures().voices == 1;
            return std::pair { std::move (l), held };
        };
        const auto [reference, initialHeld] = render ([] (Core&) {});
        auto check = [&] (const char* label, auto edit) {
            const auto [edited, held] = render (edit);
            const double diff = relDiff (reference, edited);
            const bool ok = initialHeld && held && rmsOf (reference) > 1.e-4 && rmsOf (edited) > 1.e-4 && audible (diff);
            std::printf ("held %s %-22s relative difference %.5f %s\n",
                         mode == E::voice_mode::mono ? "mono" : "poly", label, diff, ok ? "PASS" : "FAIL");
            ok ? ++pass : ++fail;
        };
        const std::pair<const char*, float> edits[] = {
            { "oscA.wavetable", (float) Cat::wavetables::brass }, { "oscA.wtPos", 0.1f },
            { "filter1.cutoff", 400.f }, { "env1.sustain", 0.35f }, { "lfo1.rate", 4.f },
            { "macro1.value", 0.8f }, { "master.level", 0.5f },
            { "analog.warmth", 0.9f }, { "analog.drift", 0.85f }
        };
        for (auto [id, value] : edits)
            check (id, [&] (Core& c) { c.setParamTarget (pid (id), value, 18.f); });
        check ("drive", [] (Core& c) {
            c.setParamTarget (Core::slotParamIndex (0, FX::distortion::drive), 0.33f);
        });
        check ("matrix depth", [&] (Core& c) {
            auto rack = patch.rack;
            rack.rows[0].amount = 0.38f;
            c.publishRack (rack);
        });
    }

    // Sustained analog drift wander: after 4 seconds of hold, high drift (> 0.15) maintains active
    // multi-cent VCO wander instead of decaying toward zero, while default 0.15 stays subtle.
    {
        auto measureTailDriftRms = [] (float driftVal) {
            evo::AnalogDrift d;
            d.seedForVoice (0);
            constexpr float sr = 48000.f;
            constexpr int sub = 32;
            const int warmupSteps = (int) ((4.0f * sr) / sub);
            const int measureSteps = (int) ((4.0f * sr) / sub);
            for (int i = 0; i < warmupSteps; ++i) (void) d.stepCents (driftVal, sub, sr);
            double sum = 0.0, sumSq = 0.0;
            for (int i = 0; i < measureSteps; ++i)
            {
                const double c = d.stepCents (driftVal, sub, sr);
                sum += c;
                sumSq += c * c;
            }
            const double mean = sum / measureSteps;
            const double var = std::max (0.0, sumSq / measureSteps - mean * mean);
            return std::sqrt (var);
        };
        const double rmsDefault = measureTailDriftRms (0.15f);
        const double rmsHigh = measureTailDriftRms (0.90f);
        const bool driftOk = rmsDefault < 0.5 && rmsHigh > 3.0;
        std::printf ("%-60s def %.3fc high %.3fc  %s\n",
                     "sustained held-note analog drift maintains wander above 0.15",
                     rmsDefault, rmsHigh, driftOk ? "PASS" : "FAIL");
        driftOk ? ++pass : ++fail;
    }
}

int main()
{
    const float sr = 48000.f; const int block = 256;
    std::vector<Case> cases = {
        { "baseline saw, A and B, sub on", [] (Core&) {}, "lowest strong peak is the sub at about 32.7 Hz (C2 played, sub one octave down)", [] (const Metrics&, const Metrics& b) { return b.pitchHz > 30.f && b.pitchHz < 36.f; } },
        { "add distortion (tube, drive 0.35) ... via rack", [] (Core& c) { RackSpec r; r.slotCount = 1; r.slots[0].type = (int) FX::Type::distortion; for (int p = 0; p < FX::kTypes[0].numParams; ++p) r.slots[0].p[p] = FX::kTypes[0].params[p].def; r.slots[0].p[FX::distortion::drive] = 0.35f; c.publishRack (r); }, "centroid or high ratio up", [] (const Metrics& a, const Metrics& b) { return b.highRatio > a.highRatio * 1.1f || b.centroidHz > a.centroidHz * 1.05f; } },
        { "FM from B at 0.3 on A", [] (Core& c) { set (c, "oscA.warp1.mode", (float) Cat::warpModes::fm); set (c, "oscA.warp1.source", (float) E::oscA_warp1_source::oscB); set (c, "oscA.warp1.amount", 0.3f); }, "B is an octave above A so the sidebands are harmonic: expect centroid up", [] (const Metrics& a, const Metrics& b) { return b.centroidHz > a.centroidHz * 1.08f; } },
        { "FM off again", [] (Core& c) { set (c, "oscA.warp1.mode", (float) Cat::warpModes::off); }, "centroid back down", [] (const Metrics& a, const Metrics& b) { return b.centroidHz < a.centroidHz; } },
        { "add a low-pass filter (filter1 lp_12 2 kHz, A and B routed)", [] (Core& c) { set (c, "filter1.on", 1); set (c, "filter1.type", (float) Cat::filterTypes::lp_12); set (c, "filter1.cutoff", 2000.f); set (c, "oscA.route", (float) E::oscA_route::filter1); set (c, "oscB.route", (float) E::oscA_route::filter1); }, "centroid down", [] (const Metrics& a, const Metrics& b) { return b.centroidHz < a.centroidHz * 0.8f; } },
        { "cutoff to 800 Hz", [] (Core& c) { set (c, "filter1.cutoff", 800.f); }, "centroid down again", [] (const Metrics& a, const Metrics& b) { return b.centroidHz < a.centroidHz * 0.85f; } },
        { "route A and B direct (filter 1 stays on at 800 Hz)", [] (Core& c) { set (c, "oscA.route", (float) E::oscA_route::direct); set (c, "oscB.route", (float) E::oscA_route::direct); }, "the filter no longer touches them: centroid up", [] (const Metrics& a, const Metrics& b) { return b.centroidHz > a.centroidHz * 1.3f; } },
        { "route A and B back to filter 1", [] (Core& c) { set (c, "oscA.route", (float) E::oscA_route::filter1); set (c, "oscB.route", (float) E::oscA_route::filter1); }, "filtered again: centroid down", [] (const Metrics& a, const Metrics& b) { return b.centroidHz < a.centroidHz * 0.8f; } },
        { "env1 sustain to 0.2 while the note is held", [] (Core& c) { set (c, "env1.sustain", 0.2f); }, "the held note gets quieter (envelopes are live)", [] (const Metrics& a, const Metrics& b) { return b.rms < a.rms * 0.6f; } },
        { "env1 sustain back to 1", [] (Core& c) { set (c, "env1.sustain", 1.f); }, "louder again", [] (const Metrics& a, const Metrics& b) { return b.rms > a.rms * 1.5f; } },
        { "up 7 semitones (A and B)", [] (Core& c) { set (c, "oscA.semi", 7.f); set (c, "oscB.semi", 7.f); }, "pitch about 98 Hz (G2); sub stays, so lowest peak may stay at 65", [] (const Metrics& a, const Metrics& b) { return b.centroidHz > a.centroidHz * 1.15f; } },
        { "B down an octave", [] (Core& c) { set (c, "oscB.oct", -1.f); }, "spectrum changes measurably (centroid direction depends on partial phases, see 11/06 log)", [] (const Metrics& a, const Metrics& b) { return std::abs (b.centroidHz - a.centroidHz) > 5.f || std::abs (b.lowMidDb - a.lowMidDb) > 1.f; } },
        { "saw to square on A (wtPos 1.0)", [] (Core& c) { set (c, "oscA.wtPos", 1.f); }, "even harmonics drop: centroid changes", [] (const Metrics& a, const Metrics& b) { return std::abs (b.centroidHz - a.centroidHz) > 5.f; } },
        { "unison on A to 7 voices, width 0.8", [] (Core& c) { set (c, "oscA.unison.count", 7.f); set (c, "oscA.unison.detune", 0.25f); set (c, "oscA.unison.width", 0.8f); }, "stereo width up", [] (const Metrics& a, const Metrics& b) { return b.width > a.width + 0.02f; } },
        { "sub hard right (sub.pan 1)", [] (Core& c) { set (c, "sub.pan", 1.f); }, "sub leaves the left channel: width up", [] (const Metrics& a, const Metrics& b) { return b.width > a.width + 0.05f; } },
        { "sub back to centre", [] (Core& c) { set (c, "sub.pan", 0.f); }, "width back down", [] (const Metrics& a, const Metrics& b) { return b.width < a.width - 0.05f; } },
        { "turn off the sub", [] (Core& c) { set (c, "sub.on", 0.f); }, "rms down", [] (const Metrics& a, const Metrics& b) { return b.rms < a.rms; } },
        { "plate reverb 30 percent (appended after distortion)", [] (Core& c) { RackSpec r = c.rackSpec(); auto& s = r.slots[r.slotCount++]; s.type = (int) FX::Type::reverb; for (int p = 0; p < FX::kTypes[(int) FX::Type::reverb].numParams; ++p) s.p[p] = FX::kTypes[(int) FX::Type::reverb].params[p].def; s.p[FX::reverb::mix] = 0.3f; c.publishRack (r); }, "something measurable changes (the real check is the tail test below: a static tone and its reverb comb-filter each other)", [] (const Metrics& a, const Metrics& b) { return std::abs (b.rms - a.rms) > a.rms * 0.03f || std::abs (b.width - a.width) > 0.03f || std::abs (b.centroidHz - a.centroidHz) > 5.f; } },
        { "lfo1 to filter1 cutoff 0.5 (matrix row)", [] (Core& c) { RackSpec r = c.rackSpec(); r.rows[r.rowCount++] = { 4, Core::indexOf ("filter1.cutoff"), 0.5f }; c.publishRack (r); set (c, "lfo1.sync", 0.f); set (c, "lfo1.rate", 2.f); }, "rendered without blowing up", [] (const Metrics&, const Metrics& b) { return b.rms > 0.001f && b.rms < 1.f; } },
        { "multiband compressor appended, threshold -30, ratio 4", [] (Core& c) { RackSpec r = c.rackSpec(); auto& s = r.slots[r.slotCount++]; const int t = (int) FX::Type::compressor; s.type = t; for (int p = 0; p < FX::kTypes[t].numParams; ++p) s.p[p] = FX::kTypes[t].params[p].def; s.p[FX::compressor::multiband] = 1.f; s.p[FX::compressor::threshold] = -30.f; s.p[FX::compressor::ratio] = 4.f; c.publishRack (r); }, "quiet highs lifted (high ratio up) and loudness held within 6 dB by auto makeup", [] (const Metrics& a, const Metrics& b) { return b.highRatio > a.highRatio * 1.15f && b.rms > a.rms * 0.5f && b.rms < a.rms * 2.f; } },
        { "master level to 0.4 (louder/quieter path)", [] (Core& c) { set (c, "master.level", 0.4f); }, "rms halves", [] (const Metrics& a, const Metrics& b) { return b.rms < a.rms * 0.6f; } },
    };

    Core core; core.prepare (sr, block);
    std::vector<float> L ((size_t) sr), R ((size_t) sr);
    auto render = [&] () { for (int i = 0; i < (int) sr; i += block) { const int n = std::min (block, (int) sr - i); core.process (L.data() + i, R.data() + i, n); } return measure (L, R, sr); };

    core.noteOn (36, 0.8f);
    Metrics prev = render(); // settle
    int pass = 0, fail = 0;
    heldEdits (pass, fail);
    std::printf ("%-60s %8s %9s %8s %7s %8s %7s %8s  %s\n", "case", "rms", "centroid", "pitch", "high", "lowMid", "width", "sideb", "verdict");
    for (auto& cs : cases)
    {
        cs.apply (core);
        render(); // one second to settle ramps and tails
        const Metrics m = render();
        const bool ok = cs.check (prev, m);
        std::printf ("%-60s %8.4f %9.1f %8.1f %7.3f %8.2f %7.3f %8.3f  %s (%s)\n", cs.name, m.rms, m.centroidHz, m.pitchHz, m.highRatio, m.lowMidDb, m.width, m.sidebands, ok ? "PASS" : "FAIL", cs.expect);
        ok ? ++pass : ++fail; prev = m;
    }
    const Features f = core.getFeatures();
    std::printf ("\nfeatures: rms %.3f peak %.3f voices %d lowMidRatio %.1f dB crest %.1f dB corrLow %.2f brightness %.2f drive %.2f cutoffNorm %.2f width %.2f edge %.2f\n", f.rms, f.peak, f.voices, f.lowMidRatioDb, f.crest, f.correlationLow, f.brightness, f.drive, f.cutoffNorm, f.widthNorm, f.edge);
    // Reverb tail: release a note and compare the energy 300 to 500 ms after release, with and without a 30 percent plate.
    auto tail = [&] (bool withReverb) {
        Core t; t.prepare (sr, block);
        if (withReverb) { RackSpec r; r.slotCount = 1; auto& s = r.slots[0]; const int ty = (int) FX::Type::reverb; s.type = ty; for (int q = 0; q < FX::kTypes[ty].numParams; ++q) s.p[q] = FX::kTypes[ty].params[q].def; s.p[FX::reverb::mix] = 0.3f; t.publishRack (r); }
        std::vector<float> a ((size_t) (sr * 0.5f)), b2 ((size_t) (sr * 0.5f));
        t.noteOn (48, 0.8f);
        for (int i = 0; i < (int) a.size(); i += block) t.process (a.data() + i, b2.data() + i, std::min (block, (int) a.size() - i));
        t.noteOff (48);
        double e = 0; int cnt = 0;
        for (int i = 0; i < (int) a.size(); i += block) { const int n = std::min (block, (int) a.size() - i); t.process (a.data() + i, b2.data() + i, n); if (i >= (int) (sr * 0.3f)) for (int k = 0; k < n; ++k) { e += (double) a[(size_t) (i + k)] * a[(size_t) (i + k)]; ++cnt; } }
        return (float) std::sqrt (e / std::max (1, cnt));
    };
    const float dryTail = tail (false), wetTail = tail (true); const bool tailOk = wetTail > 3.f * dryTail + 1e-6f;
    std::printf ("%-60s dry %.6f wet %.6f  %s (a reverb leaves a tail at least 3x the dry release)\n", "reverb tail 300-500 ms after note-off", dryTail, wetTail, tailOk ? "PASS" : "FAIL");
    tailOk ? ++pass : ++fail;
    builtSweep (sr, block, pass, fail);

    // Cascaded 4-pole, nonlinear ladder and 3-band vocal formant filters.
    {
        auto renderFilter = [&] (int filterType, float cutoff, float res, float drive) {
            Core c; c.prepare (sr, block);
            set (c, "oscA.rand", 0.f); set (c, "oscB.on", 0.f); set (c, "sub.on", 0.f);
            set (c, "oscA.route", (float) E::oscA_route::filter1);
            set (c, "filter1.on", 1.f); set (c, "filter1.type", (float) filterType);
            set (c, "filter1.cutoff", cutoff); set (c, "filter1.res", res); set (c, "filter1.drive", drive);
            c.applyPending(); c.noteOn (48, 0.8f); // C3 sawtooth
            std::vector<float> a ((size_t) sr), b2 ((size_t) sr);
            for (int i = 0; i < (int) sr; i += block) c.process (a.data() + i, b2.data() + i, std::min (block, (int) sr - i));
            return std::pair { a, measure (a, b2, sr) };
        };
        auto relDiff = [] (const std::vector<float>& x, const std::vector<float>& y) {
            double d = 0, e = 1e-12;
            for (size_t i = 0; i < x.size(); ++i) { const double q = (double) x[i] - y[i]; d += q * q; e += (double) x[i] * x[i]; }
            return std::sqrt (d / e);
        };
        auto [wLp12, mLp12] = renderFilter (Cat::filterTypes::lp_12, 600.f, 0.2f, 0.f);
        auto [wLp24, mLp24] = renderFilter (Cat::filterTypes::lp_24, 600.f, 0.2f, 0.f);
        auto [wLad, mLad]   = renderFilter (Cat::filterTypes::ladder, 600.f, 0.85f, 0.4f);
        auto [wLp24R, mLp24R] = renderFilter (Cat::filterTypes::lp_24, 600.f, 0.85f, 0.4f);
        auto [wBp, mBp]     = renderFilter (Cat::filterTypes::bp_12, 1000.f, 0.4f, 0.f);
        auto [wFmt, mFmt]   = renderFilter (Cat::filterTypes::formant, 1000.f, 0.4f, 0.f);

        const bool lp24Steeper = mLp24.highRatio < mLp12.highRatio * 0.65f && mLp24.rms > mLp12.rms * 0.55f;
        std::printf ("%-60s lp12 high %.4f rms %.4f | lp24 high %.4f rms %.4f  %s\n",
            "4-pole lp_24 steeper than lp_12 without level collapse", mLp12.highRatio, mLp12.rms, mLp24.highRatio, mLp24.rms, lp24Steeper ? "PASS" : "FAIL");
        lp24Steeper ? ++pass : ++fail;

        const double ladDiff = relDiff (wLp24R, wLad);
        const bool ladOk = ladDiff > 0.08 && std::isfinite (mLad.rms) && mLad.rms > 0.01f && mLad.rms < 2.f;
        std::printf ("%-60s diff %.4f rms %.4f  %s\n", "ladder distinct from lp_24 and stable at high res", ladDiff, mLad.rms, ladOk ? "PASS" : "FAIL");
        ladOk ? ++pass : ++fail;

        const double fmtDiff = relDiff (wBp, wFmt);
        const bool fmtOk = fmtDiff > 0.15 && mFmt.rms > 0.01f;
        std::printf ("%-60s diff %.4f rms %.4f  %s\n", "formant distinct multi-band vocal filter vs bp_12", fmtDiff, mFmt.rms, fmtOk ? "PASS" : "FAIL");
        fmtOk ? ++pass : ++fail;
    }

    // FX parameter smoothing independent of buffer size, and stereo decorrelation of the reverb.
    {
        auto rampAtBlock = [&] (int blk) {
            Core c; c.prepare (sr, blk);
            set (c, "oscA.rand", 0.f); set (c, "oscB.on", 0.f); set (c, "sub.on", 0.f);
            RackSpec r; r.slotCount = 1; auto& s = r.slots[0]; s.type = (int) FX::Type::distortion;
            for (int p = 0; p < FX::kTypes[0].numParams; ++p) s.p[p] = FX::kTypes[0].params[p].def;
            s.p[FX::distortion::drive] = 0.0f; c.publishRack (r);
            c.applyPending(); c.noteOn (48, 0.8f);
            // Settle 20 ms
            const int nSettle = (int) (sr * 0.02f);
            std::vector<float> l ((size_t) nSettle), r2 ((size_t) nSettle);
            for (int i = 0; i < nSettle; i += blk) c.process (l.data() + i, r2.data() + i, std::min (blk, nSettle - i));
            // Jump drive to 1.0 and measure RMS over the next 20 ms
            c.setParamTarget (Core::slotParamIndex (0, FX::distortion::drive), 1.0f, 0.f);
            const int nWin = (int) (sr * 0.02f);
            std::vector<float> a ((size_t) nWin), b ((size_t) nWin);
            for (int i = 0; i < nWin; i += blk) c.process (a.data() + i, b.data() + i, std::min (blk, nWin - i));
            double e = 0; for (float x : a) e += (double) x * x;
            return (float) std::sqrt (e / (double) a.size());
        };
        const float rms64 = rampAtBlock (64), rms512 = rampAtBlock (512);
        const float ratio = rms64 > 1e-6f ? std::abs (rms64 - rms512) / rms64 : 1.f;
        const bool smoothOk = ratio < 0.08f;
        std::printf ("%-60s blk64 %.4f blk512 %.4f relDiff %.3f  %s\n", "FX slot smoothing independent of host block size", rms64, rms512, ratio, smoothOk ? "PASS" : "FAIL");
        smoothOk ? ++pass : ++fail;

        // Stereo decorrelation of reverb on a pure mono center input (C3 sine with hall reverb 50 percent).
        Core rv; rv.prepare (sr, block);
        set (rv, "oscA.wtPos", 0.f); set (rv, "oscB.on", 0.f); set (rv, "sub.on", 0.f);
        RackSpec rr; rr.slotCount = 1; auto& rs = rr.slots[0]; const int rty = (int) FX::Type::reverb;
        rs.type = rty; for (int p = 0; p < FX::kTypes[rty].numParams; ++p) rs.p[p] = FX::kTypes[rty].params[p].def;
        rs.p[FX::reverb::mode] = (float) FX::reverb_mode::hall; rs.p[FX::reverb::mix] = 0.5f; rs.p[FX::reverb::width] = 1.f;
        rv.publishRack (rr); rv.applyPending(); rv.noteOn (48, 0.8f);
        std::vector<float> rl ((size_t) sr), rr2 ((size_t) sr);
        for (int i = 0; i < (int) sr; i += block) rv.process (rl.data() + i, rr2.data() + i, std::min (block, (int) sr - i));
        const Metrics rm = measure (rl, rr2, sr);
        const bool rvStereoOk = rm.width > 0.12f;
        std::printf ("%-60s width %.4f rms %.4f  %s\n", "reverb creates stereo width on mono input", rm.width, rm.rms, rvStereoOk ? "PASS" : "FAIL");
        rvStereoOk ? ++pass : ++fail;
    }

    // Voicing (mono, legato, portamento) and MIDI expression (sustain pedal, pitch bend, mod wheel).
    {
        // Mono + portamento glide
        Core mc; mc.prepare (sr, block);
        set (mc, "oscA.wtPos", 0.f); set (mc, "oscB.on", 0.f); set (mc, "sub.on", 0.f);
        set (mc, "voice.mode", (float) E::voice_mode::mono);
        set (mc, "voice.porta.time", 150.f);
        mc.applyPending();
        mc.noteOn (48, 0.8f); // C3 ~ 130.8 Hz
        std::vector<float> ml ((size_t) (sr * 0.1f)), mr ((size_t) (sr * 0.1f));
        for (int i = 0; i < (int) ml.size(); i += block) mc.process (ml.data() + i, mr.data() + i, std::min (block, (int) ml.size() - i));
        mc.noteOn (60, 0.8f); // C4 ~ 261.6 Hz while C3 is held -> should stay 1 voice and glide mid-way
        std::vector<float> gl ((size_t) (sr * 0.05f)), gr ((size_t) (sr * 0.05f));
        for (int i = 0; i < (int) gl.size(); i += block) mc.process (gl.data() + i, gr.data() + i, std::min (block, (int) gl.size() - i));
        const int monoVoices = mc.getFeatures().voices;
        // Let glide finish (1 s) and measure final pitch
        std::vector<float> fl ((size_t) sr), fr ((size_t) sr);
        for (int i = 0; i < (int) sr; i += block) mc.process (fl.data() + i, fr.data() + i, std::min (block, (int) sr - i));
        const Metrics fm = measure (fl, fr, sr);
        const bool monoOk = monoVoices == 1 && fm.pitchHz > 250.f && fm.pitchHz < 275.f;
        std::printf ("%-60s voices %d finalPitch %.1f Hz  %s\n", "mono mode holds 1 voice and glides to target note", monoVoices, fm.pitchHz, monoOk ? "PASS" : "FAIL");
        monoOk ? ++pass : ++fail;

        mc.noteOff (60);
        mc.process (fl.data(), fr.data(), (int) fl.size());
        const Metrics back = measure (fl, fr, sr);
        const bool restored = back.rms > 0.001f && back.pitchHz > 125.f && back.pitchHz < 136.f;
        std::printf ("mono returns to held C3: %.1f Hz rms %.4f %s\n", back.pitchHz, back.rms, restored ? "PASS" : "FAIL");
        restored ? ++pass : ++fail;

        mc.noteOff (48);
        mc.process (fl.data(), fr.data(), (int) fl.size());
        bool stackOk = ! mc.previewBusy() && mc.getFeatures().voices == 0;
        set (mc, "voice.mode", (float) E::voice_mode::legato);
        mc.applyPending();
        mc.noteOn (48, 0.8f);
        mc.noteOn (55, 0.6f);
        mc.noteOn (60, 0.7f);
        mc.noteOff (55); // non-current release must not disturb the top
        mc.process (fl.data(), fr.data(), (int) fl.size());
        stackOk &= measure (fl, fr, sr).pitchHz > 250.f;
        mc.noteOff (60);
        mc.process (fl.data(), fr.data(), (int) fl.size());
        const Metrics legato = measure (fl, fr, sr);
        stackOk &= legato.rms > 0.001f && legato.pitchHz > 125.f && legato.pitchHz < 136.f;
        mc.allNotesOff();
        mc.noteOn (64, 0.8f);
        mc.noteOff (64);
        stackOk &= ! mc.previewBusy();
        std::printf ("legato last key priority and panic cleanup %s\n", stackOk ? "PASS" : "FAIL");
        stackOk ? ++pass : ++fail;

        // Sustain pedal (CC64) holds released note until pedal up
        Core sc; sc.prepare (sr, block);
        set (sc, "env1.release", 10.f); sc.applyPending();
        sc.setSustainPedal (true);
        sc.noteOn (48, 0.8f);
        std::vector<float> sl ((size_t) (sr * 0.15f)), sr2 ((size_t) (sr * 0.15f));
        for (int i = 0; i < (int) sl.size(); i += block) sc.process (sl.data() + i, sr2.data() + i, std::min (block, (int) sl.size() - i));
        sc.noteOff (48);
        for (int i = 0; i < (int) sl.size(); i += block) sc.process (sl.data() + i, sr2.data() + i, std::min (block, (int) sl.size() - i));
        const float heldRms = sc.getFeatures().rms;
        sc.setSustainPedal (false);
        for (int i = 0; i < (int) sl.size(); i += block) sc.process (sl.data() + i, sr2.data() + i, std::min (block, (int) sl.size() - i));
        const float relRms = sc.getFeatures().rms;
        const bool susOk = heldRms > 0.02f && relRms < heldRms * 0.05f;
        std::printf ("%-60s heldRms %.4f afterPedalUp %.4f  %s\n", "sustain pedal holds note after noteOff until pedal up", heldRms, relRms, susOk ? "PASS" : "FAIL");
        susOk ? ++pass : ++fail;

        // Pitch bend (+2 semitones) and Mod wheel routed to filter cutoff
        Core ec; ec.prepare (sr, block);
        set (ec, "oscA.wtPos", 0.66f); set (ec, "oscB.on", 0.f); set (ec, "sub.on", 0.f);
        set (ec, "oscA.route", (float) E::oscA_route::filter1);
        set (ec, "filter1.on", 1.f); set (ec, "filter1.cutoff", 220.f);
        RackSpec er; er.rows[er.rowCount++] = { Cat::modSources::modwheel, Core::indexOf ("filter1.cutoff"), 0.8f };
        ec.publishRack (er); ec.applyPending();
        ec.noteOn (48, 0.8f); // C3 ~ 130.8 Hz
        std::vector<float> el ((size_t) sr), er2 ((size_t) sr);
        for (int i = 0; i < (int) sr; i += block) ec.process (el.data() + i, er2.data() + i, std::min (block, (int) sr - i));
        const Metrics em0 = measure (el, er2, sr);
        ec.setPitchBend (1.f); // +2 semitones -> D3 ~ 146.8 Hz
        ec.setModWheel (1.f);  // opens filter1 cutoff
        ec.applyPending();
        for (int i = 0; i < (int) sr; i += block) ec.process (el.data() + i, er2.data() + i, std::min (block, (int) sr - i));
        const Metrics em1 = measure (el, er2, sr);
        const bool exprOk = em1.pitchHz > em0.pitchHz * 1.09f && em1.centroidHz > em0.centroidHz * 2.f;
        std::printf ("%-60s pitch %.1f->%.1f Hz centroid %.0f->%.0f Hz  %s\n", "pitch bend shifts pitch and mod wheel modulates cutoff", em0.pitchHz, em1.pitchHz, em0.centroidHz, em1.centroidHz, exprOk ? "PASS" : "FAIL");
        exprOk ? ++pass : ++fail;

        // Aftertouch and pitchbend as modulation matrix sources
        auto testModSource = [&] (int srcIdx, auto setter) {
            Core ac; ac.prepare (sr, block);
            set (ac, "oscA.wtPos", 0.66f); set (ac, "oscB.on", 0.f); set (ac, "sub.on", 0.f);
            set (ac, "oscA.route", (float) E::oscA_route::filter1);
            set (ac, "filter1.on", 1.f); set (ac, "filter1.cutoff", 220.f);
            RackSpec ar; ar.rows[ar.rowCount++] = { srcIdx, Core::indexOf ("filter1.cutoff"), 0.8f };
            ac.publishRack (ar); ac.applyPending();
            ac.noteOn (48, 0.8f);
            std::vector<float> l ((size_t) sr), r2 ((size_t) sr);
            for (int i = 0; i < (int) sr; i += block) ac.process (l.data() + i, r2.data() + i, std::min (block, (int) sr - i));
            const Metrics m0 = measure (l, r2, sr);
            setter (ac);
            for (int i = 0; i < (int) sr; i += block) ac.process (l.data() + i, r2.data() + i, std::min (block, (int) sr - i));
            const Metrics m1 = measure (l, r2, sr);
            return std::pair { m0.centroidHz, m1.centroidHz };
        };
        auto [at0, at1] = testModSource (Cat::modSources::aftertouch, [] (Core& x) { x.setAftertouch (1.f); });
        auto [pb0, pb1] = testModSource (Cat::modSources::pitchbend,  [] (Core& x) { x.setPitchBend (1.f); });
        const bool atPbOk = at1 > at0 * 2.f && pb1 > pb0 * 2.f;
        std::printf ("%-60s aftertouch %.0f->%.0f Hz pitchbend %.0f->%.0f Hz  %s\n", "aftertouch and pitchbend modulate matrix targets", at0, at1, pb0, pb1, atPbOk ? "PASS" : "FAIL");
        atPbOk ? ++pass : ++fail;
    }

    // Analog character: drift, warmth, RC envCurve, eight more filter models, pink, brown and geiger noise.
    {
        auto relDiff = [] (const std::vector<float>& x, const std::vector<float>& y) {
            double d = 0, e = 1e-12;
            for (size_t i = 0; i < x.size(); ++i) { const double q = (double) x[i] - y[i]; d += q * q; e += (double) x[i] * x[i]; }
            return std::sqrt (d / e);
        };
        auto finiteBuf = [] (const std::vector<float>& x) {
            for (float v : x) if (! std::isfinite (v)) return false;
            return true;
        };

        // analog.drift produces measurable voice detuning/difference vs drift=0
        auto renderDrift = [&] (float driftVal) {
            Core c; c.prepare (sr, block);
            set (c, "oscA.rand", 0.f); set (c, "oscB.on", 0.f); set (c, "sub.on", 0.f);
            set (c, "analog.drift", driftVal); set (c, "analog.warmth", 0.f);
            c.applyPending(); c.noteOn (48, 0.8f); c.noteOn (55, 0.8f);
            std::vector<float> l ((size_t) (sr * 0.5f)), r2 ((size_t) (sr * 0.5f));
            for (int i = 0; i < (int) l.size(); i += block) c.process (l.data() + i, r2.data() + i, std::min (block, (int) l.size() - i));
            return l;
        };
        const auto d0 = renderDrift (0.f), d1 = renderDrift (0.85f);
        const double driftDiff = relDiff (d0, d1);
        const bool driftOk = driftDiff > 0.05 && finiteBuf (d1);
        std::printf ("%-60s relDiff %.4f  %s\n", "analog.drift produces measurable voice detuning", driftDiff, driftOk ? "PASS" : "FAIL");
        driftOk ? ++pass : ++fail;

        // analog.warmth adds harmonic saturation on a pure sine without clipping
        auto renderWarmth = [&] (float warmthVal) {
            Core c; c.prepare (sr, block);
            set (c, "oscA.rand", 0.f); set (c, "oscA.wtPos", 0.f); set (c, "oscB.on", 0.f); set (c, "sub.on", 0.f);
            set (c, "analog.drift", 0.f); set (c, "analog.warmth", warmthVal);
            c.applyPending(); c.noteOn (48, 0.8f);
            std::vector<float> l ((size_t) sr), r2 ((size_t) sr);
            for (int i = 0; i < (int) sr; i += block) c.process (l.data() + i, r2.data() + i, std::min (block, (int) sr - i));
            return std::pair { l, measure (l, r2, sr) };
        };
        auto [w0, mw0] = renderWarmth (0.f);
        auto [w1, mw1] = renderWarmth (0.9f);
        const double warmthDiff = relDiff (w0, w1);
        const bool warmthOk = warmthDiff > 0.02 && mw1.centroidHz > mw0.centroidHz * 1.02f && finiteBuf (w1) && mw1.rms > 0.05f && mw1.rms < 1.5f;
        std::printf ("%-60s centroid %.1f->%.1f Hz rms %.4f  %s\n", "analog.warmth adds harmonic saturation stably", mw0.centroidHz, mw1.centroidHz, mw1.rms, warmthOk ? "PASS" : "FAIL");
        warmthOk ? ++pass : ++fail;

        // analog.envCurve changes the attack shape (linear at 0.0, RC curve at 1.0)
        auto renderEnvCurve = [&] (float curveVal) {
            Core c; c.prepare (sr, block);
            set (c, "oscA.rand", 0.f); set (c, "oscB.on", 0.f); set (c, "sub.on", 0.f);
            set (c, "analog.drift", 0.f); set (c, "env1.attack", 180.f); set (c, "analog.envCurve", curveVal);
            c.applyPending(); c.noteOn (48, 0.8f);
            const int n = (int) (sr * 0.12f);
            std::vector<float> l ((size_t) n), r2 ((size_t) n);
            for (int i = 0; i < n; i += block) c.process (l.data() + i, r2.data() + i, std::min (block, n - i));
            double e = 0; for (float x : l) e += (double) x * x;
            return std::pair { l, (float) std::sqrt (e / (double) l.size()) };
        };
        auto [ec0, ecRms0] = renderEnvCurve (0.f);
        auto [ec1, ecRms1] = renderEnvCurve (1.f);
        const double ecDiff = relDiff (ec0, ec1);
        const bool ecOk = ecDiff > 0.10 && ecRms1 > ecRms0 * 1.1f;
        std::printf ("%-60s rms %.4f->%.4f relDiff %.4f  %s\n", "analog.envCurve reshapes attack trajectory", ecRms0, ecRms1, ecDiff, ecOk ? "PASS" : "FAIL");
        ecOk ? ++pass : ++fail;

        // filter models acid_ladder, diode_ladder, ladder_dirty, cmos, comb, comb_2, diffusor, dj_mixer
        auto renderFilterModel = [&] (int filterType) {
            Core c; c.prepare (sr, block);
            set (c, "oscA.rand", 0.f); set (c, "oscB.on", 0.f); set (c, "sub.on", 0.f);
            set (c, "analog.drift", 0.f);
            set (c, "oscA.route", (float) E::oscA_route::filter1);
            set (c, "filter1.on", 1.f); set (c, "filter1.type", (float) filterType);
            set (c, "filter1.cutoff", 900.f); set (c, "filter1.res", 0.55f); set (c, "filter1.drive", 0.3f);
            c.applyPending(); c.noteOn (48, 0.8f);
            const int n = (int) (sr * 0.4f);
            std::vector<float> l ((size_t) n), r2 ((size_t) n);
            for (int i = 0; i < n; i += block) c.process (l.data() + i, r2.data() + i, std::min (block, n - i));
            double e = 0; for (float x : l) e += (double) x * x;
            return std::pair { l, (float) std::sqrt (e / (double) l.size()) };
        };
        auto [wRef, refRms] = renderFilterModel (Cat::filterTypes::lp_12);
        const int newFilters[] = { Cat::filterTypes::acid_ladder, Cat::filterTypes::diode_ladder, Cat::filterTypes::ladder_dirty,
            Cat::filterTypes::cmos, Cat::filterTypes::comb, Cat::filterTypes::comb_2, Cat::filterTypes::diffusor, Cat::filterTypes::dj_mixer };
        int filterGood = 0;
        for (int ft : newFilters)
        {
            auto [wf, rms] = renderFilterModel (ft);
            if (finiteBuf (wf) && rms > 0.01f && rms < 3.f && relDiff (wRef, wf) > 0.05) ++filterGood;
        }
        const bool filtersOk = filterGood == 8;
        std::printf ("%-60s %d/8 new models distinct and stable  %s\n", "8 new analog/specialty filter models distinct and stable", filterGood, filtersOk ? "PASS" : "FAIL");
        filtersOk ? ++pass : ++fail;

        // pink, brown, geiger noise distinct from white
        auto renderNoise = [&] (int noiseType) {
            Core c; c.prepare (sr, block);
            set (c, "oscA.on", 0.f); set (c, "oscB.on", 0.f); set (c, "sub.on", 0.f);
            set (c, "noise.on", 1.f); set (c, "noise.level", 0.8f); set (c, "noise.sample", (float) noiseType);
            c.applyPending(); c.noteOn (48, 0.8f);
            std::vector<float> l ((size_t) sr), r2 ((size_t) sr);
            for (int i = 0; i < (int) sr; i += block) c.process (l.data() + i, r2.data() + i, std::min (block, (int) sr - i));
            return std::pair { l, measure (l, r2, sr) };
        };
        auto [nW, mW] = renderNoise (Cat::noises::white);
        auto [nP, mP] = renderNoise (Cat::noises::pink);
        auto [nB, mB] = renderNoise (Cat::noises::brown);
        auto [nG, mG] = renderNoise (Cat::noises::geiger);
        const bool noiseOk = finiteBuf (nP) && finiteBuf (nB) && finiteBuf (nG)
            && mP.rms > 0.01f && mB.rms > 0.005f && mG.rms > 0.005f
            && relDiff (nW, nP) > 0.2 && relDiff (nW, nB) > 0.2 && relDiff (nW, nG) > 0.2
            && mB.centroidHz < mP.centroidHz && mP.centroidHz < mW.centroidHz;
        std::printf ("%-60s centroid W:%.0f P:%.0f B:%.0f G:%.0f Hz  %s\n", "pink/brown/geiger noise distinct from white", mW.centroidHz, mP.centroidHz, mB.centroidHz, mG.centroidHz, noiseOk ? "PASS" : "FAIL");
        noiseOk ? ++pass : ++fail;
    }

    // Three oscillators: oscC, 16-voice unison, warp1 and warp2 together, cross-FM between oscA and oscB.
    {
        auto renderCore = [&] (auto setupFn) {
            Core c; c.prepare (sr, block);
            set (c, "oscA.rand", 0.f); set (c, "oscB.rand", 0.f); set (c, "oscC.rand", 0.f);
            set (c, "analog.drift", 0.f); set (c, "sub.on", 0.f);
            setupFn (c);
            c.applyPending(); c.noteOn (48, 0.8f);
            std::vector<float> l ((size_t) sr), r2 ((size_t) sr);
            for (int i = 0; i < (int) sr; i += block) c.process (l.data() + i, r2.data() + i, std::min (block, (int) sr - i));
            return std::pair { l, measure (l, r2, sr) };
        };

        // oscC renders audibly
        auto [oc0, moc0] = renderCore ([] (Core& c) { set (c, "oscA.on", 0.f); set (c, "oscB.on", 0.f); set (c, "oscC.on", 0.f); });
        auto [oc1, moc1] = renderCore ([] (Core& c) { set (c, "oscA.on", 0.f); set (c, "oscB.on", 0.f); set (c, "oscC.on", 1.f); set (c, "oscC.level", 0.8f); });
        const bool oscCOk = moc0.rms < 1e-4f && moc1.rms > 0.04f && moc1.pitchHz > 120.f && moc1.pitchHz < 145.f;
        std::printf ("%-60s rms %.4f->%.4f pitch %.1f Hz  %s\n", "oscC renders audibly at target pitch", moc0.rms, moc1.rms, moc1.pitchHz, oscCOk ? "PASS" : "FAIL");
        oscCOk ? ++pass : ++fail;

        // 16-voice unison widens
        auto [u1, mu1] = renderCore ([] (Core& c) { set (c, "oscB.on", 0.f); set (c, "oscA.unison.count", 1.f); });
        auto [u16, mu16] = renderCore ([] (Core& c) { set (c, "oscB.on", 0.f); set (c, "oscA.unison.count", 16.f); set (c, "oscA.unison.detune", 0.35f); set (c, "oscA.unison.width", 1.f); });
        const bool uni16Ok = mu16.width > mu1.width + 0.15f && std::isfinite (mu16.rms) && mu16.rms > 0.015f && mu16.rms < 1.5f;
        std::printf ("%-60s width %.4f->%.4f rms %.4f  %s\n", "16-voice unison widens stereo image", mu1.width, mu16.width, mu16.rms, uni16Ok ? "PASS" : "FAIL");
        uni16Ok ? ++pass : ++fail;

        // warp1 and warp2 together
        auto [w1Only, mw1Only] = renderCore ([] (Core& c) {
            set (c, "oscB.on", 0.f); set (c, "oscA.wtPos", 0.f);
            set (c, "oscA.warp1.mode", (float) Cat::warpModes::sync); set (c, "oscA.warp1.amount", 0.5f);
        });
        auto [w12, mw12] = renderCore ([] (Core& c) {
            set (c, "oscB.on", 0.f); set (c, "oscA.wtPos", 0.f);
            set (c, "oscA.warp1.mode", (float) Cat::warpModes::sync); set (c, "oscA.warp1.amount", 0.5f);
            set (c, "oscA.warp2.mode", (float) Cat::warpModes::distortion); set (c, "oscA.warp2.amount", 0.7f);
        });
        double wd = 0, we = 1e-12; for (size_t i = 0; i < w1Only.size(); ++i) { wd += ((double) w1Only[i] - w12[i]) * ((double) w1Only[i] - w12[i]); we += (double) w1Only[i] * w1Only[i]; }
        const bool dualWarpOk = std::sqrt (wd / we) > 0.08 && std::isfinite (mw12.rms) && mw12.rms > 0.05f && mw12.rms < 2.f;
        std::printf ("%-60s relDiff %.4f centroid %.0f->%.0f Hz  %s\n", "warp2 on top of warp1 changes the waveform", std::sqrt (wd / we), mw1Only.centroidHz, mw12.centroidHz, dualWarpOk ? "PASS" : "FAIL");
        dualWarpOk ? ++pass : ++fail;

        // Mutual oscA <-> oscB cross-FM
        auto [xfm0, mxfm0] = renderCore ([] (Core& c) { set (c, "oscA.wtPos", 0.f); set (c, "oscB.wtPos", 0.f); set (c, "oscB.semi", 7.f); });
        auto [xfm1, mxfm1] = renderCore ([] (Core& c) {
            set (c, "oscA.wtPos", 0.f); set (c, "oscB.wtPos", 0.f); set (c, "oscB.semi", 7.f);
            set (c, "oscA.warp1.mode", (float) Cat::warpModes::fm); set (c, "oscA.warp1.source", (float) E::oscA_warp1_source::oscB); set (c, "oscA.warp1.amount", 0.45f);
            set (c, "oscB.warp1.mode", (float) Cat::warpModes::fm); set (c, "oscB.warp1.source", (float) E::oscB_warp1_source::oscA); set (c, "oscB.warp1.amount", 0.45f);
        });
        const bool xfmOk = mxfm1.centroidHz > mxfm0.centroidHz * 1.5f && std::isfinite (mxfm1.rms) && mxfm1.rms > 0.05f && mxfm1.rms < 2.f;
        std::printf ("%-60s centroid %.0f->%.0f Hz rms %.4f  %s\n", "mutual oscA <-> oscB cross-FM stays stable", mxfm0.centroidHz, mxfm1.centroidHz, mxfm1.rms, xfmOk ? "PASS" : "FAIL");
        xfmOk ? ++pass : ++fail;
    }

    // Buses and splitters: bode, convolve, chorus, phaser, flanger, bus1 and bus2, splitter_lmh and splitter_ms.
    {
        auto initSlot = [] (RackSpec::Slot& s, FX::Type ty, int bus = 0, int band = 0) {
            s.type = (int) ty; s.bus = bus; s.band = band;
            for (int p = 0; p < FX::kTypes[(int) ty].numParams; ++p) s.p[p] = FX::kTypes[(int) ty].params[p].def;
        };
        auto relDiff = [] (const std::vector<float>& x, const std::vector<float>& y) {
            double d = 0, e = 1e-12;
            for (size_t i = 0; i < x.size(); ++i) { const double q = (double) x[i] - y[i]; d += q * q; e += (double) x[i] * x[i]; }
            return std::sqrt (d / e);
        };

        // Bode frequency shifter shifts pitch and sidebands at 50 percent wet
        auto renderSineWithRack = [&] (const RackSpec& rack) {
            Core c; c.prepare (sr, block);
            set (c, "oscA.rand", 0.f); set (c, "oscA.wtPos", 0.f); set (c, "oscB.on", 0.f); set (c, "sub.on", 0.f);
            set (c, "analog.drift", 0.f); set (c, "analog.warmth", 0.f);
            c.publishRack (rack); c.applyPending(); c.noteOn (48, 0.8f);
            std::vector<float> l ((size_t) sr), r2 ((size_t) sr);
            for (int i = 0; i < (int) sr; i += block) c.process (l.data() + i, r2.data() + i, std::min (block, (int) sr - i));
            return std::pair { l, measure (l, r2, sr) };
        };
        RackSpec emptyRack;
        auto [bDry, mbDry] = renderSineWithRack (emptyRack);
        RackSpec bodeRack; bodeRack.slotCount = 1; initSlot (bodeRack.slots[0], FX::Type::bode);
        bodeRack.slots[0].p[FX::bode::shift] = 0.5f; bodeRack.slots[0].p[FX::bode::range] = (float) FX::bode_range::_100;
        bodeRack.slots[0].p[FX::bode::mix] = 0.5f;
        auto [bWet, mbWet] = renderSineWithRack (bodeRack);
        const bool bodeOk = mbWet.sidebands > mbDry.sidebands + 0.05f && std::abs (mbWet.centroidHz - mbDry.centroidHz) > 15.f && std::isfinite (mbWet.rms) && mbWet.rms > 0.05f && mbWet.rms < 2.f;
        std::printf ("%-60s centroid %.1f->%.1f Hz sideb %.3f->%.3f  %s\n", "bode shifter shifts frequency/sidebands at 50% wet", mbDry.centroidHz, mbWet.centroidHz, mbDry.sidebands, mbWet.sidebands, bodeOk ? "PASS" : "FAIL");
        bodeOk ? ++pass : ++fail;

        // Convolve leaves a diffuse tail after note-off
        auto convTail = [&] (bool withConv) {
            Core c; c.prepare (sr, block);
            set (c, "env1.release", 15.f);
            if (withConv) { RackSpec r; r.slotCount = 1; initSlot (r.slots[0], FX::Type::convolve); r.slots[0].p[FX::convolve::mix] = 0.5f; r.slots[0].p[FX::convolve::decay] = 1.f; c.publishRack (r); }
            c.applyPending(); c.noteOn (48, 0.8f);
            std::vector<float> a ((size_t) (sr * 0.4f)), b2 ((size_t) (sr * 0.4f));
            for (int i = 0; i < (int) a.size(); i += block) c.process (a.data() + i, b2.data() + i, std::min (block, (int) a.size() - i));
            c.noteOff (48);
            double e = 0; int cnt = 0;
            for (int i = 0; i < (int) a.size(); i += block)
            {
                const int n = std::min (block, (int) a.size() - i);
                c.process (a.data() + i, b2.data() + i, n);
                if (i >= (int) (sr * 0.15f)) for (int k = 0; k < n; ++k) { e += (double) a[(size_t) (i + k)] * a[(size_t) (i + k)]; ++cnt; }
            }
            return (float) std::sqrt (e / std::max (1, cnt));
        };
        const float cDry = convTail (false), cWet = convTail (true);
        const bool convOk = cWet > 3.f * cDry + 1e-5f && std::isfinite (cWet);
        std::printf ("%-60s dry %.6f wet %.6f  %s\n", "convolve leaves a diffuse tail after note-off", cDry, cWet, convOk ? "PASS" : "FAIL");
        convOk ? ++pass : ++fail;

        // The four ir voicings differ from each other, not only from the hall.
        {
            std::vector<std::vector<float>> irRenders;
            for (int v = 0; v < 4; ++v)
            {
                Patch p; p.rack.slotCount = 1; p.rack.slots[0] = defaultSlot ((int) FX::Type::convolve);
                p.rack.slots[0].p[FX::convolve::ir] = (float) v; p.rack.slots[0].p[FX::convolve::mix] = 0.6f;
                irRenders.push_back (renderPatch (p));
            }
            double minPair = 1e9;
            for (int a = 0; a < 4; ++a) for (int b = a + 1; b < 4; ++b) minPair = std::min (minPair, relDiff (irRenders[(size_t) a], irRenders[(size_t) b]));
            const bool irOk = minPair > 0.05;
            std::printf ("%-60s smallest pairwise relDiff %.4f  %s\n", "convolve ir: hall, plate, spring, cabinet pairwise distinct", minPair, irOk ? "PASS" : "FAIL");
            irOk ? ++pass : ++fail;
        }

        // Chorus, phaser, flanger create measurable modulation / stereo width
        auto renderSawFx = [&] (FX::Type ty) {
            Core c; c.prepare (sr, block);
            set (c, "oscA.rand", 0.f); set (c, "oscB.on", 0.f); set (c, "sub.on", 0.f); set (c, "analog.drift", 0.f);
            if (ty != FX::Type::COUNT) { RackSpec r; r.slotCount = 1; initSlot (r.slots[0], ty); c.publishRack (r); }
            c.applyPending(); c.noteOn (48, 0.8f);
            std::vector<float> l ((size_t) sr), r2 ((size_t) sr);
            for (int i = 0; i < (int) sr; i += block) c.process (l.data() + i, r2.data() + i, std::min (block, (int) sr - i));
            return std::pair { l, measure (l, r2, sr) };
        };
        auto [fxDry, mfxDry] = renderSawFx (FX::Type::COUNT);
        auto [fxCh, mfxCh] = renderSawFx (FX::Type::chorus);
        auto [fxPh, mfxPh] = renderSawFx (FX::Type::phaser);
        auto [fxFl, mfxFl] = renderSawFx (FX::Type::flanger);
        const bool modFxOk = relDiff (fxDry, fxCh) > 0.15 && mfxCh.width > mfxDry.width + 0.02f
            && relDiff (fxDry, fxPh) > 0.05 && std::isfinite (mfxPh.rms)
            && relDiff (fxDry, fxFl) > 0.15 && mfxFl.width > mfxDry.width + 0.02f;
        std::printf ("%-60s chW %.3f phD %.3f flW %.3f  %s\n", "chorus, phaser, and flanger modulate and widen stably", mfxCh.width, relDiff (fxDry, fxPh), mfxFl.width, modFxOk ? "PASS" : "FAIL");
        modFxOk ? ++pass : ++fail;

        // bus1 & bus2 independent FX routing
        auto renderBusRoute = [&] (int route1, int route2) {
            Core c; c.prepare (sr, block);
            set (c, "oscA.rand", 0.f); set (c, "oscA.wtPos", 0.f); set (c, "oscB.on", 0.f); set (c, "sub.on", 0.f);
            set (c, "analog.drift", 0.f); set (c, "analog.warmth", 0.f);
            set (c, "oscA.route", (float) E::oscA_route::filter1);
            set (c, "filter1.on", 1.f); set (c, "filter1.cutoff", 16000.f);
            set (c, "filters.routing", (float) E::filters_routing::parallel);
            set (c, "mix.filter1.route", (float) route1);
            set (c, "mix.filter2.route", (float) route2);
            RackSpec r; r.slotCount = 2;
            initSlot (r.slots[0], FX::Type::distortion, 1, 0); // bus1: heavy distortion
            r.slots[0].p[FX::distortion::mode] = (float) FX::distortion_mode::hard_clip;
            r.slots[0].p[FX::distortion::drive] = 0.9f;
            initSlot (r.slots[1], FX::Type::filter, 2, 0); // bus2: dark lowpass
            r.slots[1].p[FX::filter::cutoff] = 160.f;
            c.publishRack (r); c.applyPending(); c.noteOn (48, 0.8f);
            std::vector<float> l ((size_t) sr), r2 ((size_t) sr);
            for (int i = 0; i < (int) sr; i += block) c.process (l.data() + i, r2.data() + i, std::min (block, (int) sr - i));
            return measure (l, r2, sr);
        };
        const Metrics mBusMain = renderBusRoute (E::mix_filter1_route::main, E::mix_filter2_route::main);
        const Metrics mBus1    = renderBusRoute (E::mix_filter1_route::bus1, E::mix_filter2_route::main);
        const Metrics mBus2    = renderBusRoute (E::mix_filter1_route::bus2, E::mix_filter2_route::main);
        const bool multiBusOk = mBus1.centroidHz > mBusMain.centroidHz * 2.f && mBus2.rms < mBusMain.rms * 0.9f && mBus2.centroidHz < mBus1.centroidHz * 0.5f;
        std::printf ("%-60s main:%.0f bus1:%.0f bus2:%.0f Hz  %s\n", "bus1 and bus2 process independent FX racks", mBusMain.centroidHz, mBus1.centroidHz, mBus2.centroidHz, multiBusOk ? "PASS" : "FAIL");
        multiBusOk ? ++pass : ++fail;

        // splitter_lmh and splitter_ms with nested band-targeted FX slots (band=1,2,3)
        auto renderSplitter = [&] (const RackSpec& r) {
            Core c; c.prepare (sr, block);
            set (c, "oscA.rand", 0.f); set (c, "oscB.on", 0.f); set (c, "sub.on", 0.f); set (c, "analog.drift", 0.f);
            c.publishRack (r); c.applyPending(); c.noteOn (48, 0.8f);
            std::vector<float> l ((size_t) sr), r2 ((size_t) sr);
            for (int i = 0; i < (int) sr; i += block) c.process (l.data() + i, r2.data() + i, std::min (block, (int) sr - i));
            return std::pair { l, measure (l, r2, sr) };
        };
        RackSpec lmhDry; lmhDry.slotCount = 1; initSlot (lmhDry.slots[0], FX::Type::splitter_lmh, 0, 0);
        RackSpec lmhWet; lmhWet.slotCount = 4;
        initSlot (lmhWet.slots[0], FX::Type::splitter_lmh, 0, 0);
        initSlot (lmhWet.slots[1], FX::Type::utility, 0, 1); lmhWet.slots[1].p[FX::utility::width] = 0.f; // lows mono
        initSlot (lmhWet.slots[2], FX::Type::distortion, 0, 2); lmhWet.slots[2].p[FX::distortion::drive] = 0.8f; // mids saturated
        initSlot (lmhWet.slots[3], FX::Type::chorus, 0, 3); lmhWet.slots[3].p[FX::chorus::mix] = 0.8f; // highs chorused
        auto [sLmh0, mLmh0] = renderSplitter (lmhDry);
        auto [sLmh1, mLmh1] = renderSplitter (lmhWet);

        RackSpec msDry; msDry.slotCount = 1; initSlot (msDry.slots[0], FX::Type::splitter_ms, 0, 0);
        RackSpec msWet; msWet.slotCount = 3;
        initSlot (msWet.slots[0], FX::Type::splitter_ms, 0, 0);
        initSlot (msWet.slots[1], FX::Type::distortion, 0, 1); msWet.slots[1].p[FX::distortion::drive] = 0.75f; // mid channel
        initSlot (msWet.slots[2], FX::Type::chorus, 0, 2); msWet.slots[2].p[FX::chorus::mix] = 0.7f; // side channel
        auto [sMs0, mMs0] = renderSplitter (msDry);
        auto [sMs1, mMs1] = renderSplitter (msWet);

        const bool splitOk = relDiff (sLmh0, sLmh1) > 0.15 && mLmh1.width > mLmh0.width + 0.002f && std::isfinite (mLmh1.rms) && mLmh1.rms < 2.5f
            && relDiff (sMs0, sMs1) > 0.15 && std::isfinite (mMs1.rms) && mMs1.rms > 0.05f && mMs1.rms < 2.5f;
        std::printf ("%-60s lmhD %.3f lmhW %.3f msD %.3f  %s\n", "splitter_lmh and splitter_ms process nested bands stably", relDiff (sLmh0, sLmh1), mLmh1.width, relDiff (sMs0, sMs1), splitOk ? "PASS" : "FAIL");
        splitOk ? ++pass : ++fail;
    }

    // Modulation and arpeggiator: lfo5..10, lorenz and rossler chaos, drawn 8-step shape, arp.on stepping, kb.scale quantization.
    {
        auto relDiff = [] (const std::vector<float>& x, const std::vector<float>& y) {
            double d = 0, e = 1e-12;
            for (size_t i = 0; i < x.size(); ++i) { const double q = (double) x[i] - y[i]; d += q * q; e += (double) x[i] * x[i]; }
            return std::sqrt (d / e);
        };

        auto renderLfoMod = [&] (int lfoSrc, const char* lfoName, int mode, int shape) {
            Core c; c.prepare (sr, block);
            set (c, "oscA.rand", 0.f); set (c, "oscB.on", 0.f); set (c, "sub.on", 0.f); set (c, "analog.drift", 0.f);
            set (c, "oscA.route", (float) E::oscA_route::filter1);
            set (c, "filter1.on", 1.f); set (c, "filter1.cutoff", 1200.f);
            if (lfoSrc >= 0)
            {
                const std::string pfx (lfoName);
                set (c, (pfx + ".sync").c_str(), 0.f);
                set (c, (pfx + ".rate").c_str(), 6.f);
                set (c, (pfx + ".mode").c_str(), (float) mode);
                set (c, (pfx + ".shape").c_str(), (float) shape);
                RackSpec r; r.rows[r.rowCount++] = { lfoSrc, Core::indexOf ("filter1.cutoff"), 0.7f };
                c.publishRack (r);
            }
            c.applyPending(); c.noteOn (48, 0.8f);
            const int n = (int) (sr * 0.5f);
            std::vector<float> l ((size_t) n), r2 ((size_t) n);
            for (int i = 0; i < n; i += block) c.process (l.data() + i, r2.data() + i, std::min (block, n - i));
            return l;
        };
        const auto lBase   = renderLfoMod (-1, "", 0, 0);
        const auto lLfo5   = renderLfoMod (Cat::modSources::lfo5, "lfo5", E::lfo1_mode::trigger, E::lfo1_shape::sine);
        const auto lLfo10  = renderLfoMod (Cat::modSources::lfo10, "lfo10", E::lfo1_mode::trigger, E::lfo1_shape::drawn);
        const auto lLorenz = renderLfoMod (Cat::modSources::lfo6, "lfo6", E::lfo1_mode::lorenz, E::lfo1_shape::sine);
        const auto lRossler= renderLfoMod (Cat::modSources::lfo7, "lfo7", E::lfo1_mode::rossler, E::lfo1_shape::sine);
        const bool lfoExtOk = relDiff (lBase, lLfo5) > 0.1 && relDiff (lBase, lLfo10) > 0.1
            && relDiff (lLfo5, lLfo10) > 0.05 && relDiff (lBase, lLorenz) > 0.05
            && relDiff (lBase, lRossler) > 0.05 && relDiff (lLorenz, lRossler) > 0.05;
        std::printf ("%-60s lfo5:%.2f lfo10(drawn):%.2f lor:%.2f ros:%.2f  %s\n", "lfo5..10, drawn 8-step, lorenz & rossler modulate audibly",
            relDiff (lBase, lLfo5), relDiff (lBase, lLfo10), relDiff (lBase, lLorenz), relDiff (lBase, lRossler), lfoExtOk ? "PASS" : "FAIL");
        lfoExtOk ? ++pass : ++fail;

        // arp.on steps notes across a held chord
        auto renderArp = [&] (bool arpOn) {
            Core c; c.prepare (sr, block);
            set (c, "oscA.rand", 0.f); set (c, "oscA.wtPos", 0.f); set (c, "oscB.on", 0.f); set (c, "sub.on", 0.f); set (c, "analog.drift", 0.f);
            set (c, "arp.on", arpOn ? 1.f : 0.f); set (c, "arp.division", (float) E::arp_division::_1_16); set (c, "arp.shape", (float) E::arp_shape::up);
            c.applyPending();
            c.noteOn (48, 0.8f); c.noteOn (55, 0.8f); c.noteOn (60, 0.8f);
            const int n = (int) (sr * 0.5f);
            std::vector<float> l ((size_t) n), r2 ((size_t) n);
            for (int i = 0; i < n; i += block) c.process (l.data() + i, r2.data() + i, std::min (block, n - i));
            return l;
        };
        const auto aOff = renderArp (false), aOn = renderArp (true);
        const bool arpOk = relDiff (aOff, aOn) > 0.25;
        std::printf ("%-60s relDiff %.4f  %s\n", "arp.on steps held chord notes", relDiff (aOff, aOn), arpOk ? "PASS" : "FAIL");
        arpOk ? ++pass : ++fail;

        // arp.on switched on while a note is held, page preview across arp.on in both orders,
        // reverse switch, sustain pedal, and latch invariants.
        {
            auto stepSec = [&] (Core& c, float sec) {
                const int total = (int) (sr * sec);
                std::vector<float> lb ((size_t) block), rb ((size_t) block);
                for (int done = 0; done < total; done += block)
                    c.process (lb.data(), rb.data(), std::min (block, total - done));
            };
            // Init env1.release is 300 ms (~864 ms to Env::Idle); 1.2 s clears the tail cleanly.
            constexpr float releaseSec = 1.2f;

            for (float pan : { -1.f, 0.f, 1.f })
            {
                auto render = [&] (float* l, float* r) {
                    auto c = std::make_unique<Core>();
                    c->prepare (sr, block);
                    set (*c, "oscB.on", 0.f);
                    set (*c, "sub.on", 0.f);
                    set (*c, "oscA.rand", 0.f);
                    set (*c, "oscA.pan", pan);
                    c->applyPending();
                    c->noteOn (48, 0.8f);
                    c->process (l, r, 4097);
                };
                std::vector<float> l (4097), r (4097), mono (4097);
                render (l.data(), r.data());
                render (mono.data(), mono.data());
                bool ok = true;
                float peak = 0.f, side = 0.f;
                for (size_t i = 0; i < mono.size(); ++i)
                {
                    ok &= std::isfinite (mono[i])
                       && std::abs (mono[i] - (0.5f * l[i] + 0.5f * r[i])) < 1.e-6f;
                    peak = std::max (peak, std::abs (mono[i]));
                    side = std::max (side, std::abs (l[i] - r[i]));
                }
                ok &= peak > 0.001f && (pan == 0.f || side > 0.001f);
                std::printf ("mono fold pan %.1f %s\n", pan, ok ? "PASS" : "FAIL");
                ok ? ++pass : ++fail;
            }

            {
                auto c = std::make_unique<Core>();
                c->prepare (sr, block);
                RackSpec rack;
                rack.slotCount = 2;
                rack.slots[0] = defaultSlot ((int) FX::Type::delay);
                rack.slots[0].p[FX::delay::mix] = 0.65f;
                rack.slots[1] = defaultSlot ((int) FX::Type::reverb);
                rack.slots[1].p[FX::reverb::mix] = 0.65f;
                c->publishRack (rack);
                c->applyPending();
                c->noteOn (48, 0.8f);
                stepSec (*c, 0.5f);
                bool ok = c->getFeatures().rms > 0.001f && c->previewBusy();
                c->setSustainPedal (true);
                c->noteOff (48);
                ok &= c->previewBusy();
                c->allSoundOff();
                c->allSoundOff();
                std::vector<float> l (4097), r (4097);
                c->process (l.data(), r.data(), (int) l.size());
                ok &= ! c->previewBusy() && c->getFeatures().voices == 0;
                for (size_t i = 0; i < l.size(); ++i) ok &= l[i] == 0.f && r[i] == 0.f;
                // Unmute with silent sources. No previous rack history may return.
                for (auto id : { "oscA.on", "oscB.on", "sub.on" }) set (*c, id, 0.f);
                c->applyPending();
                c->noteOn (55, 0.8f);
                c->process (l.data(), r.data(), (int) l.size());
                for (size_t i = 0; i < l.size(); ++i) ok &= l[i] == 0.f && r[i] == 0.f;
                c->noteOff (55);
                ok &= ! c->previewBusy();
                set (*c, "oscA.on", 1.f);
                c->applyPending();
                c->noteOn (48, 0.8f);
                stepSec (*c, 0.2f);
                ok &= c->getFeatures().rms > 0.001f;
                std::printf ("All Sound Off clears pedal, delay and reverb %s\n", ok ? "PASS" : "FAIL");
                ok ? ++pass : ++fail;
            }

            for (bool keepKey : { false, true })
            {
                auto c = std::make_unique<Core>();
                c->prepare (sr, block);
                set (*c, "arp.on", 1.f);
                set (*c, "arp.latch", 1.f);
                set (*c, "arp.division", (float) E::arp_division::_1_16);
                c->applyPending();
                c->noteOn (48, 0.8f);
                if (keepKey) c->noteOn (55, 0.8f);
                stepSec (*c, 0.3f);
                c->noteOff (48);
                stepSec (*c, releaseSec);
                bool ok = c->getFeatures().voices > 0;
                set (*c, "arp.latch", 0.f);
                stepSec (*c, releaseSec);
                ok &= (c->getFeatures().voices > 0) == keepKey;
                if (keepKey) c->noteOff (55);
                stepSec (*c, releaseSec);
                ok &= c->getFeatures().voices == 0;
                std::printf ("unlatch with %d held %s\n", (int) keepKey, ok ? "PASS" : "FAIL");
                ok ? ++pass : ++fail;
            }

            {
                auto c = std::make_unique<Core>();
                c->prepare (sr, block);
                c->applyPending();
                c->noteOn (48, 0.8f);
                stepSec (*c, 0.2f);
                bool ok = c->getFeatures().voices == 1;
                set (*c, "arp.on", 1.f);
                c->applyPending();
                c->noteOn (48, 0.8f);
                c->noteOff (48); // no render between retrigger and release
                stepSec (*c, releaseSec);
                ok &= c->getFeatures().voices == 0;
                std::printf ("pre-arp same-pitch retrigger %s\n", ok ? "PASS" : "FAIL");
                ok ? ++pass : ++fail;
            }
            {
                auto c = std::make_unique<Core>();
                c->prepare (sr, block);
                set (*c, "kb.transpose", 12.f);
                c->applyPending();
                c->noteOn (24, 0.8f); // sounds at 36
                c->noteOn (36, 0.8f); // sounds at 48
                stepSec (*c, 0.2f);
                bool ok = c->getFeatures().voices == 2;
                c->noteOff (36);
                stepSec (*c, releaseSec);
                ok &= c->getFeatures().voices == 1;
                c->noteOff (24);
                stepSec (*c, releaseSec);
                ok &= c->getFeatures().voices == 0;
                std::printf ("raw pitch ownership %s\n", ok ? "PASS" : "FAIL");
                ok ? ++pass : ++fail;
            }

            {
                auto c = std::make_unique<Core>();
                c->prepare (sr, block);
                c->applyPending();
                c->noteOn (60, 0.8f);
                set (*c, "arp.on", 1.f);
                set (*c, "arp.range", 2.f);
                set (*c, "arp.division", (float) E::arp_division::_1_16);
                c->applyPending();
                c->noteOn (48, 0.8f);
                stepSec (*c, 0.6f); // generated upper octave gates must spare direct 60
                c->noteOff (48);
                stepSec (*c, releaseSec);
                bool ok = c->getFeatures().voices == 1 && c->previewBusy();
                c->noteOff (60);
                ok &= ! c->previewBusy();
                stepSec (*c, releaseSec);
                ok &= c->getFeatures().voices == 0;
                std::printf ("arp octave spares direct voice %s\n", ok ? "PASS" : "FAIL");
                ok ? ++pass : ++fail;
            }

            // (a) Hold 48 with arp off -> set arp.on -> release 48 -> voices returns to 0
            {
                Core c; c.prepare (sr, block);
                c.applyPending();
                c.noteOn (48, 0.8f);
                stepSec (c, 0.2f);
                const int heldV = c.getFeatures().voices;
                set (c, "arp.on", 1.f);
                stepSec (c, 0.2f);
                c.noteOff (48);
                stepSec (c, releaseSec);
                const int relV = c.getFeatures().voices;
                const bool ok = heldV == 1 && relV == 0;
                std::printf ("%-60s held %d -> released %d  %s\n", "arp switch on while note 48 held releases cleanly", heldV, relV, ok ? "PASS" : "FAIL");
                ok ? ++pass : ++fail;
            }

            // (b1) Page preview note 36 on -> arp.on applied -> timed noteOff -> voices returns to 0
            // (b2) arp.on applied -> page preview note 36 on -> timed noteOff -> voices returns to 0
            for (int order = 0; order < 2; ++order)
            {
                Core c; c.prepare (sr, block);
                c.applyPending();
                if (order == 0)
                {
                    c.noteOn (36, 0.88f);
                    stepSec (c, 0.05f);
                    set (c, "arp.on", 1.f);
                }
                else
                {
                    set (c, "arp.on", 1.f);
                    stepSec (c, 0.05f);
                    c.noteOn (36, 0.88f);
                }
                stepSec (c, 1.65f); // 1650 ms audition window
                const int midV = c.getFeatures().voices;
                c.noteOff (36);
                stepSec (c, releaseSec);
                const int endV = c.getFeatures().voices;
                const bool ok = midV >= 1 && endV == 0;
                std::printf ("%-60s order %d mid %d -> end %d  %s\n",
                    order == 0 ? "preview note 36 before arp.on releases to 0" : "preview note 36 after arp.on releases to 0",
                    order, midV, endV, ok ? "PASS" : "FAIL");
                ok ? ++pass : ++fail;
            }

            // (c1) Normal arp: hold with arp on steps and stops on release
            {
                Core c; c.prepare (sr, block);
                set (c, "arp.on", 1.f); set (c, "arp.division", (float) E::arp_division::_1_16);
                c.applyPending();
                c.noteOn (48, 0.8f); c.noteOn (55, 0.8f);
                stepSec (c, 0.35f);
                const int onV = c.getFeatures().voices;
                c.noteOff (48); c.noteOff (55);
                stepSec (c, releaseSec);
                const int offV = c.getFeatures().voices;
                const bool ok = onV >= 1 && offV == 0;
                std::printf ("%-60s held %d -> released %d  %s\n", "arp on steps and stops cleanly on release", onV, offV, ok ? "PASS" : "FAIL");
                ok ? ++pass : ++fail;
            }

            // (c2) Latch on still latches after physical key release
            {
                Core c; c.prepare (sr, block);
                set (c, "arp.on", 1.f); set (c, "arp.latch", 1.f); set (c, "arp.division", (float) E::arp_division::_1_16);
                c.applyPending();
                c.noteOn (48, 0.8f);
                stepSec (c, 0.25f);
                c.noteOff (48);
                stepSec (c, releaseSec);
                const int latchV = c.getFeatures().voices;
                const float latchRms = c.getFeatures().rms;
                const bool ok = latchV >= 1 && latchRms > 0.01f;
                std::printf ("%-60s after release voices %d rms %.3f  %s\n", "arp.latch keeps stepping after key release", latchV, latchRms, ok ? "PASS" : "FAIL");
                ok ? ++pass : ++fail;
            }

            // (d) Reverse switch: hold with arp on -> turn arp off -> release -> voices returns to 0
            {
                Core c; c.prepare (sr, block);
                set (c, "arp.on", 1.f); set (c, "arp.range", 2.f); set (c, "arp.division", (float) E::arp_division::_1_16);
                c.applyPending();
                c.noteOn (48, 0.8f);
                stepSec (c, 0.4f);
                set (c, "arp.on", 0.f);
                stepSec (c, 0.1f);
                c.noteOff (48);
                stepSec (c, releaseSec);
                const int endV = c.getFeatures().voices;
                const bool ok = endV == 0;
                std::printf ("%-60s end voices %d  %s\n", "arp switched off while key held releases to 0", endV, ok ? "PASS" : "FAIL");
                ok ? ++pass : ++fail;
            }

            // (e) Sustain pedal across arp.on switch: holds until pedal up, then releases to 0
            {
                Core c; c.prepare (sr, block);
                c.applyPending();
                c.noteOn (48, 0.8f);
                c.setSustainPedal (true);
                stepSec (c, 0.15f);
                set (c, "arp.on", 1.f);
                stepSec (c, 0.15f);
                c.noteOff (48);
                stepSec (c, releaseSec);
                const int pedDownV = c.getFeatures().voices;
                c.setSustainPedal (false);
                stepSec (c, releaseSec);
                const int pedUpV = c.getFeatures().voices;
                const bool ok = pedDownV == 1 && pedUpV == 0;
                std::printf ("%-60s pedalDown %d -> pedalUp %d  %s\n", "sustain pedal holds pre-arp note then releases on pedal up", pedDownV, pedUpV, ok ? "PASS" : "FAIL");
                ok ? ++pass : ++fail;
            }
        }

        // kb.scale quantization snaps C#3 (49, ~138.6 Hz) to C3 (~130.8 Hz) or D3 (~146.8 Hz) in C Major
        auto renderKbNote = [&] (int scaleEnum) {
            Core c; c.prepare (sr, block);
            set (c, "oscA.rand", 0.f); set (c, "oscA.wtPos", 0.f); set (c, "oscB.on", 0.f); set (c, "sub.on", 0.f); set (c, "analog.drift", 0.f);
            set (c, "kb.key", (float) E::kb_key::C); set (c, "kb.scale", (float) scaleEnum);
            c.applyPending(); c.noteOn (49, 0.8f); // C#3
            std::vector<float> l ((size_t) sr), r2 ((size_t) sr);
            for (int i = 0; i < (int) sr; i += block) c.process (l.data() + i, r2.data() + i, std::min (block, (int) sr - i));
            return measure (l, r2, sr);
        };
        const Metrics mChrom = renderKbNote (E::kb_scale::chromatic);
        const Metrics mMaj   = renderKbNote (E::kb_scale::major);
        const bool scaleOk = std::abs (mMaj.pitchHz - mChrom.pitchHz) > 5.f && (std::abs (mMaj.pitchHz - 130.8f) < 4.f || std::abs (mMaj.pitchHz - 146.8f) < 4.f);
        std::printf ("%-60s chromatic %.1f Hz -> C major %.1f Hz  %s\n", "kb.scale quantizes out-of-scale notes to key", mChrom.pitchHz, mMaj.pitchHz, scaleOk ? "PASS" : "FAIL");
        scaleOk ? ++pass : ++fail;
    }

    modRouteSweep (pass, fail);

    // Distortion dcBias shapes the wave without leaving a constant offset on the output.
    {
        auto distBias = [] (float bias) {
            Patch p; p.rack.slotCount = 1; p.rack.slots[0] = defaultSlot ((int) FX::Type::distortion);
            p.rack.slots[0].p[FX::distortion::dcBias] = bias; p.rack.slots[0].p[FX::distortion::drive] = 0.6f;
            return p;
        };
        auto meanAndRms = [] (const std::vector<float>& both, float fromFrac) {
            const size_t half = both.size() / 2, from = (size_t) ((float) half * fromFrac);
            double s = 0, e = 0; size_t n = 0;
            for (size_t k = from; k < half; ++k) { s += both[k] + both[half + k]; e += (double) both[k] * both[k] + (double) both[half + k] * both[half + k]; n += 2; }
            return std::pair { s / (double) n, std::sqrt (e / (double) n) };
        };
        RenderOpts o; o.heldSec = 1.0f; o.tailSec = 0.0f;
        auto peakOf = [] (const std::vector<float>& x) { float m = 0.f; for (float v : x) m = std::max (m, std::abs (v)); return m; };
        const float silPeakP = peakOf (renderPatch (distBias (1.f), Phrase::Silence, o)), silPeakN = peakOf (renderPatch (distBias (-1.f), Phrase::Silence, o));
        const bool silentOk = silPeakP < 1e-6f && silPeakN < 1e-6f;
        std::printf ("%-60s bias +1 peak %.2e, bias -1 peak %.2e  %s\n", "distortion dcBias with no note gives no output", silPeakP, silPeakN, silentOk ? "PASS" : "FAIL");
        silentOk ? ++pass : ++fail;
        const auto [noteMean, noteRms] = meanAndRms (renderPatch (distBias (1.f), Phrase::Held, o), 0.5f);
        const bool meanOk = std::abs (noteMean) < 0.02 * noteRms && noteRms > 0.01;
        std::printf ("%-60s mean %.2e rms %.4f  %s\n", "distortion dcBias with a note: output mean near zero", noteMean, noteRms, meanOk ? "PASS" : "FAIL");
        meanOk ? ++pass : ++fail;
    }

    // 50% velocity-to-amp sensitivity keeps normal MIDI controller touches full while preserving dynamics.
    {
        auto renderVelRms = [&] (float vel) {
            Core c; c.prepare (sr, block);
            set (c, "oscA.rand", 0.f); set (c, "oscA.wtPos", 0.f); set (c, "oscB.on", 0.f); set (c, "sub.on", 0.f);
            set (c, "analog.drift", 0.f); set (c, "analog.warmth", 0.f);
            c.applyPending(); c.noteOn (48, vel);
            std::vector<float> l ((size_t) (sr * 0.4f)), r2 ((size_t) (sr * 0.4f));
            for (int i = 0; i < (int) l.size(); i += block) c.process (l.data() + i, r2.data() + i, std::min (block, (int) l.size() - i));
            return measure (l, r2, sr).rms;
        };
        const float rSoft = renderVelRms (0.25f);
        const float rMid  = renderVelRms (0.50f);
        const float rHigh = renderVelRms (0.88f);
        const float rMax  = renderVelRms (1.00f);
        // Expected 0.5 + 0.5*vel: soft=0.625, mid=0.75, high=0.94, max=1.0
        const float ratioMidHigh = rMid / std::max (rHigh, 1e-6f);
        const bool velOk = rSoft > 0.01f && rSoft < rMid && rMid < rHigh && rHigh < rMax
            && ratioMidHigh > 0.72f && ratioMidHigh < 0.86f;
        std::printf ("%-60s soft %.4f mid %.4f high %.4f max %.4f (mid/high %.3f)  %s\n",
            "velocity-to-amp keeps normal MIDI playing full and expressive", rSoft, rMid, rHigh, rMax, ratioMidHigh, velOk ? "PASS" : "FAIL");
        velOk ? ++pass : ++fail;
    }

    std::printf ("\n%d passed, %d failed\n", pass, fail);
    return fail == 0 ? 0 : 1;
}
