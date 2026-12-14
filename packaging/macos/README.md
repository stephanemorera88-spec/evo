# EVO macOS `.pkg` Installer Pipeline & Asset Deduplication Plan

`packaging/macos/` packages staged EVO macOS bundles into a single quarantine-free `EVO-<version>-macOS-installer.pkg` using Apple's native `pkgbuild` + `productbuild` toolchain (following the `HYDRATE` / `NeuralNote` multi-component pattern).

## 1. Installer Pipeline (`build_pkg.sh` + `distribution.xml`)

### Install Targets
- **Standalone (`com.evoix.evo.pkg.app`)**: `/Applications/EVO.app`
- **VST3 (`com.evoix.evo.pkg.vst3`)**: `/Library/Audio/Plug-Ins/VST3/EVO.vst3`
- **Audio Unit (`com.evoix.evo.pkg.au`, optional)**: `/Library/Audio/Plug-Ins/Components/EVO.component` (included automatically when staged; omitted cleanly from the installer choices when absent)

Each component `.pkg` is built with `BundleIsRelocatable = false` and `BundleHasStrictIdentifier = true` so macOS `Installer.app` always installs into `/Applications` and `/Library/Audio/Plug-Ins/{VST3,Components}` instead of relocating over local developer build folders.

### Quarantine-Free Staging & Signing
1. Copies staged bundles into a temporary `mktemp` workspace via `ditto --noextattr --norsrc` with `COPYFILE_DISABLE=1` and `COPY_EXTENDED_ATTRIBUTES_DISABLE=1` so the input staging folder is never modified.
2. Removes AppleDouble `._*` forks and `.DS_Store` files, runs `xattr -cr` across each bundle, and normalizes POSIX permissions (`u+rwX,go+rX,go-w`).
3. Re-signs every bundle:
   - **Default (local / CI unsigned)**: ad-hoc signs (`codesign --force --deep --sign -`) and verifies with `codesign --verify --deep --strict`.
   - **Release**: when `DEVELOPER_ID_APPLICATION` and `DEVELOPER_ID_INSTALLER` are set in the environment, signs bundles with hardened runtime + secure timestamp and signs the synthesized `.pkg` (never echoing or logging secret environment values). Optional `--notarize` submits via `xcrun notarytool` (`NOTARYTOOL_KEYCHAIN_PROFILE` or Apple ID env vars) and staples the ticket.

### Usage

```sh
# Unsigned / ad-hoc signed universal installer from a staging directory:
packaging/macos/build_pkg.sh \
  --stage-dir build/universal/candidate \
  --version 0.0.2 \
  --require-universal \
  --out-dir build/pkg

# Explicit paths (with optional AU component):
packaging/macos/build_pkg.sh \
  --app path/to/EVO.app \
  --vst3 path/to/EVO.vst3 \
  --au path/to/EVO.component \
  --version 0.0.2

# Syntax validation (no build required):
bash -n packaging/macos/build_pkg.sh
xmllint --noout packaging/macos/distribution.xml
```

---

## 2. `BinaryData` Measurement & Deduplication Plan (Avoiding >320 MB with AU)

### Measured Embedded Asset Sizes (`web/manifest.txt` -> `EvoWebAssets`)

`CMakeLists.txt` currently stages all 35 entries from `web/manifest.txt` into `juce_add_binary_data(EvoWebAssets ...)`:

| Asset (`urlPath`) | Source (`srcPath`) | Exact Size (Bytes) | MiB | MB (Decimal) | Share |
|---|---|---:|---:|---:|---:|
| `creatures/alive-forms/forms.mp4` | `creatures/alive-forms/forms.mp4` | 25,695,210 | 24.50 | 25.70 | 48.50% |
| `creatures/alive/states.mp4` | `creatures/alive/states.mp4` | 24,173,978 | 23.05 | 24.17 | 45.63% |
| `creatures/alive-3d/engine.bundle.js` | `creatures/alive-3d/engine.bundle.js` | 669,851 | 0.64 | 0.67 | 1.26% |
| `creatures/alive-3d/organism.glb` | `creatures/alive-3d/organism.glb` | 587,084 | 0.56 | 0.59 | 1.11% |
| `creatures/alive-glow/effects.bundle.js` | `creatures/alive-glow/effects.bundle.js` | 534,502 | 0.51 | 0.53 | 1.01% |
| `creatures/glass/albedo.jpg` | `creatures/glass/albedo.jpg` | 506,018 | 0.48 | 0.51 | 0.96% |
| `params.json` | `lang/schema/params.json` | 217,429 | 0.21 | 0.22 | 0.41% |
| `web/analog-console.js` | `web/analog-console.js` | 135,117 | 0.13 | 0.14 | 0.26% |
| `lang/grammar.mjs` + `lang/validate.mjs` | `lang/*.mjs` (2 files) | 139,693 | 0.13 | 0.14 | 0.26% |
| `juce.js` + `web/juce.js` (staged twice) | `web/juce.js` (duplicate staging) | 39,544 | 0.04 | 0.04 | 0.07% |
| Remaining 24 HTML/CSS/JS/JPG assets | `web/`, `lang/`, `creatures/` | 275,987 | 0.26 | 0.28 | 0.52% |
| **Total `EvoWebAssets` payload (35 entries)** | **34 unique files** | **52,974,413** | **50.52** | **52.97** | **100.00%** |

Key findings from the `dcce925` universal (`x86_64` + `arm64`) build:
1. **`forms.mp4` (25.70 MB) + `states.mp4` (24.17 MB) = 49.87 MB (94.14%)** of the entire web payload; `alive-3d` + `alive-glow` + `glass` + `params.json` + all JS/CSS/HTML combined are only **3.11 MB (5.86%)**.
2. **6x multiplication across universal formats**: `juce_add_binary_data` compiles every byte into C++ `const char[]` arrays inside `libEvoWebAssets.a`. In a universal (`x86_64` + `arm64`) build, `libEvoWebAssets.a` is **101 MiB (105.9 MB)** because both CPU slices embed identical read-only asset tables:
   - Measured `EVO.app` (universal `dcce925`): **114.2 MiB (119.8 MB)**
   - Measured `EVO.vst3` (universal `dcce925`): **113.1 MiB (118.6 MB)**
   - Projected with `EVO.component` (AU): **~340.5 MiB (~357.0 MB) installed** (6 copies of `forms.mp4` and `states.mp4`), and **~325 MB `.pkg`** because H.264 `.mp4` streams are already entropy-compressed and barely shrink under `xar`/zlib.

### Recommended Cleanest Deduplication Architecture

Replace C++ `BinaryData` embedding with a **single shared arch-independent asset folder** installed once by the `.pkg`, with an automatic bundle-local fallback for `cmake --build` dev workflows:

1. **Install web assets once to `/Library/Application Support/EVO/assets/<version>/`** via a fourth component package (`com.evoix.evo.pkg.assets`, hidden `selected="true"` choice in `distribution.xml`):
   - Stages `web/manifest.txt` and the 34 unique source files (**50.52 MiB / 52.97 MB** total, 1 copy on disk, architecture-independent).
   - Readable by Standalone, VST3, and Logic Pro out-of-process AU (`AUHostingServiceXPC`) without extra entitlements.
2. **Thin file-backed `EvoEditor::getResource()` lookup** (UI message thread only; zero audio-thread touch):
   - Resolve asset root once in `EvoEditor` construction in priority order:
     1. `<bundle>/Contents/Resources/web/` (populated via symlink or copy during local `COPY_PLUGIN_AFTER_BUILD` dev builds so `cmake --build` works without running the `.pkg` installer, while still avoiding 2x `arm64`+`x86_64` Mach-O duplication).
     2. `/Library/Application Support/EVO/assets/<PROJECT_VERSION>/`
     3. `~/Library/Application Support/EVO/assets/<PROJECT_VERSION>/`
   - Parse `manifest.txt` (`urlPath|srcPath|mime`) once into a `std::unordered_map<juce::String, AssetEntry>` and read requested files on demand with `juce::File::loadFileAsData`.
3. **Stop linking `EvoWebAssets` (`juce_add_binary_data`) into `EVO`**:
   - Eliminates `libEvoWebAssets.a` (101 MiB) and cuts C++ link memory/time dramatically.
   - Also eliminates the duplicate `web/juce.js` staging (19,772 B) automatically since both `juce.js` and `web/juce.js` URL rows point to the same `srcPath` (`web/juce.js`).

### Size Impact Summary (Universal `x86_64` + `arm64`, App + VST3 + AU)

| Packaging Layout | Copies of Assets | Installed Total | `.pkg` Size (est.) |
|---|---:|---:|---:|
| Current: `juce_add_binary_data` in App + VST3 + AU | 6x (2 slices x 3 targets) | ~340.5 MiB (~357 MB) | ~325 MB |
| Bundle-local `Contents/Resources/web` per target (no `BinaryData`) | 3x (1 copy x 3 targets) | ~189.0 MiB (~198 MB) | ~172 MB |
| **Recommended: Shared `/Library/Application Support/EVO/assets/<ver>`** | **1x (shared across all 3)** | **~88.0 MiB (~92 MB)** | **~68 MB** |
