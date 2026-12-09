// Every clause of a move is heard. Build and run from the repo root:
//   node lang/move-cases.mjs > build/move_cases.txt
//   clang++ -std=c++20 -O2 -I dsp dsp/test/move_render_test.cpp -o build/move_render_test && ./build/move_render_test build/move_cases.txt
//
// Each case holds two patches in the engine's numeric form (S index value, K slot, R row), written by
// lang/move-cases.mjs. Both are rendered on fresh Cores (held C3 0.4 s, 1.2 s tail) and compared with the
// tolerance the sweeps use. A CASE whose two renders match is SILENT and fails the run; a SAME case must match.
// An UP case fails if the spectral centroid of B (held portion) is below A's, a DOWN case if it is above.
#include "test_common.h"
#include <fstream>
#include <sstream>

struct EnginePatch { std::vector<std::pair<int, float>> s; RackSpec rack; };

static std::vector<float> renderEngine (const EnginePatch& p)
{
    RenderOpts o; auto c = std::make_unique<Core>(); c->prepare (o.sr, o.block);
    for (auto& [i, v] : p.s) c->setParamTarget (i, v, 0.f);
    c->applyPending(); c->publishRack (p.rack);
    const int held = (int) (o.sr * o.heldSec), len = held + (int) (o.sr * o.tailSec);
    std::vector<float> L ((size_t) len), R ((size_t) len);
    c->noteOn (o.note, 0.8f); runCore (*c, L, R, 0, held, o.block); c->noteOff (o.note); runCore (*c, L, R, held, len, o.block);
    std::vector<float> both (L); both.insert (both.end(), R.begin(), R.end()); return both;
}

int main (int argc, char** argv)
{
    if (argc < 2) { std::printf ("usage: move_render_test <cases file from lang/move-cases.mjs>\n"); return 2; }
    std::ifstream in (argv[1]);
    if (! in) { std::printf ("cannot open %s\n", argv[1]); return 2; }
    std::string line, name; EnginePatch a, b; EnginePatch* cur = nullptr; bool expectSame = false; int centroidDir = 0;
    int n = 0, silent = 0, differs = 0, wrongWay = 0, nonfinite = 0;
    auto heldCentroid = [] (const std::vector<float>& both) {
        const RenderOpts o; const size_t half = both.size() / 2, held = (size_t) (o.sr * o.heldSec);
        const std::vector<float> L (both.begin(), both.begin() + (long) held), R (both.begin() + (long) half, both.begin() + (long) (half + held));
        return measure (L, R, o.sr).centroidHz;
    };
    while (std::getline (in, line))
    {
        if (line.rfind ("CASE ", 0) == 0 || line.rfind ("SAME ", 0) == 0) { expectSame = line[0] == 'S'; centroidDir = 0; name = line.substr (5); a = {}; b = {}; cur = nullptr; continue; }
        if (line.rfind ("UP ", 0) == 0 || line.rfind ("DOWN ", 0) == 0) { expectSame = false; centroidDir = line[0] == 'U' ? 1 : -1; name = line.substr (line.find (' ') + 1); a = {}; b = {}; cur = nullptr; continue; }
        if (line == "A") { cur = &a; continue; }
        if (line == "B") { cur = &b; continue; }
        if (line == "END")
        {
            const auto ra = renderEngine (a), rb = renderEngine (b);
            bool finite = true; for (float x : ra) if (! std::isfinite (x)) finite = false; for (float x : rb) if (! std::isfinite (x)) finite = false;
            const double rel = relDiff (ra, rb); ++n;
            if (expectSame) { if (audible (rel)) ++differs; }
            else if (! audible (rel)) ++silent;
            if (! finite) ++nonfinite;
            if (centroidDir != 0)
            {
                const float ca = heldCentroid (ra), cb = heldCentroid (rb);
                const bool wrong = centroidDir > 0 ? cb < ca : cb > ca;
                if (wrong) ++wrongWay;
                std::printf ("%-110s centroid %.0f Hz -> %.0f Hz  %s\n", name.c_str(), ca, cb, wrong ? (centroidDir > 0 ? "DARKER, FAIL" : "BRIGHTER, FAIL") : "ok");
            }
            std::printf ("%-110s rel diff %.3e  %s%s%s\n", name.c_str(), rel, audible (rel) ? "AUDIBLE" : "SILENT", expectSame ? " (expected the same)" : "", finite ? "" : " NONFINITE");
            continue;
        }
        if (! cur || line.empty()) continue;
        std::istringstream ss (line); char kind; ss >> kind;
        if (kind == 'S') { int i; float v; ss >> i >> v; cur->s.push_back ({ i, v }); }
        else if (kind == 'K') { RackSpec::Slot s; int np; ss >> s.type >> s.bus >> s.band >> np; for (int k = 0; k < np && k < FX::kMaxSlotParams; ++k) ss >> s.p[k]; if (cur->rack.slotCount < kMaxSlots) cur->rack.slots[cur->rack.slotCount++] = s; }
        else if (kind == 'R') { RackSpec::Row r; int byp; ss >> r.source >> r.target >> r.amount >> r.curve >> r.aux >> byp; r.bypass = byp != 0; if (cur->rack.rowCount < kMaxRows) cur->rack.rows[cur->rack.rowCount++] = r; }
    }
    const bool ok = n > 0 && silent == 0 && differs == 0 && wrongWay == 0 && nonfinite == 0;
    std::printf ("\nmove clauses: %d cases rendered, %d silent, %d that should match differ, %d centroid the wrong way, %d non-finite  %s\n", n, silent, differs, wrongWay, nonfinite, ok ? "PASS" : "FAIL");
    return ok ? 0 : 1;
}
