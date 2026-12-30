<img src="Thalamark.png" width="120" alt="Thalamark">

# Thalamark

**Highlight, underline, and take notes on webpages in Safari.** Search and export your annotations, or keep files in a separate passphrase-protected Archive. Your data stays on your device.

## Get Thalamark for iOS 18+

**[Download the v0.8.0 build from Actions](https://github.com/JellyFangThunderBucket/Thalamark/actions/runs/52457338870)** · Sign in to GitHub and download the **Thalamark-unsigned** artifact. It contains the device IPA and its SHA-256 checksum.

The [v0.2.0 release](https://github.com/JellyFangThunderBucket/Thalamark/releases/tag/v0.2.0) is for anyone who needs to export files from the old native Archive before upgrading. Export first, then use **Import native transfer** in the Safari Archive.

## Setup

1. Sign the app and its embedded Safari extension, then install. Enable **Thalamark** in **Settings → Apps → Safari → Extensions**.
2. Grant Thalamark website access from Safari’s page menu, reload, then choose **Thalamark** to open the launcher. Enable annotations for the site in Thalamark’s **Settings**.
3. To open the Archive, enter its exact name in **Search** (default **Private Archive**) and unlock with your passphrase.

Keep the same signing identity and bundle IDs when updating. Clearing Safari extension data can erase the Archive, and lost Archive passphrases cannot be recovered. Regular annotations and downloaded exports are plaintext.

[Build the unsigned IPA on a Mac](scripts/build-ipa.sh)
