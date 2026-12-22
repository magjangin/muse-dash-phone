# Changelog

## Unreleased

Not checked on a phone yet (offline rule tests and build only).

### Fixed
- **Edited songs with the same file size are copied (`hwa/assistant.ts`, `hwa/assistantRules.ts`)**: The sync compared sizes only. It now also compares the source's modified time, kept per song in `.from_assistant`.
- **Deleted or renamed files inside a song folder are cleaned up**: Only files the mod copied itself are removed; files you added by hand stay. A name that differs only in letter case is treated as the same file.
- **An empty list from the assistant app no longer deletes every copied song**: The app returns an empty list also when it cannot read `/MuseDash/hwa`.
- **A failed copy no longer destroys the old file**: Files are received as `<name>.part` and then renamed.
- **`mod.log` no longer grows without limit (`log.ts`)**: Over 4 MB it moves to `mod.log.1`.
- **Headers such as `#WAVETABLE` no longer merge notes (`bms/parser.ts`)**: Any key starting with `WAV` was taken as a sound id, so the cell width became 6. Only 2 and 3 character ids count now, as in the PC mod.
- **`npm install` now brings `frida-compile`**: `npm run build` failed on a PC without a global `frida-compile`.

### Added
- `mod/test/rules.test.mjs`: 477 checks.

## v6.8.0-fix9

More logic ported from the PC mod (`muse-dash-test`), checked on a Galaxy S21 (Android 15).

### Added
- **Save "last selection" guard (`saveSelection.ts`, `saveSelectionRules.ts`)**: When the game saves while a custom song is selected, the save's `SelectedAlbumTagIndex` / `SelectedAlbumUid` / `SelectedMusicUidFromInfoList` get the last official selection of this session instead (or the ALL tag and its first song), and the in-memory values are put back right after the save. Without the mod the game no longer points at a song that does not exist, and with the mod it opens on an official song instead of an empty custom-tag list. The default tag is ALL (`1`), not `0` as on PC: in this build tag `0` is Favorites, which opens empty when you have none.
- **Hidden-chart unlock hint (`hiddenGuide.ts`, `hiddenUnlockText.ts`)**: On the song select screen, an official song with a hidden chart shows one line under the top tab bar, e.g. "히든 해금: Master 버튼 여러 번 연타". Not shown for custom songs. Turn it off with `히든해금표시 = false` in `config.txt`.
- **BMS BPM aliases (`bms/parser.ts`)**: `#BPMxx` and `#BPMxxx` aliases in 0-9A-Z (not only two hex digits), with the channel 08 cell width (2 or 3) chosen from the definitions. Values ≤ 0, undefined keys and channel 02 (measure length) are logged as warnings. Charts with a single BPM use a direct time formula. Existing charts give the same note times as before.
- `mod/test/rules.test.mjs`: 452 checks.

## v6.8.0-fix8

Logic ported from the PC mod (`muse-dash-test`), checked on a Galaxy S21 (Android 15).

### Fixed
- **Save cleanup actually runs (`safety.ts`, `saveCleanRules.ts`)**: The Achievement list cleanup called a nonexistent `GetVariable` on `SingletonDataObject`, so virtual song entries (`1999-N`) were never removed from the game save. It now reads lists through the `fields` dictionary and `IValue.get_result`, like the PC `DataManagerSavePatch`, and also cleans `fail_count`, `full_combo_music` and nine Account lists (`History`, `Collections`, `UnlockStages`, …). It runs once on the first save of each session (to remove entries saved before this fix) and after each custom-song battle.
- **Song list empty after restart (`tag/index.ts`, `tag/refreshRules.ts`)**: `RefreshStageDisplayMusics(-1)` ("current tag") was always skipped, so the ALL tag could show no songs. It is now skipped only when the current tag is the custom tag (1999), and the replacement returns `bool` like the original.
- **False ALL PERFECT (`allPerfect.ts`, `records.ts`, `battle/apRule.ts`)**: A play with no input could show the AP banner and save an AP record. AP now needs a full combo, zero Great/Miss/Cool and 100% accuracy.

### Added
- **Per-chart record archive (`records.ts`, `recordArchive.ts`)**: When a song's chart changes, the old chart's record is kept in `files/record/archive/` and comes back when you switch to that chart again. Records are written atomically (temp file + rename). Resetting records from the assistant app also clears the archive.
- **Text encoding detection (`hwa/textDecode.ts`, `hwa/textFile.ts`)**: `hwa info.txt`, BMS and `config.txt` are read as BOM → strict UTF-8 → CP949 / Shift-JIS (Java `Charset` strict mode, chosen by character-class score) → lossy UTF-8. Files saved as Notepad "ANSI" (CP949) or Japanese Shift-JIS now load correctly; valid UTF-8 files read exactly as before.
- **Offline rule tests (`mod/test/rules.test.mjs`)**: `node test/rules.test.mjs` in `mod/` checks the pure rules (382 checks, Node 22.6+).

### Changed
- **Shared IL2CPP helpers (`il2cpp.ts` and most modules)**: Image/class lookup caches and common helpers for Vector3/enum/GameObject creation and Unity object lifetime, from the private build's refactor. `battle/sync.ts` passes the `MethodInfo` to the shared-generic `Singleton<StageBattleComponent>.get_instance` (passing NULL crashed reading `klass` at +0x18).
- Version set to `6.8.0-fix8`.

## v6.8.0-fix7

### Fixed
- **Memory & GC safety**: Rooted `engineSwap.ts` CModule shared memory slots (`orig_slot`, `skipped`, `last_skipped_caller`) and all 14 `NativeCallback` instances passed to `Interceptor.replace` (`safety.ts`, `progress.ts`, `battle/accuracy.ts`, `battle/boss.ts`, `battle/scene.ts`, `tag/index.ts`) via `keepCallback()`. Added `try/catch` guards around all `Interceptor.replace` callback bodies so JS errors fall back cleanly instead of aborting IL2CPP.
- **`cleanSaveData` (`safety.ts`)**: Fixed unbound `subData.class.method("get_fields")` and nonexistent `fieldKeys.class.method("ToArray")` by invoking `subData.tryMethod("get_fields")?.invoke()` and iterating dictionary keys safely via `GetEnumerator()` with `Dispose()`. Removed unused `keysObj`/`keysCount`.
- **Audio pre-decode & handle cleanup (`audio/index.ts`, `audio/clips.ts`, `tag/index.ts`)**: Cleared `lastPreview` when an official song is selected (and checked `DataHelper.get_selectedMusicUid` in `PnlPreparation.OnEnable`) so stale custom songs are not pre-decoded. Disposed `FileStream`/`VorbisWaveReader` on construction/clip errors and unpinned warm-up `Thread` handles once finished.
- **Chart injection (`chart/inject.ts`)**: Freed the previous battle's pinned `MusicData[]` `GCHandle` before pinning the new array, and clamped `readListSample()` to `list._size`.
- **All-Perfect (`allPerfect.ts`)**: Used `GameObject.alloc()` + `.ctor(1)` instead of `GameObject.new()` + `.ctor(1)` (avoiding a leaked empty `GameObject`), and masked `TouchResult` `resultCode` with `& 0xFF`.
- **Video BGA (`videoBga.ts`)**: Properly released and destroyed `RenderTexture` and `hwa_bga*` `GameObject`s in `release()`, released active video BGA if `시네마=false` mid-battle, stopped polling `get_isPrepared` after the 20s timeout, and validated/normalized local file paths for `set_url`.
- **Assistant sync (`hwa/assistant.ts`)**: Added path-traversal validation on remote relative paths, null check on `openInputStream()`, nested `try/finally` closing both input and output streams, and `try/catch` around `.from_assistant` marker creation.
- **Records (`records.ts`)**: Wrapped `JSON.parse` in `try/catch`, added null checks for `TaskStageTarget.get_instance()`, and logged non-zero `rename()` return codes.
- **BMS parser & WAV (`bms/wav.ts`, `bms/parser.ts`)**: Added word/delimiter boundaries to boss scene regex, validated base36/hex WAV IDs in `detectWavCellWidth()`, and removed unused `calculateTime()`.
- **Battle sync (`battle/sync.ts`)**: Reset cached `stage`/`bgm` pointers on `StageBattleComponent.End`/`Exit`, and replaced the hardcoded `0x433CE8C` `GetDSPBufferSize` RVA with dynamic `AudioSettings.tryMethod("GetDSPBufferSize", 2)` resolution.
- **Installer (`install/install.ps1`)**: Added bounds checking when scanning smali `.annotation` blocks and redacted `--ksPass`/`--ksKeyPass` values in error logs.

### Changed
- **Update resilience & performance**:
  - `probe()` now returns `{ ok, results }`; `index.ts` gates RVA-dependent modules (`safety`, `custom-chart`, `custom-tag`, `autoplay`, `all-perfect`, `fever`, `records`) on probe success and logs a clear version-mismatch error instead of hooking arbitrary addresses.
  - Disabled `installBgaProbe()` in production builds (`index.ts`) to eliminate per-frame `GameObject.Find` overhead in menus.
  - Made `installBga()` return immediately when `BGA_PLAYBACK === false` without attaching hooks, frame callbacks, or intervals; removed unused `RVA.InvokeFever` and `RVA.LoadFromName`.
  - Added `fileStamp()` (`stat` size + mtime) check in `config.ts` so `config.txt` is only read when modified and read at most once per change.
  - Removed redundant `currentCustomSong()` `GlobalDataBase` lookups in `autoplay.ts` and `fever.ts` when `battleSong()` is null.
  - Refreshed `song.fileNames` and cleared `song.difficultyCharts` inside `reloadManifest()` (`hwa/library.ts`).
- **Cleanup & docs**: Removed empty 0-byte `install/install-termux.sh`, updated `.gitignore`, `AGENTS.md`, `README.md`, and docs (`BUILD_CLONE.md`, `termux_install.md`, `modder_cookbook_step_by_step.md`, `paper_frida_gadget_android_modding.md`), and set version to `6.8.0-fix7`.

## v6.8.0-fix6

### Fixed
- **Progress bar**: Updated every frame using `game clock / custom song length` so it reaches 100% cleanly at song end and stays full until the next battle. (#17)

### Added
- **Background BGA via transplanted Unity `VideoPlayer`** (engine-swapped APK only): Added `engineSwap.ts` (`scripting_method_invoke` NULL-method guard) and `videoBga.ts` (`VideoPlayer` without a C# wrapper driving a `RenderTexture` behind notes).
- Added read-only BGA feasibility diagnostics (`bgaProbe.ts`).

### Changed
- Disabled the earlier `MediaPlayer` `SurfaceView` overlay (`BGA_PLAYBACK = false`).
