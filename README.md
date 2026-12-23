<p align="center">
  <img src="./Thalamark.png" alt="Thalamark" width="180">
</p>

<h1 align="center">Thalamark</h1>

<p align="center">
  <i> the margins go deeper than we thought.</i>
</p>

Thalamark adds local highlights, underlines, and notes to webpages in Safari. The name joins the Greek *thalamos* (inner chamber) with *mark* (annotation or inscription). Its symbol pairs an open margin with a single inscription stroke. The existing icon opens the Solstice annotation tools. The unlocked Archive uses a neutral glass material.

## Before upgrading

**Check for unfinished native Archive migration before installing v0.3.** If files are still accessible only through the native migration utility, use the [v0.2.0 migration build](https://github.com/JellyFangThunderBucket/Thalamark/releases/tag/v0.2.0) to unlock with Face ID and export an encrypted transfer for each file. Verify your transfers and keep their passphrases. Thalamark's Safari Archive can import transfers you have already exported.

Install upgrades in place with the same signing identity and bundle identifiers. The v0.3 containing app provides extension setup and basic app information. Existing native files and Keychain entries remain on the device, and v0.2 remains the build with the native export utility. The update retains the Safari data formats and storage identifiers for annotations, site preferences, the Archive name, and the encrypted Archive.

## Install and annotate

1. Install the signed app. In **Settings → Apps → Safari → Extensions**, enable **Thalamark**.
2. On an HTTP or HTTPS page, use Safari’s page menu to grant Thalamark persistent website access. Reload after changing website permissions.
3. Choose **Thalamark** in Safari’s page menu to show the floating launcher. Tap the launcher, then open **Settings** to enable annotations for the current site.
4. Select text on the page, reopen the launcher, and choose **Annotate**, **Highlight**, or **Underline**. Review the selected passage, tap an aqua, gold, or orange Solstice swatch, and save. You can add a Markdown note and tags to any style.

The toolbar collapses while you make a native webpage selection. Your selection stays available for Safari’s selection menu and the annotation composer. Opening the tools again leaves the quote available. Saved marks still restore on enabled sites, and the launcher appears on a webpage only after you choose Thalamark from Safari’s page menu.

Set **Settings → Launcher position** to left-handed or right-handed. The launcher stays in that corner above Safari’s visible viewport edge. When a native selection handle gets close, the launcher gives it space. Drag the grip on the drawer’s outer edge or use its arrow keys. Thalamark remembers the chosen width and fits it to the current viewport. The drawer grows with its contents and scrolls internally when space runs out.

**Notebook** shows this page’s annotations or all saved annotations. Passage previews show up to three lines. Choose **Show full passage** to expand a longer quote. In **Edit annotation**, change the style, color, note, or tags while keeping the same anchor. Drafts save locally as you type, including when you close the drawer or change tools. A resumed creation draft keeps its original quote. Choose **Use current selection** to replace it deliberately.

**Search** finds words across saved URLs, titles, quotes, styles, notes, and tags. Put a phrase in quotation marks to search for it together. Expand **Bulk actions** to change styles or colors, replace tags, or delete selected annotations. **Export JSON** and **Export plain text** in Notebook include all saved annotations.

Thalamark tries the saved quote and adjacent context first, then checks for whitespace-only changes. When a match is unclear, select the intended text on the original page and use **Notebook → Edit annotation → Reattach to current selection**. Markdown notes display basic headings, lists, emphasis, code, and HTTP(S) links. HTML and Markdown image syntax appear as text.

**Settings → Other tools** keeps access to your saved bookmarks, Share, Reading Mode, and Page Info. These tools open in their own Thalamark tab.

## Open the Archive in Safari

Open **Search** and type the exact configured Archive name, including capitalization. The default is **Private Archive** until you save a custom name. The one-time name setup in **Settings** disappears after saving. Select the protected Search result or press Enter to reach the passphrase prompt in a Thalamark-owned Safari tab. Submit the passphrase with Return or **Unlock**. After authentication, the Solstice tools close and the private horizontal bar opens against a translucent neutral workspace that adapts to system contrast and light or dark appearance. The webpage remains in its original Safari tab. **Files**, **Import**, and **Settings** open upward from the bar. Nested menus sit side by side when space permits and step back one panel at a time on narrow screens. Lock or Close clears the private view immediately and restores Solstice. To reopen the Archive after locking or reloading, use Search again.

Change the name from **Settings → Discovery name** in the unlocked Archive. The new exact name takes effect upon saving. The one-time setup in regular Settings stays hidden.

Search runs in the extension origin. Discovery is a navigation preference. The passphrase authenticates access to the encrypted catalog and files. Typed queries stay within the extension. The ordinary annotation index contains annotation URLs, titles, quotes, notes, and tags.

In **Files**, create folders or subfolders, switch between list and thumbnail views, and see each file’s size. Use **Rename or move** for files, and **Folder settings → Rename or move folder** for folders. **Search Archive** filters the unlocked catalog by names, paths, and types across all folders. File contents stay out of the search index. Imports go to the open folder.

Open an image’s **Preview** for a full-window view. Pinch to zoom, drag to pan, or use the zoom buttons and arrow keys. Text previews show up to 128 KiB of UTF-8 or BOM-marked UTF-16 as plain text. Prepared download links expire after 30 seconds. Closing a preview or locking the Archive clears the displayed contents and revokes its local object URLs.

Files and Photos imports support up to 25 MiB per file. The selected file representation’s bytes are preserved. Photos can provide a representation that differs from the original asset. Downloading creates a plaintext copy.

To finish a migration using an existing encrypted transfer, unlock the Archive, choose **Import native transfer**, and enter the transfer passphrase. Verify the imported file in Safari. Thalamark recognizes transfers from the earlier native build and preserves the original name, type, timestamp, and bytes under the Safari Archive key.

## Security and threat model

- Everything lives in the local Safari profile. Thalamark has no accounts, cloud sync, telemetry, or passphrase recovery. Safari’s ordinary extension storage holds annotations, drafts, bookmarks, site preferences, and the discovery name. Anyone with access to that profile can read those items. Archive search and file names stay inside the authenticated workspace.
- The Archive uses Web Crypto and extension-origin IndexedDB. PBKDF2-HMAC-SHA-256 derives a non-extractable AES-256 catalog key with 600,000 iterations and a random salt. This release keeps the same KDF cost. AES-GCM uses fresh nonces and authenticated catalog revisions and file IDs. Catalog, file, and key changes commit together in one IndexedDB transaction. Stale or inconsistent transactions fail closed.
- Files imported in v0.7 get individual AES-256 data keys. A separate non-extractable wrapping key in IndexedDB protects each data key inside the encrypted catalog. Deleting a new file removes the ciphertext and its wrapping key together. Earlier files still use their original encryption and have ordinary authenticated deletion. Browser storage remnants, device backups, copies of the original key material, and plaintext downloads are outside the app’s erasure guarantee.
- Authentication, catalog access, and file operations run only in the top-level Thalamark workspace. The Safari drawer only handles the discovery name and can request a one-time workspace launch. The containing app provides installation instructions and has no native Archive bridge.
- The default inactivity lock is 60 seconds. **Archive Settings → Inactivity lock** can shorten it to 30 or 15 seconds. Hiding or leaving the tab, closing the workspace, and manual Lock still lock immediately. Locking releases key references, clears private UI, aborts pending storage access, and revokes preview, thumbnail, and download URLs. Mutable plaintext buffers are zeroed when released. Safari controls garbage collection, decoded image memory, system snapshots, and copies outside the extension.
- A system file picker can hide the Archive tab. If a selection arrives from that open picker after the tab locks, unlock again to import it. Thalamark keeps the user-selected file handle for up to two minutes and reads it only after authentication.
- The Archive protects local stored content while locked. Someone using an unlocked Safari session can see what is on screen. A compromised device or browser is outside the Archive’s threat model. Clearing Safari extension data, reinstalling, changing signing identity, or losing the passphrase can permanently prevent access.

### Archive format and upgrades

Version 0.7 opens the existing flat and foldered catalog formats in place. Existing file ciphertext, folder placement, and bundle identifiers are preserved. The first newly protected import or saved shorter inactivity setting writes an authenticated v2 catalog using the same IndexedDB database. A v2 catalog requires Thalamark 0.7 or newer. Native encrypted transfers still import through **Import native transfer**.

## Build and verify

The shared Xcode project and scheme are **Thalamark**. The app and embedded extension target iOS 18.0. Both retain their original bundle identifiers in the Xcode project for in-place upgrades.

- Run `node --test Tests/JavaScript/*.test.js` using Node.js 22 or newer.
- On macOS with Xcode, run `scripts/build-ipa.sh`. The verified unsigned arm64 device package is `build/Thalamark.ipa` with its SHA-256 checksum.
- GitHub Actions builds for iOS Simulator and uploads the device IPA as the `Thalamark-unsigned` artifact. A version tag publishes `Thalamark.ipa` and `Thalamark.ipa.sha256` on its matching release. Sign the app and its embedded Safari extension with compatible identities before installing.

Physical-device checks remain pending for native selection handles and the copy menu, Safari keyboard and rotation changes, underline painting, Archive glass compositing, drawer resizing, file pickers, and an in-place Signulous upgrade on iPhone 17 Pro Max with iOS 27.
