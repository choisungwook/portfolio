# ADR

Decision records for akbun-screenshot in "decision - reason" form. Filenames follow `YYYY-MM-<topic>.md`.

## Contents

* [Electron with native screencapture](2026-07-electron-native-screencapture.md) - Superseded by Tauri: chose Electron over Rust and delegated capture to the macOS screencapture binary.
* [Release from package.json version](2026-07-release-workflow.md) - The version field drives the tag and an unsigned arm64 dmg ships with an xattr note.
* [Update by dmg download and bundle swap](2026-07-update-download-and-swap.md) - Superseded by the Tauri updater: the tray menu checks GitHub Releases and swaps the .app bundle, with three temp file cleanup points.
* [Explicit preview buttons](2026-07-save-copy-close-buttons.md) - Save writes a file, Copy owns the clipboard, Close keeps nothing, and capture no longer copies on its own.
* [Annotation editor as one redrawn canvas](2026-07-annotation-editor.md) - The editor keeps a shape list instead of pixels, which is what makes badge renumbering free.
* [Select mode, moving and resizing](2026-08-select-move-resize.md) - The editor opens on Select, shapes are picked by their box and dragged or scaled about their own centre.
* [Corner handles for resizing](2026-08-corner-handles.md) - A selected shape carries grips named by the two coordinate fields they write, arrows lose their round cap and grow a bigger head, and the toolbar boxes say what they drive.
* [Delete, crop and a document undo stack](2026-08-delete-crop-undo.md) - Deleting a shape from the middle forced undo to stack whole documents, which carried crop, move and resize in with it, and badges renumber after a delete.
* [Crop as a box you can reframe](2026-08-crop-box-reframe.md) - The drag leaves a bracketed box instead of cutting on release, and the shape geometry drives it through a named drag target.
* [Copy in the editor, Cmd+S for save, and a two by two preview](2026-08-editor-copy-and-cmd-s.md) - The editor can end on the clipboard instead of a file, Cmd+S saves wherever the caret is, and the preview's four buttons stop crowding one row.
* [Move from Electron to Tauri](2026-11-tauri-for-binary-size.md) - The 113 MB dmg became 2.6 MB on Tauri 2, the pages kept their window.api, the updater became the official plugin, and the release keeps an -arm64.dmg for Electron installs to cross over.
* [Window and fullscreen capture as screencapture flags](2026-11-capture-modes.md) - Capture Window and Capture Fullscreen are flag sets on the same screencapture call, fullscreen takes the main display, and their shortcuts start unassigned.
* [Scrolling capture by row hashes](2026-11-scrolling-capture.md) - The app selects the region itself, grabs it repeatedly while the user scrolls, and joins frames by matching row hashes with sticky bars left out.
* [Background tool as export-time composition](2026-11-background-tool.md) - The backdrop is applied when saving rather than drawn into the canvas, so shape coordinates stay image coordinates, and presets live in settings.json.
* [Windows portability](2026-07-windows-portability.md) - Written while the app was on Electron: kept the app macOS only, since Windows would cost a new capture path, a new updater and an icon.
