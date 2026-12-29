<p align="center">
  <img src="./Thalamark.png" alt="Thalamark" width="160">
</p>

<h1 align="center">Thalamark</h1>

<p align="center">
  <i>the margins go deeper than we thought.</i>
</p>

<p align="center">
  <strong>v0.8.0</strong> · iOS 18+ Safari Web Extension
</p>

---

Thalamark adds local highlights, underlines, and notes to webpages in Safari. It also includes a hidden, encrypted file Archive that lives entirely in your local Safari profile.

No accounts. No cloud sync. No telemetry.

## Screenshots

<!-- Add real iOS Safari screenshots here, e.g. ![Annotation drawer](./docs/screenshots/drawer.png) -->

*Screenshots coming soon.*

## What it does

**Annotations**
- Highlights, underlines, and dotted notes in 10 colors. Tap a swatch to set the color when creating, editing, or bulk-updating annotations.
- Markdown notes, tags, search, bulk actions, and JSON / Markdown / plain text export
- Markdown export groups annotations by source page in reading order, with source links, marks, tags, and notes.
- Optional Pixel theme with pixel-art headers, blocky controls, and short arcade clicks that play on ordinary Thalamark controls when enabled.
- Floating launcher (left- or right-handed) with a resizable drawer and automatic drafts
- Conservative quote reattachment, plus local bookmarks, Share, Reading Mode, and Page Info

**Encrypted Archive**
- Hidden behind an exact Search name (default: `Private Archive`)
- Opens in its own Thalamark tab after unlocking with your passphrase
- Solstice drawers that follow your launcher handedness, with nested folders, list and thumbnail views, image zoom/pan, and plain text previews
- AES-256-GCM encryption via Web Crypto & IndexedDB (PBKDF2-SHA-256, 600k iterations, per-file keys for new imports)
- Auto-locks on tab hide, close, or inactivity (15, 30, or 60 seconds)

## Install

1. Install the signed app and enable **Thalamark** in **Settings → Apps → Safari → Extensions**.
2. On a webpage, open Safari’s page menu and grant Thalamark persistent website access, then reload.
3. Choose **Thalamark** from the page menu to show the floating launcher.
4. Open **Settings** to enable annotations for that site, then select text to annotate.

To open the Archive, open **Search**, type the exact Archive name (default `Private Archive`), select the protected result, and unlock with your passphrase.

In Thalamark’s **Settings → Appearance**, choose **Pixel** under **Theme**. Turn on **Pixel click sounds** to hear a short preview and enable sounds on ordinary controls. Archive discovery, unlock, and the private workspace stay quiet. The theme artwork and display font work offline.

> [!NOTE]
> Everything stays on your device. There is no passphrase recovery, and clearing Safari extension data or losing your passphrase permanently prevents access to the Archive. Downloaded exports and regular annotations are plaintext.

## Upgrading

- **From v0.2.0 or earlier:** finish exporting any native files using the [v0.2.0 release](https://github.com/JellyFangThunderBucket/Thalamark/releases/tag/v0.2.0) before installing `0.8.0`. You can import those encrypted transfers inside the Safari Archive via **Import native transfer**.
- **In-place upgrades:** keep the same signing identity and bundle identifiers. Existing annotations, site preferences, and Archive catalogs are preserved (v2 Archive catalogs require `0.7` or newer).

## Build & test

```bash
# Run JavaScript unit tests (Node.js 22+)
node --test Tests/JavaScript/*.test.js

# Build and verify unsigned arm64 device IPA (macOS with Xcode)
scripts/build-ipa.sh
```

GitHub Actions builds for iOS Simulator, uploads `Thalamark-unsigned` (`Thalamark.ipa` + SHA-256 checksum), and attaches signed-ready release artifacts on version tags (`v*`).

The name combines the Greek *thalamos* (inner chamber) with *mark*.
