# Changelog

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
