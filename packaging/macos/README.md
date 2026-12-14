# EVO macOS installer and shared web assets

`packaging/macos/` packages staged EVO macOS bundles into a single quarantine-free `EVO-<version>-macOS-installer.pkg` using Apple's native `pkgbuild` + `productbuild` toolchain (following the `HYDRATE` / `NeuralNote` multi-component pattern).

## 1. Installer Pipeline (`build_pkg.sh` + `distribution.xml`)

### Install Targets
- **Standalone (`com.evoix.evo.pkg.app`)**: `/Applications/EVO.app`
- **VST3 (`com.evoix.evo.pkg.vst3`)**: `/Library/Audio/Plug-Ins/VST3/EVO.vst3`
- **Audio Unit (`com.evoix.evo.pkg.au`, optional)**: `/Library/Audio/Plug-Ins/Components/EVO.component` (included automatically when staged; omitted cleanly from the installer choices when absent)
- **Shared web assets** (`com.evoix.evo.pkg.assets`) install to `/Library/Application Support/EVO/assets/<version>/` as a hidden, always-selected component.

Each bundle component `.pkg` is built with `BundleIsRelocatable = false` and `BundleHasStrictIdentifier = true` so macOS `Installer.app` always installs into `/Applications` and `/Library/Audio/Plug-Ins/{VST3,Components}` instead of relocating over local developer build folders.

### Quarantine-Free Staging & Signing
1. Copies staged bundles into a temporary `mktemp` workspace via `ditto --noextattr --norsrc` with `COPYFILE_DISABLE=1` and `COPY_EXTENDED_ATTRIBUTES_DISABLE=1` so the input staging folder is never modified.
2. Removes `Contents/Resources/web` from the temporary copies, strips AppleDouble `._*` forks and `.DS_Store` files, runs `xattr -cr` across each bundle, and normalizes POSIX permissions (`u+rwX,go+rX,go-w`).
3. Re-signs every bundle:
   - **Default (local / CI unsigned)**: ad-hoc signs (`codesign --force --deep --sign -`) and verifies with `codesign --verify --deep --strict`.
   - **Release**: when `DEVELOPER_ID_APPLICATION` and `DEVELOPER_ID_INSTALLER` are set in the environment, signs bundles with hardened runtime + secure timestamp and signs the synthesized `.pkg` (never echoing or logging secret environment values). Optional `--notarize` submits via `xcrun notarytool` (`NOTARYTOOL_KEYCHAIN_PROFILE` or Apple ID env vars) and staples the ticket.

### Usage

```sh
# Unsigned / ad-hoc signed universal installer from a staging directory:
packaging/macos/build_pkg.sh \
  --stage-dir build/universal/candidate \
  --assets-dir build/universal/web_assets \
  --require-universal \
  --out-dir build/pkg

# Explicit paths (with optional AU component):
packaging/macos/build_pkg.sh \
  --app path/to/EVO.app \
  --vst3 path/to/EVO.vst3 \
  --au path/to/EVO.component \
  --assets-dir path/to/web_assets

# Syntax validation (no build required):
bash -n packaging/macos/build_pkg.sh
xmllint --noout packaging/macos/distribution.xml
```

---

## 2. Shared web assets

CMake stages `web/manifest.txt` as `<build>/web_assets/manifest.txt` and copies each source path once. The two URLs `juce.js` and `web/juce.js` use the same file. A normal development build copies this tree to each bundle's `Contents/Resources/web` before JUCE signs or copies the plug-in.

For a package build, skip those local copies and keep plug-ins out of the user's Library.

```sh
cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release \
  -DJUCE_COPY_PLUGIN_AFTER_BUILD=OFF -DEVO_BUNDLE_LOCAL_ASSETS=OFF
cmake --build build --target EVO_Standalone EVO_VST3 EVO_AU -j 4
packaging/macos/build_pkg.sh --stage-dir build/EVO_artefacts/Release \
  --assets-dir build/web_assets --out-dir build/pkg
```

The packager takes `--assets-dir` first, then the app's local copy, then the CMake staging directory. It checks each bundle's `CFBundleShortVersionString` against the package version and includes only the manifest and its listed files. Directories have mode `0755` and files have mode `0644`.

At startup each editor selects the first complete manifest in this order.

1. `<bundle>/Contents/Resources/web/`
2. `/Library/Application Support/EVO/assets/<version>/`
3. `~/Library/Application Support/EVO/assets/<version>/`

The editor reads individual files on demand and uses the MIME types in the manifest. A bundle built with local assets disabled needs the matching shared directory to display its UI. Set `EVO_BUNDLE_LOCAL_ASSETS=ON` again to run directly from the build tree.

### Measured arm64 Release sizes

For version 0.0.1, the three-format installer shrank from 161,794,492 to 58,569,868 bytes. The expanded payloads below count file bytes, excluding filesystem allocation overhead.

| Payload | Embedded bytes | Shared bytes |
|---|---:|---:|
| Standalone | 59,751,696 | 6,304,864 |
| VST3 | 59,143,649 | 5,713,569 |
| Audio Unit | 59,088,993 | 5,658,865 |
| Manifest and 49 unique files | 0 | 53,306,517 |
| Total | 177,984,338 | 70,983,815 |
