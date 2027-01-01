<p align="center">
  <img src="./Thalamark.png" width="120" alt="Thalamark">
</p>

<p align="center">
  <a href="https://github.com/JellyFangThunderBucket/Thalamark/releases/https://github.com/JellyFangThunderBucket/Thalamark/releases/download/v0.8.0/Thalamark.ipa"><img src="https://img.shields.io/github/v/release/JellyFangThunderBucket/Thalamark?style=flat-square&color=392F5A"></a>
  <img src="https://img.shields.io/badge/iOS-18%2B-392F5A?style=flat-square&logo=apple">
  <img src="https://img.shields.io/badge/Safari-Extension-9DD9D2?style=flat-square&logo=safari">
  <img src="https://img.shields.io/badge/Privacy-Local--First-F4D06F?style=flat-square">
  <img src="https://img.shields.io/badge/Archive-Encrypted-392F5A?style=flat-square">
</p>
<p align="center">
  <img src="img1.HEIC" width="15%">
  <img src="img2.HEIC" width="15%">
  <img src="img3.HEIC" width="15%">
  <img src="img4.HEIC" width="15%">
  <img src="img6.HEIC" width="15%">
  <img src="img7.HEIC" width="15%">
</p>
# Thalamark

**Highlight, underline, and take notes on webpages in Safari.** Search and export your annotations, or keep files in a separate passphrase-protected Archive. Your data stays on your device.

## Get Thalamark for iOS 18+

**[Download the unsigned IPA](https://github.com/JellyFangThunderBucket/Thalamark/releases/latest)** · The release includes the device IPA and its SHA-256 checksum.

The [v0.2.0 release](https://github.com/JellyFangThunderBucket/Thalamark/releases/tag/v0.2.0) is for anyone who needs to export files from the old native Archive before upgrading. Export first, then use **Import native transfer** in the Safari Archive.

## Setup

1. Sign the app and its embedded Safari extension, then install. Enable **Thalamark** in **Settings → Apps → Safari → Extensions**.
2. Grant Thalamark website access from Safari’s page menu, reload, then choose **Thalamark** to open the launcher. Enable annotations for the site in Thalamark’s **Settings**.
3. To open the Archive, enter its exact name in **Search** (default **Private Archive**) and unlock with your passphrase.

Keep the same signing identity and bundle IDs when updating. Clearing Safari extension data can erase the Archive, and lost Archive passphrases cannot be recovered. Regular annotations and downloaded exports are plaintext.

[Build the unsigned IPA on a Mac](scripts/build-ipa.sh)
