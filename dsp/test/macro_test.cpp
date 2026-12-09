// The default macros: heard, distinct, neutral at 0 and under 0 dBFS. Build and run from the repo root:
//   node lang/macro-cases.mjs > build/macro_cases.txt
//   clang++ -std=c++20 -O2 -I dsp dsp/test/macro_test.cpp -o build/macro_test && ./build/macro_test build/macro_cases.txt
//
// Cases come from lang/macro-cases.mjs in the engine's numeric form (S index value, K slot, R row). A SAME case fails if
// its two renders differ by more than the sweeps' tolerance, a CASE if they do not. The B renders of the eight
// "macro N ... alone" cases must differ from each other pairwise. A PEAK case renders a held C3 and a C major chord and fails above 0 dBFS or on a
// non-finite sample. A PLUGIN case holds the language layer's fresh patch on the engine defaults, with the macro values
// it sets; it must render the same as the engine defaults with freshRack() and the macro values (what EvoProcessor starts from).
#include "test_common.h"
#include <fstream>
#include <sstream>

struct EnginePatch { std::vector<std::pair<int, float>> s; RackSpec rack; };

static std::vector<float> renderEngine (const EnginePatch& e, Phrase ph)
{
    Patch p; p.rack = e.rack;
    for (auto& [i, v] : e.s) p.statics.push_back ({ kParams[i].id, v });
    return renderPatch (p, ph);
}

int main (int argc, char** argv)
{
    if (argc < 2) { std::printf ("usage: macro_test <cases file from lang/macro-cases.mjs>\n"); return 2; }
    std::ifstream in (argv[1]);
    if (! in) { std::printf ("cannot open %s\n", argv[1]); return 2; }
    std::string line, kind, name; EnginePatch a, b; EnginePatch* cur = nullptr;
    int n = 0, silent = 0, differs = 0, loud = 0, nonfinite = 0, alike = 0;
    std::vector<std::pair<std::string, std::vector<float>>> alone;
    while (std::getline (in, line))
    {
        if (line.rfind ("SAME ", 0) == 0 || line.rfind ("CASE ", 0) == 0 || line.rfind ("PEAK ", 0) == 0) { kind = line.substr (0, 4); name = line.substr (5); a = {}; b = {}; cur = nullptr; continue; }
        if (line.rfind ("PLUGIN ", 0) == 0) { kind = "PLUGIN"; name = line.substr (7); a = {}; b = {}; cur = nullptr; continue; }
        if (line == "A") { cur = &a; continue; }
        if (line == "B") { cur = &b; continue; }
        if (line == "END")
        {
            ++n;
            if (kind == "PEAK")
            {
                for (auto ph : { Phrase::Held, Phrase::Chord })
                {
                    const auto r = renderEngine (a, ph); float peak = 0.f; bool finite = true;
                    for (float x : r) { if (! std::isfinite (x)) finite = false; else peak = std::max (peak, std::abs (x)); }
                    if (! finite) ++nonfinite; if (peak > 1.f) ++loud;
                    std::printf ("%-90s %-5s peak %6.2f dBFS%s%s\n", name.c_str(), ph == Phrase::Held ? "held" : "chord", 20.0 * std::log10 (peak + 1e-12), peak > 1.f ? "  OVER 0 dBFS" : "", finite ? "" : "  NONFINITE");
                }
                continue;
            }
            if (kind == "PLUGIN")
            {
                b = {}; b.rack = freshRack();
                for (int k = 0; k < Fresh::kNumStatics; ++k) b.s.push_back ({ Fresh::kStaticIndex[k], Fresh::kStaticValue[k] });
                for (auto& [i, v] : a.s) if (std::string (kParams[i].id).rfind ("macro", 0) == 0) b.s.push_back ({ i, v });
                kind = "SAME";
            }
            const auto ra = renderEngine (a, Phrase::Held), rb = renderEngine (b, Phrase::Held);
            const double rel = relDiff (ra, rb);
            if (kind == "SAME") { if (audible (rel)) ++differs; }
            else { if (! audible (rel)) ++silent; if (name.find (" alone") != std::string::npos) alone.push_back ({ name, rb }); }
            std::printf ("%-90s rel diff %.3e  %s%s\n", name.c_str(), rel, audible (rel) ? "AUDIBLE" : "SILENT", kind == "SAME" ? " (expected the same)" : "");
            continue;
        }
        if (! cur || line.empty()) continue;
        std::istringstream ss (line); char k; ss >> k;
        if (k == 'S') { int i; float v; ss >> i >> v; cur->s.push_back ({ i, v }); }
        else if (k == 'K') { RackSpec::Slot s; int np; ss >> s.type >> s.bus >> s.band >> np; for (int q = 0; q < np && q < FX::kMaxSlotParams; ++q) ss >> s.p[q]; if (cur->rack.slotCount < kMaxSlots) cur->rack.slots[cur->rack.slotCount++] = s; }
        else if (k == 'R') { RackSpec::Row r; int byp; ss >> r.source >> r.target >> r.amount >> r.curve >> r.aux >> byp; r.bypass = byp != 0; if (cur->rack.rowCount < kMaxRows) cur->rack.rows[cur->rack.rowCount++] = r; }
    }
    for (size_t i = 0; i < alone.size(); ++i)
        for (size_t j = i + 1; j < alone.size(); ++j)
            if (! audible (relDiff (alone[i].second, alone[j].second))) { ++alike; std::printf ("  ALIKE: %s and %s render the same\n", alone[i].first.c_str(), alone[j].first.c_str()); }
    const bool ok = n > 0 && alone.size() == 8 && silent + differs + alike + loud + nonfinite == 0;
    std::printf ("\nmacros: %d cases rendered, %d silent, %d that should match differ, %d pairs alike, %d over 0 dBFS, %d non-finite  %s\n", n, silent, differs, alike, loud, nonfinite, ok ? "PASS" : "FAIL");
    return ok ? 0 : 1;
}
