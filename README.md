# DiskPilot

**English** · [Türkçe](README.tr.md)

DiskPilot is a disk space analyzer and cleaner for Windows. It shows which folders take up space, explains what each well-known folder is and whether it is safe to delete, lists caches, temporary files and logs that can be removed (with the reason for each), finds duplicate files and folders left behind by uninstalled programs, and deletes only after two confirmations, writing every deletion to a log.

It is built with **Tauri 2** (Rust backend) and **React 19**. The installer is about 3.6 MB and the app opens with roughly 35 MB of memory.

> The user interface is in **Turkish**. This README is available in English and Turkish.

---

## Contents

- [Highlights](#highlights)
- [Installation](#installation)
- [Using DiskPilot](#using-diskpilot)
- [Safety colors](#safety-colors)
- [Safety principles](#safety-principles)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Where DiskPilot stores data](#where-diskpilot-stores-data)
- [Performance](#performance)
- [Architecture](#architecture)
- [Development](#development)
- [Testing](#testing)
- [Known limitations](#known-limitations)

---

## Highlights

- **Fast scanning.** Uses `GetFileInformationByHandleEx(FileIdBothDirectoryInfo)` and parallel directory walking. A full scan of a 824 GB C: drive with 1.66 million files took 19.1 s with peak memory of 167 MB.
- **Flow view.** The default explorer view draws one band per folder, and each band's width at its start shows how much space that item takes. Click a band to step into a folder.
- **Details view.** Folder tree, treemap, sunburst (ring), largest files and file types for the same location.
- **Folder recognition.** About 35 well-known locations and name rules (Windows, Program Files, AppData, shader caches, Hugging Face / Ollama models, Android SDK/AVD, Gradle, `node_modules`, pip / npm / Yarn / NuGet / Cargo caches, Chromium caches and more) are labeled with what they do and what happens if you delete them.
- **Smart cleanup.** 20+ rules that target only documented cache, temp and log locations. Each rule shows its reason and source.
- **Leftovers of uninstalled apps.** Evidence-based detection: a folder is suggested only when Windows records show the program is gone, never just because the folder is old.
- **Duplicate finder.** Compares size, then the first and last 64 KB, then a full xxh3-128 hash. Hard links are not counted as duplicates.
- **Command palette (Ctrl K).** Jump to any page or folder. You can filter folders by size, for example `cache 1gb`.
- **Two-step deletion.** A summary first, then a "this cannot be undone" confirmation. Protected paths are never deleted.
- **Light and dark themes** with Windows 11 Mica.

## Installation

| Package | How |
|---|---|
| **Installer** | Run `DiskPilot_1.0.0_x64-setup.exe`. It installs for the current user only and does not need administrator rights. DiskPilot then appears in the Start menu and in Windows Search. To uninstall, go to Settings → Apps → DiskPilot. |
| **Portable** | Extract `DiskPilot_1.0.0_x64_portable.zip` and run `DiskPilot.exe`. Nothing is installed. |

**Requirements:** Windows 10 or 11 (64-bit) and the Microsoft Edge WebView2 runtime, which ships with Windows 11.

To build the packages yourself, see [Development](#development).

## Using DiskPilot

Navigation lives in the **dock** at the bottom of the window. Settings are opened from the gear button in the title bar, and every page can be reached from the command palette (**Ctrl K**).

### Drives (Sürücüler)

Shows each drive's used and free space on a gauge and warns when free space is running low. From here you can scan a drive or pick any folder to scan. Once a scan has run, an overview shows the largest folders of the last scan and the status of smart cleanup.

### Storage explorer (Depolama gezgini)

- **Flow (Akış).** The default view. Folders, the files in the current folder, and a combined "other folders" entry (up to eight rows) flow out of the disk as colored bands. Click a band or a row to enter that folder, and use the path at the top to go back. Size and percentage are always printed for exact comparison.
- **Details (Ayrıntılar).** The same location shown as:
  - **Tree.** Sorted by total size, with file count, share of the parent folder and share of the whole scan. Can be used with the keyboard.
  - **Treemap** and **Ring** (sunburst). Can be colored *by folder* or *by safety*, with a legend that explains each color.
  - **Largest files** and **File types.**
- **Right-click** a folder in the tree or a chart for these options: open in File Explorer, show in File Explorer, go inside, copy the path, or delete (always through the two-step flow).
- Scans can be **paused, resumed and cancelled**.

### Smart cleanup (Akıllı temizlik)

DiskPilot scans documented locations: temporary files, browser caches, application caches, logs and crash dumps, the Windows Update cache, and the Recycle Bin. Each category can be expanded to see and select individual files, along with the reason the files are listed. Some categories are **not selected by default** and are marked as such. For example, the GPU shader cache can make games stutter after it is deleted.

**Uninstalled app leftovers** are listed on the same page:

- *Strong evidence* (selected by default): Windows has recorded that the program ran but its executable is gone, or a Program Files folder has no uninstaller entry and has not been touched for more than 30 days.
- *Medium evidence* (never selected by default): possible game saves, portable programs in AppData, ProgramData, folders changed in the last 30 days, or folders whose removal could not be confirmed.
- These folders are never listed: anything that matches an installed app (Programs and Features, Store packages, Start menu, taskbar and desktop shortcuts, the MuiCache and Compatibility Assistant records), folders in use or changed in the last 2 days, and folders with more than 200,000 items.

### Duplicate files (Yinelenen dosyalar)

Pick one or more folders. Files with identical content are grouped. DiskPilot will not let you select every copy in a group, and it verifies each file again right before deleting.

### Deletion history (Silme geçmişi)

Every deleted item, with its date, size and result (deleted, skipped, failed, in use).

### Settings (Ayarlar)

- Theme: system, light or dark.
- Deletion method: **permanent delete** (default) or **move to Recycle Bin**.
- Restart as administrator, which is needed for system locations such as `Windows\Temp`, system error reports and the Windows Update cache.

## Safety colors

Every recognized folder gets one of four levels. These levels appear in the tree, on chart tiles, in tooltips and in the delete confirmation.

| Color | Level | Meaning |
|---|---|---|
| 🟢 Green | **Safe to delete** (Güvenle silinir) | Caches, temp files, logs. Programs recreate them when needed. |
| 🟡 Yellow | **Has a cost** (Bedeli var, düşün) | Can be deleted, but you pay for it later: re-downloads, rebuilt caches, stutter on first launch. |
| 🔴 Red | **Do not delete** (Silme) | Windows, installed programs, personal folders. You can still delete it on your own decision, after a red warning. Protected paths stay undeletable. |
| ⚪ Gray | **Not recognized** (Tanınmıyor) | DiskPilot does not know this folder. Look inside before you decide. |

The deepest match wins. A folder inside a recognized tree inherits its parent's level. Chart label colors are chosen for a contrast ratio of at least 4.5:1 on every level, in both themes.

## Safety principles

1. **Deletion is always confirmed twice.** Step 1 lists what will be deleted, the total size and the item count. Step 2 requires ticking "this cannot be undone". The confirmation token can be used once and expires after 120 seconds. If you cancel at either step, nothing is deleted. A result summary shows what was deleted, skipped or failed.
2. **Protected paths are never deleted:** Windows, Program Files, the ProgramData root, drive roots, the user profile folders themselves, and system files. A junction that points to a protected path is refused too. When a folder is deleted, the targets of any junctions inside it are left untouched.
3. **Cleanup rules only target documented locations.** A file is never treated as junk just because it is old or large. Browser passwords, cookies, history and bookmarks, documents, and system files never match a rule (this is covered by tests). A browser's cache is not cleaned while that browser is running.
4. **No loops, no double counting.** Junctions and symbolic links are not followed. Hard-linked files are counted once, with a deterministic owner.
5. **Everything is logged.** Each deleted item is appended to `deletions.jsonl` (see below).
6. **Read-only by default.** Scanning never changes anything on disk.

## Keyboard shortcuts

| Keys | Action |
|---|---|
| **Ctrl K** | Open the command palette |
| **↑ / ↓**, **Enter** | Move through and run palette results |
| `<words> <n>kb\|mb\|gb\|tb` | Palette filter: for example, `cache 500mb` shows folders whose name matches and whose size is at least that much. Turkish characters do not need to be typed exactly (`onbellek` matches `önbellek`). |
| **↑ / ↓ / ← / →** | Move through the folder tree, collapse and expand |
| **Enter** / **Space** (tree) | Enter the folder / select or deselect the row |
| **Delete** (tree) | Start the two-step delete for the selection |
| **Esc** | Close dialogs, menus and the palette |

## Where DiskPilot stores data

| What | Where |
|---|---|
| Deletion log | `%LOCALAPPDATA%\com.diskpilot.app\deletions.jsonl` |
| Settings (theme, deletion method) and chart color mode | The app's WebView local storage |

DiskPilot has no telemetry and does not connect to the internet.

## Performance

Measured on the development machine (release build, read-only):

| Target | Files | Time | Peak memory |
|---|---|---|---|
| Whole C:\ (824 GB) | 1,658,487 | 19.1 s (≈ 86,600 files/s) | 167 MB |
| C:\Users | 990,734 | 2.6 s | 99 MB |
| C:\Windows | 217,189 | 2.1 s | 50 MB |

Deletion (synthetic files under `%TEMP%`): 20,000 files are prepared in about 0.3 s and deleted in 1.1–1.3 s. The first confirmation opens immediately.

## Architecture

```
DiskPilot/
├─ src/                      React 19 + TypeScript UI (Vite, Tailwind CSS 4, Zustand, Motion)
│  ├─ App.tsx                window shell, theme sync, Ctrl K
│  ├─ store.ts               app state (page, scan, selection, settings)
│  ├─ components/            TitleBar, Dock, CommandPalette, Dialog, ContextMenu, DriveGauge, known badges
│  │  └─ viz/                Treemap, Sunburst, Legend, palette (canvas-based charts)
│  ├─ features/              DeleteFlow (two-step deletion), cleanup summary
│  ├─ lib/                   Tauri API bindings, scan controller, formatting, command search
│  └─ pages/                 Home, Cleanup, Duplicates, History, Settings, explorer/ (Flow, tree, side panel)
├─ src-tauri/                Rust backend (Tauri 2)
│  └─ src/
│     ├─ scan.rs             parallel scanner, hierarchical totals, hard link handling
│     ├─ platform.rs         Win32 calls: directory enumeration, drives, shell, admin relaunch
│     ├─ safety.rs           protected path checks
│     ├─ fsops.rs            deletion with one-time tokens, JSONL history
│     ├─ cleanup.rs          rule engine (+ cleanup_rules.json)
│     ├─ known.rs            folder recognition (+ known_folders.json)
│     ├─ leftovers.rs        uninstalled app leftovers, installed app inventory
│     └─ duplicates.rs       size → partial hash → full xxh3-128
└─ scripts/                  E2E tests, screenshot scripts, portable packaging
```

The UI talks to the backend only through Tauri commands. Every operation that changes the disk goes through `safety.rs` and the token-based flow in `fsops.rs`.

## Development

Prerequisites: Node.js, Rust (stable, MSVC toolchain), and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) for Windows.

```powershell
npm install
npm run tauri dev        # run the app in development mode
npm run typecheck        # TypeScript check
npm test                 # UI unit tests (Vitest)
npm run e2e              # end-to-end tests against the real app (see below)
npm run tauri build      # installer: src-tauri\target\release\bundle\nsis\
npm run portable         # portable zip: src-tauri\target\release\bundle\portable\
```

Rust tests run inside `src-tauri`:

```powershell
cargo test --release                                             # unit + integration tests
cargo test --release --test perf_delete -- --ignored --nocapture # deletion speed (synthetic files)
cargo test --release --test perf_scan -- --ignored --nocapture   # full C: scan (read-only)
```

## Testing

- **Rust:** 38 unit and 15 integration tests. They cover the scanner (junction loops, hard links, Unicode and 260+ character paths, access denied, pause/resume/cancel), protected paths, deletion tokens, cleanup rules, leftovers, duplicates and folder recognition.
- **UI:** 54 Vitest tests in 9 files (delete flow, command search, flow layout, legend, known badges, formatting, and more).
- **End to end:** `npm run e2e` builds a test tree under `%TEMP%\DiskPilot-test-e2e`, starts the development build if it is not running, and drives the real WebView2 window over CDP. It checks the context menu, opening folders in File Explorer, chart right-click, tooltip and menu positions, and the full two-step permanent delete. It closes only the process it started.

**Every test that deletes anything runs only on synthetic files under `%TEMP%\DiskPilot-test-*`.** Real drives are only ever scanned read-only.

Progress, detailed test results and the decision log are in [PROGRESS.md](PROGRESS.md) (Turkish).

## Known limitations

- Permanent deletion (the default) cannot be undone.
- The Windows Update cache, `Windows\Temp` and system error reports need administrator rights. Use *Restart as administrator* in Settings.
- Files in use (locked) cannot be deleted. They are reported as "in use" in the result summary.
- Cloud-only files in OneDrive and similar sync folders are not counted and are never downloaded.
- Leftover detection skips folders with more than 200,000 items because they cannot be evaluated safely.
- The installer has been tested on the development machine (install, launch, reinstall, uninstall), not yet on a clean Windows installation.
- The user interface is available in Turkish only.
