#!/usr/bin/env bash
set -euo pipefail
ipa=${1:?Usage: verify-ipa.sh path/to/Thalamark.ipa}
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
ditto -x -k "$ipa" "$stage"
app="$stage/Payload/Thalamark.app"
extension="$app/PlugIns/ThalamarkExtension.appex"
shopt -s dotglob nullglob
root=("$stage"/*)
apps=("$stage/Payload"/*)
plugins=("$app/PlugIns"/*)
[[ ${#root[@]} == 1 && ${#apps[@]} == 1 && ${#plugins[@]} == 1 && -d "$extension" ]]
plist() { /usr/libexec/PlistBuddy -c "Print :$2" "$1/Info.plist"; }
check_bundle() {
  local bundle=$1 identifier=$2 package=$3 executable=$4
  plutil -lint "$bundle/Info.plist"
  [[ $(plist "$bundle" CFBundleIdentifier) == "$identifier" ]]
  [[ $(plist "$bundle" CFBundlePackageType) == "$package" ]]
  [[ $(plist "$bundle" CFBundleExecutable) == "$executable" ]]
  [[ $(plist "$bundle" MinimumOSVersion) == '18.0' ]]
  [[ $(plist "$bundle" CFBundleSupportedPlatforms:0) == 'iPhoneOS' ]]
  [[ $(lipo -archs "$bundle/$executable") == 'arm64' ]]
  xcrun vtool -show-build "$bundle/$executable" | grep -Eq '^[[:space:]]*platform IOS[[:space:]]*$'
  [[ ! -e "$bundle/embedded.mobileprovision" && ! -e "$bundle/_CodeSignature" ]]
  if codesign -d "$bundle/$executable" 2>/dev/null; then
    echo "Expected an unsigned executable in $bundle" >&2
    exit 1
  fi
}
check_bundle "$app" com.jellyfangthunderbucket.palimpsest APPL Thalamark
check_bundle "$extension" com.jellyfangthunderbucket.palimpsest.extension 'XPC!' ThalamarkExtension
[[ $(plist "$app" CFBundleDisplayName) == Thalamark ]]
[[ $(plist "$extension" CFBundleDisplayName) == Thalamark ]]
[[ $(plist "$app" CFBundleIcons:CFBundlePrimaryIcon:CFBundleIconName) == AppIcon ]]
[[ -s "$app/Assets.car" ]]
for key in NSFaceIDUsageDescription CFBundleURLTypes; do
  if plist "$app" "$key" >/dev/null 2>&1; then
    echo "Unexpected containing-app capability: $key" >&2
    exit 1
  fi
done
for executable in "$app/Thalamark" "$extension/ThalamarkExtension"; do
  if xcrun nm -u "$executable" | grep -E 'SecItem(Add|CopyMatching|Delete|Update)|LocalAuthentication|CryptoKit' >/dev/null ||
     strings "$executable" | grep -E 'Archive-v1|master-key-v1|LegacyArchiveView|LegacyTransfer' >/dev/null; then
    echo "Unexpected native Archive access code in $executable" >&2
    exit 1
  fi
done
[[ $(plist "$extension" NSExtension:NSExtensionPointIdentifier) == com.apple.Safari.web-extension ]]
[[ $(plist "$extension" NSExtension:NSExtensionPrincipalClass) == ThalamarkExtension.SafariWebExtensionHandler ]]
for resource in manifest.json annotations.js annotation-drafts.js annotation-composer.js anchors.js activity.js background.js content.js highlight.css \
  panel.html panel.js workspace.html workspace.js ui.css ui.js note-markdown.js page-tools.js tools-ui.js private-navigation.js \
  archive-ui.js archive-images.js archive.css solstice.js vault-crypto.js vault-db.js vault-catalog.js vault.js \
  pixel/appearance.css pixel/dusk.png pixel/pixelify-sans.woff2 pixel/OFL.txt; do
  [[ -s "$extension/$resource" ]]
done
node - "$extension/manifest.json" "$(plist "$app" CFBundleShortVersionString)" <<'JS'
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const manifestPath = process.argv[2];
const manifest = require(manifestPath);
assert.equal(manifest.manifest_version, 3);
assert.equal(manifest.name, "Thalamark");
assert.equal(manifest.version, process.argv[3]);
assert.equal(Object.hasOwn(manifest.action, "default_popup"), false);
assert.equal(manifest.permissions.includes("nativeMessaging"), false);
assert.deepEqual(manifest.web_accessible_resources.flatMap(entry => entry.resources), ["panel.html"]);
const privateResources = /(?:private-navigation|archive-(?:ui|images)|vault(?:-[a-z]+)?)\.js/;
assert.equal(privateResources.test(JSON.stringify(manifest)), false);
assert.equal(privateResources.test(fs.readFileSync(path.resolve(path.dirname(manifestPath), "panel.html"), "utf8")), false);
assert.deepEqual(Object.keys(manifest.action.default_icon).map(Number), [16, 19, 32, 38]);
for (const icons of [manifest.action.default_icon, manifest.icons]) {
  for (const [size, name] of Object.entries(icons)) {
    const png = fs.readFileSync(path.join(path.dirname(manifestPath), name));
    assert.equal(png.toString("hex", 0, 8), "89504e470d0a1a0a");
    assert.equal(png.readUInt32BE(16), Number(size));
    assert.equal(png.readUInt32BE(20), Number(size));
  }
}
JS
echo 'Verified unsigned arm64 Thalamark, extension icons, and Safari-only Archive entry points.'
