#!/usr/bin/env bash
# Quarantine-free macOS .pkg installer builder for EVO (pkgbuild + productbuild).
#
# Accepts staged EVO.app, EVO.vst3, and optional EVO.component (AU), strips
# extended attributes (xattr -cr) and AppleDouble ._* forks, ad-hoc signs (or
# signs with Developer ID when environment variables are set, never reading or
# printing secrets), and builds EVO-<version>-macOS-installer.pkg installing to:
#   - /Applications/EVO.app
#   - /Library/Audio/Plug-Ins/VST3/EVO.vst3
#   - /Library/Audio/Plug-Ins/Components/EVO.component (when staged)
#   - /Library/Application Support/EVO/assets/<version>/

set -euo pipefail

# Prevent macOS archiving tools from synthesizing AppleDouble ._* resource forks.
export COPYFILE_DISABLE=1
export COPY_EXTENDED_ATTRIBUTES_DISABLE=1

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
DIST_TEMPLATE="${SCRIPT_DIR}/distribution.xml"

usage() {
    cat <<'EOF'
Usage:
  packaging/macos/build_pkg.sh [options]

Options:
  --stage-dir <dir>       Directory holding staged EVO.app, EVO.vst3, and optional EVO.component
                          (also searches Standalone/, VST3/, AU/ subdirectories).
  --app <path>            Explicit path to EVO.app.
  --vst3 <path>           Explicit path to EVO.vst3.
  --au <path>             Optional explicit path to EVO.component.
  --assets-dir <dir>      Staged web_assets directory (defaults to the app's
                          Resources/web or the CMake build's web_assets).
  --version <ver>         Package version (default: EVO_VERSION env or CMakeLists.txt version).
  --out-dir <dir>         Output directory (default: <repo>/build/pkg).
  --require-universal     Fail unless each bundle binary contains both x86_64 and arm64 slices.
  --notarize              Submit signed .pkg for Apple notarization and staple ticket.
  -h, --help              Show this help message.

Signing & Notarization Environment Variables (optional, never printed):
  DEVELOPER_ID_APPLICATION   codesign identity for .app / .vst3 / .component (hardened runtime).
                             When unset, bundles are ad-hoc signed (-).
  DEVELOPER_ID_INSTALLER     productbuild identity for the .pkg installer.
                             When unset, builds an unsigned signable .pkg.
  NOTARYTOOL_KEYCHAIN_PROFILE Keychain profile name for xcrun notarytool (used with --notarize).
  APPLE_ID                   Fallback Apple ID for notarytool when profile is unset.
  APPLE_TEAM_ID              Fallback Team ID for notarytool when profile is unset.
  APPLE_APP_SPECIFIC_PASSWORD Fallback app-specific password for notarytool when profile is unset.
EOF
}

die() {
    printf 'error: %s\n' "$*" >&2
    exit 1
}

detect_default_version() {
    if [[ -n "${EVO_VERSION:-}" ]]; then
        printf '%s' "${EVO_VERSION}"
        return 0
    fi
    local cmake_file="${REPO_ROOT}/CMakeLists.txt"
    if [[ -f "${cmake_file}" ]]; then
        local ver
        ver="$(sed -nE 's/^[[:space:]]*project\([[:space:]]*EVO[[:space:]]+VERSION[[:space:]]+([0-9]+\.[0-9]+\.[0-9]+).*\).*/\1/p' "${cmake_file}" | head -n 1)"
        if [[ -n "${ver}" ]]; then
            printf '%s' "${ver}"
            return 0
        fi
    fi
    printf '0.0.1'
}

STAGE_DIR=""
APP_PATH=""
VST3_PATH=""
AU_PATH=""
ASSETS_DIR=""
VERSION="$(detect_default_version)"
OUT_DIR="${REPO_ROOT}/build/pkg"
REQUIRE_UNIVERSAL=0
NOTARIZE=0

while [[ $# -gt 0 ]]; do
    case "$1" in
        --stage-dir)
            [[ $# -ge 2 ]] || die "--stage-dir requires an argument"
            STAGE_DIR="$2"
            shift 2
            ;;
        --app)
            [[ $# -ge 2 ]] || die "--app requires an argument"
            APP_PATH="$2"
            shift 2
            ;;
        --vst3)
            [[ $# -ge 2 ]] || die "--vst3 requires an argument"
            VST3_PATH="$2"
            shift 2
            ;;
        --au)
            [[ $# -ge 2 ]] || die "--au requires an argument"
            AU_PATH="$2"
            shift 2
            ;;
        --assets-dir)
            [[ $# -ge 2 ]] || die "--assets-dir requires an argument"
            ASSETS_DIR="$2"
            shift 2
            ;;
        --version)
            [[ $# -ge 2 ]] || die "--version requires an argument"
            VERSION="$2"
            shift 2
            ;;
        --out-dir)
            [[ $# -ge 2 ]] || die "--out-dir requires an argument"
            OUT_DIR="$2"
            shift 2
            ;;
        --require-universal)
            REQUIRE_UNIVERSAL=1
            shift
            ;;
        --notarize)
            NOTARIZE=1
            shift
            ;;
        -h|--help)
            usage
            exit 0
            ;;
        *)
            die "unknown option: $1 (run with --help for usage)"
            ;;
    esac
done

if [[ ! "${VERSION}" =~ ^[0-9]+\.[0-9]+\.[0-9]+([.-][A-Za-z0-9]+)*$ ]]; then
    die "invalid version '${VERSION}'"
fi

[[ -f "${DIST_TEMPLATE}" ]] || die "missing distribution template: ${DIST_TEMPLATE}"

resolve_from_stage_dir() {
    local base="$1"
    shift
    local rel
    for rel in "$@"; do
        if [[ -d "${base}/${rel}" ]]; then
            printf '%s' "${base}/${rel}"
            return 0
        fi
    done
    return 1
}

if [[ -n "${STAGE_DIR}" ]]; then
    [[ -d "${STAGE_DIR}" ]] || die "stage directory does not exist: ${STAGE_DIR}"
    if [[ -z "${APP_PATH}" ]]; then
        APP_PATH="$(resolve_from_stage_dir "${STAGE_DIR}" "EVO.app" "Standalone/EVO.app" "Release/Standalone/EVO.app" || true)"
    fi
    if [[ -z "${VST3_PATH}" ]]; then
        VST3_PATH="$(resolve_from_stage_dir "${STAGE_DIR}" "EVO.vst3" "VST3/EVO.vst3" "Release/VST3/EVO.vst3" || true)"
    fi
    if [[ -z "${AU_PATH}" ]]; then
        AU_PATH="$(resolve_from_stage_dir "${STAGE_DIR}" "EVO.component" "AU/EVO.component" "Release/AU/EVO.component" || true)"
    fi
fi

[[ -n "${APP_PATH}" && -d "${APP_PATH}" ]] || die "missing staged EVO.app (pass --stage-dir or --app)"
[[ -n "${VST3_PATH}" && -d "${VST3_PATH}" ]] || die "missing staged EVO.vst3 (pass --stage-dir or --vst3)"
if [[ -n "${AU_PATH}" && ! -d "${AU_PATH}" ]]; then
    die "--au path does not exist: ${AU_PATH}"
fi

for tool in ditto xattr codesign pkgbuild productbuild plutil xmllint lipo python3; do
    command -v "${tool}" >/dev/null 2>&1 || die "required macOS tool not found: ${tool}"
done

for bundle in "${APP_PATH}" "${VST3_PATH}" "${AU_PATH}"; do
    [[ -n "${bundle}" ]] || continue
    bundle_version="$(plutil -extract CFBundleShortVersionString raw -o - "${bundle}/Contents/Info.plist")" \
        || die "cannot read CFBundleShortVersionString from ${bundle}"
    [[ "${bundle_version}" == "${VERSION}" ]] \
        || die "version mismatch: ${bundle} is ${bundle_version}, shared assets require ${VERSION}"
done

if [[ -z "${ASSETS_DIR}" ]]; then
    if [[ -f "${APP_PATH}/Contents/Resources/web/manifest.txt" ]]; then
        ASSETS_DIR="${APP_PATH}/Contents/Resources/web"
    elif [[ -n "${STAGE_DIR}" ]]; then
        ASSETS_DIR="$(resolve_from_stage_dir "${STAGE_DIR}" web_assets ../web_assets ../../web_assets || true)"
    fi
fi
[[ -n "${ASSETS_DIR}" && -f "${ASSETS_DIR}/manifest.txt" ]] \
    || die "missing shared web assets: pass --assets-dir <build>/web_assets"

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/evo-pkg-build.XXXXXX")"
cleanup() {
    rm -rf "${WORK_DIR}"
}
trap cleanup EXIT

PKGS_DIR="${WORK_DIR}/pkgs"
mkdir -p "${PKGS_DIR}" "${OUT_DIR}"

if [[ -n "${DEVELOPER_ID_APPLICATION:-}" ]]; then
    printf 'Bundle signing mode: Developer ID Application (hardened runtime)\n'
else
    printf 'Bundle signing mode: ad-hoc (-)\n'
fi

if [[ -n "${DEVELOPER_ID_INSTALLER:-}" ]]; then
    printf 'Installer signing mode: Developer ID Installer\n'
else
    printf 'Installer signing mode: unsigned (signable with productsign)\n'
fi

stage_clean_sign_and_package() {
    local key="$1"
    local src_bundle="$2"
    local bundle_name="$3"
    local pkg_id="$4"
    local install_location="$5"
    local pkg_filename="$6"

    local payload_dir="${WORK_DIR}/payload/${key}"
    local staged_bundle="${payload_dir}/${bundle_name}"
    local bin_path="${staged_bundle}/Contents/MacOS/EVO"
    local comp_plist="${WORK_DIR}/${key}-component.plist"
    local out_pkg="${PKGS_DIR}/${pkg_filename}"

    mkdir -p "${payload_dir}"

    # Copy without extended attributes or resource forks, leaving source untouched.
    ditto --noextattr --norsrc "${src_bundle}" "${staged_bundle}"
    # Strip only the temporary copy, before signing its final contents.
    [[ ! -L "${staged_bundle}/Contents" && ! -L "${staged_bundle}/Contents/Resources" ]] \
        || die "unexpected linked bundle directory: ${bundle_name}"
    rm -rf "${staged_bundle}/Contents/Resources/web"

    # Strip AppleDouble resource forks and Finder metadata files.
    find "${staged_bundle}" \( -name '._*' -o -name '.DS_Store' \) -exec rm -f {} +

    # Strip all extended attributes (including com.apple.quarantine and provenance).
    xattr -cr "${staged_bundle}"

    # Normalize permissions for system-wide /Applications and /Library/Audio/Plug-Ins install.
    chmod -R u+rwX,go+rX,go-w "${staged_bundle}"

    [[ -f "${bin_path}" ]] || die "missing executable inside bundle: ${bin_path}"
    local archs
    archs="$(lipo -archs "${bin_path}")"
    printf 'Staged %-16s (%s)\n' "${bundle_name}" "${archs}"

    if [[ "${REQUIRE_UNIVERSAL}" -eq 1 ]]; then
        if [[ " ${archs} " != *" x86_64 "* || " ${archs} " != *" arm64 "* ]]; then
            die "${bundle_name} is not universal (found: ${archs})"
        fi
    fi

    # Re-sign after stripping xattrs/forks so arm64 code signature validation stays intact.
    if [[ -n "${DEVELOPER_ID_APPLICATION:-}" ]]; then
        codesign --force --deep --options runtime --timestamp --sign "${DEVELOPER_ID_APPLICATION}" "${staged_bundle}"
    else
        codesign --force --deep --sign - "${staged_bundle}"
    fi

    # Ensure zero quarantine xattr and verify signature strictly.
    xattr -dr com.apple.quarantine "${staged_bundle}" 2>/dev/null || true
    codesign --verify --deep --strict "${staged_bundle}"

    # Generate component plist with BundleIsRelocatable=false so macOS Installer
    # never relocates bundles onto local developer build directories.
    pkgbuild --analyze --root "${payload_dir}" "${comp_plist}" >/dev/null
    python3 - "${comp_plist}" <<'PY'
import plistlib, sys
path = sys.argv[1]
with open(path, "rb") as f:
    items = plistlib.load(f)
for item in items:
    item["BundleIsRelocatable"] = False
    item["BundleHasStrictIdentifier"] = True
    item["BundleOverwriteAction"] = "upgrade"
with open(path, "wb") as f:
    plistlib.dump(items, f)
PY

    pkgbuild \
        --root "${payload_dir}" \
        --component-plist "${comp_plist}" \
        --identifier "${pkg_id}" \
        --version "${VERSION}" \
        --install-location "${install_location}" \
        "${out_pkg}" >/dev/null

    xattr -d com.apple.quarantine "${out_pkg}" 2>/dev/null || true
}

# Copy only manifest sources, once per path. Never ship unrelated staging files.
ASSETS_PAYLOAD="${WORK_DIR}/payload/assets"
python3 - "${ASSETS_DIR}" "${ASSETS_PAYLOAD}" <<'PY'
from pathlib import Path
import shutil, sys

root, dest = map(Path, sys.argv[1:])
root = root.resolve()
manifest = root / "manifest.txt"
if manifest.is_symlink():
    sys.exit("error: linked asset manifest")
sources = {"manifest.txt"}
urls = set()
for line in manifest.read_text(encoding="utf-8").splitlines():
    line = line.strip()
    if not line or line.startswith("#"):
        continue
    parts = line.split("|")
    if len(parts) != 3 or not all(parts):
        sys.exit(f"error: invalid manifest entry {line!r}")
    url, src, mime = parts
    for name in (url, src):
        if name.startswith(("/", "~")) or ".." in name or ":" in name or "\\" in name:
            sys.exit(f"error: invalid asset path {name!r}")
    if url in urls:
        sys.exit(f"error: duplicate asset URL {url!r}")
    urls.add(url)
    sources.add(src)
if "index.html" not in urls:
    sys.exit("error: no index.html in asset manifest")
for name in sorted(sources):
    source = root / name
    if not source.is_file() or source.resolve() != source:
        sys.exit(f"error: missing or linked asset {name!r}")
    target = dest / name
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, target)
    target.chmod(0o644)
for directory in [dest, *dest.rglob("*")]:
    if directory.is_dir():
        directory.chmod(0o755)
print(f"Staged {len(urls)} URLs from {len(sources) - 1} unique web assets")
PY
pkgbuild --root "${ASSETS_PAYLOAD}" \
    --identifier "com.evoix.evo.pkg.assets" --version "${VERSION}" \
    --install-location "/Library/Application Support/EVO/assets/${VERSION}" \
    "${PKGS_DIR}/EVO-Assets.pkg" >/dev/null

stage_clean_sign_and_package \
    "app" "${APP_PATH}" "EVO.app" \
    "com.evoix.evo.pkg.app" "/Applications" "EVO-Standalone.pkg"

stage_clean_sign_and_package \
    "vst3" "${VST3_PATH}" "EVO.vst3" \
    "com.evoix.evo.pkg.vst3" "/Library/Audio/Plug-Ins/VST3" "EVO-VST3.pkg"

HAS_AU=0
if [[ -n "${AU_PATH}" ]]; then
    HAS_AU=1
    stage_clean_sign_and_package \
        "au" "${AU_PATH}" "EVO.component" \
        "com.evoix.evo.pkg.au" "/Library/Audio/Plug-Ins/Components" "EVO-AU.pkg"
else
    printf 'Optional EVO.component not staged; omitting AU choice from installer.\n'
fi

STAGED_DIST="${WORK_DIR}/distribution.xml"
python3 - "${DIST_TEMPLATE}" "${STAGED_DIST}" "${VERSION}" "${HAS_AU}" <<'PY'
import sys
import xml.etree.ElementTree as ET

src_path, dst_path, version, has_au_str = sys.argv[1:5]
has_au = has_au_str == "1"

tree = ET.parse(src_path)
root = tree.getroot()

for pkg_ref in list(root.findall("pkg-ref")):
    if "version" in pkg_ref.attrib:
        pkg_ref.set("version", version)

if not has_au:
    outline = root.find("choices-outline")
    if outline is not None:
        for line in list(outline.findall("line")):
            if line.get("choice") == "com.evoix.evo.choice.au":
                outline.remove(line)
    for choice in list(root.findall("choice")):
        if choice.get("id") == "com.evoix.evo.choice.au":
            root.remove(choice)
    for pkg_ref in list(root.findall("pkg-ref")):
        if pkg_ref.get("id") == "com.evoix.evo.pkg.au":
            root.remove(pkg_ref)

tree.write(dst_path, encoding="utf-8", xml_declaration=True)
PY

xmllint --noout "${STAGED_DIST}"

FINAL_PKG="${OUT_DIR}/EVO-${VERSION}-macOS-installer.pkg"
rm -f "${FINAL_PKG}"

PRODUCTBUILD_ARGS=(
    --distribution "${STAGED_DIST}"
    --package-path "${PKGS_DIR}"
    --version "${VERSION}"
)
if [[ -n "${DEVELOPER_ID_INSTALLER:-}" ]]; then
    PRODUCTBUILD_ARGS+=(--sign "${DEVELOPER_ID_INSTALLER}" --timestamp)
fi
PRODUCTBUILD_ARGS+=("${FINAL_PKG}")

productbuild "${PRODUCTBUILD_ARGS[@]}" >/dev/null
xattr -d com.apple.quarantine "${FINAL_PKG}" 2>/dev/null || true

if [[ "${NOTARIZE}" -eq 1 ]]; then
    [[ -n "${DEVELOPER_ID_APPLICATION:-}" && -n "${DEVELOPER_ID_INSTALLER:-}" ]] \
        || die "--notarize requires both DEVELOPER_ID_APPLICATION and DEVELOPER_ID_INSTALLER to be set"

    printf 'Submitting %s for Apple notarization...\n' "$(basename "${FINAL_PKG}")"
    if [[ -n "${NOTARYTOOL_KEYCHAIN_PROFILE:-}" ]]; then
        xcrun notarytool submit "${FINAL_PKG}" --keychain-profile "${NOTARYTOOL_KEYCHAIN_PROFILE}" --wait
    elif [[ -n "${APPLE_ID:-}" && -n "${APPLE_TEAM_ID:-}" && -n "${APPLE_APP_SPECIFIC_PASSWORD:-}" ]]; then
        xcrun notarytool submit "${FINAL_PKG}" \
            --apple-id "${APPLE_ID}" \
            --team-id "${APPLE_TEAM_ID}" \
            --password "${APPLE_APP_SPECIFIC_PASSWORD}" \
            --wait
    else
        die "--notarize requires NOTARYTOOL_KEYCHAIN_PROFILE or APPLE_ID + APPLE_TEAM_ID + APPLE_APP_SPECIFIC_PASSWORD"
    fi
    xcrun stapler staple "${FINAL_PKG}"
    xcrun stapler validate "${FINAL_PKG}"
    xattr -d com.apple.quarantine "${FINAL_PKG}" 2>/dev/null || true
fi

PKG_BYTES="$(stat -f '%z' "${FINAL_PKG}")"
printf 'Built %s (%s bytes)\n' "${FINAL_PKG}" "${PKG_BYTES}"
