[한국어](../docs/ARCHITECTURE.md) · [English](ARCHITECTURE.md) · [日本語](../docs-ja/ARCHITECTURE.md) · [简体中文](../docs-zh-CN/ARCHITECTURE.md)

> This is a translation of the Korean document.

# Architecture Overview (Muse Dash Android 6.8.0, arm64-v8a)

Port of the custom chart pipeline from the PC mod [muse-dash-test](https://github.com/magjangin/muse-dash-test) (MelonLoader + Harmony, C#) to **Frida Gadget + [frida-il2cpp-bridge](https://github.com/vfsfitvnm/frida-il2cpp-bridge) (TypeScript)**. MelonLoader/LemonLoader would not launch on this build, so it was not used.

## Game Info

- Unity 2019.4.41f1, **IL2CPP**, metadata v24.4. The Java side is only the stock `UnityPlayerActivity`, so all hooks attach to `libil2cpp.so`.
- The RVAs below apply strictly to 6.8.0 (`versionCode 632`) arm64. If the app updates, all must be re-located. Most modules look up symbols **by name** via the bridge (`probe.ts` verifies name ↔ RVA and logs it), so numeric RVAs are used only by a few modules.
- Game hotfixes update assets (albums) only and do not modify code.

## Flow

```
App start ─ Gadget (script mode) → files/mod.js
  └ Il2Cpp.perform
      ├ safety      Block score upload & cloud save
      ├ customChart Scan files/hwa/<song>/ → BMS parse → virtual song 1999-N
      ├ tag/        Register "Experimental Mode" tag, album & songs after MusicTagManager.InitAlbumTagInfo
      ├ battle/     Boss, scene, timer, accuracy, offset
      ├ ghost / hitpoints / progress
Song select ─ LoadFromName hook: hwa_cover_1999-N → Sprite, hwa_demo_1999-N → AudioClip
Battle start ─ DBStageInfo.SetRuntimeMusicData → BMS → inject MusicData array
          └ Main song AudioClip: swap to song folder OGG when loaded by host song's music key
Every frame ─ Leave UnityGameManager.LoopUpdate → HitPoints retry, progress bar, sync sample
```

## Files ↔ PC Originals

| TS File | PC Original | Role |
|---|---|---|
| `bms/parser.ts` | `Bms/BmsParser.cs` + `.Lexer.cs` + `BmsModels.cs` | BMS → notes, BPM, timing. `#BPMxx`/`#BPMxxx` 0–9A–Z aliases, channel 08 cell width 2/3 detection (`bpmCellWidth`), fast path when single BPM (`constantBpmOf`) |
| `bms/wav.ts` | `Bms/BmsWavParser.cs` | `#WAV` filename → uid, dt, note type, boss marker |
| `hwa/manifest.ts` | `Patches/Hwa/HwaManifestLoader.cs` | `info.txt` parser (same key rules & precedence) + `android delay` |
| `hwa/library.ts` | `HwaResourceManager(.Bms).cs`, `Core/CustomContentIds.cs` | Song folder scan, virtual uid `1999-N`, per-difficulty chart loading |
| `hwa/textDecode.ts` | `Core/TextFileDecoder.cs` | BOM → strict UTF-8 → CP949/Shift-JIS (charset scoring) → lossy UTF-8 detection (pure rules) |
| `hwa/textFile.ts` | `Core/TextFileDecoder.cs` | Read user text: legacy encodings decoded via strict Java `Charset` (`x-windows-949` / `windows-31j`) |
| `hwa/chartFiles.ts` | `Bms/BmsFileNames.cs`, `Bms/BmsHostMaps.cs` | Pure rules choosing chart file and host chart asset |
| `hwa/difficulty.ts` | `Core/CustomRecordStore.cs` | Read battle difficulty (`m_MapDifficulty`) and menu tab (`selectedDiffTglIndex`) |
| `chart/spec.ts` | `DBStageInfoExperimentChart.*.cs`, `BmsNoteMatcher.cs`, `BmsDtTable.cs` | Note spec, prefab, dt, automatic boss swap |
| `chart/inject.ts` | `DBStageInfoExperimentChart.cs` + `.Sorting.cs` | Build `MusicData` array, simultaneous hits, `showTick` sorting |
| `customChart.ts` | `DBStageInfoPatch.cs` | `SetRuntimeMusicData` hook, `delay` |
| `tag/` (`index`·`virtual`·`icon`·`sprite`) | `CustomTagRegistry.cs`, `CustomTagPatch.cs` | Tag, virtual album, virtual songs, titles, covers |
| `tag/refreshRules.ts` | `Core/TagRefreshRules.cs` | Whether to skip `RefreshStageDisplayMusics`: always for `1999`, for `−1` only when current tag is `1999` |
| `audio/` (`index`·`clips`·`ogg`) | (Matches PC `9ee7036`) | Preview streaming clips & pre-decoded main audio |
| `battle/` (`boss`·`scene`·`sync`·`accuracy`) | `BossPatch.cs`, `GameMusicScene*Patch.cs`, `SceneFlowPatch.cs`, `NoteAnimationSyncPatch.cs`, `APModPatch.Accuracy.cs`, `OffsetHookPatches` | Battle helpers |
| `ghost.ts` | Show ghost notes | Spine timeline alpha |
| `hitpoints.ts` | `ExperimentHitPointInstaller.cs` | Restore judgment target rings lost after scene transitions |
| `progress.ts` | `ProgressBarPatch.cs`, `HwaSyncManager` | Progress bar = game clock / custom OGG duration, every frame from `FixedOffset`, 100% at `StageBattleComponent.End` |
| `hpText.ts` | `HpMod/ChangeHealthValuePatch.cs`, `HywTextStyler.cs` | Custom song HP bar text `"made in 화영왕"` |
| `safety.ts` | `Patches/Save/DataManagerSavePatch.cs` (+ Android upload block) | Block server uploads, clean virtual song traces from Achievement/Account lists right before `DataManager.Save` |
| `saveCleanRules.ts` | `Patches/Save/DataManagerSavePatch.cs`, `Core/CustomContentIds.cs` | List names to clean (`highest`, `fail_count`, `*_pass`, `History`, etc.) and when to clean (pure rules) |
| `saveSelection.ts` | `Patches/Save/SaveSelectionGuard.cs` | On `DataManager.Save` enter, if `SelectedAlbumTagIndex`/`SelectedAlbumUid`/`SelectedMusicUidFromInfoList` is custom, write last official selection via `Nice.Interface.VariableUtils.SetResult` and restore in `onLeave` |
| `saveSelectionRules.ts` | `Core/SaveSelectionRules.cs` | What counts as custom and what to replace it with (pure rules). Default tag is ALL (1): in this build 0 is Favorites |
| `hiddenGuide.ts` | `Patches/Menu/Stage/HiddenUnlockGuide*.cs` | After `PnlStage.RefreshDiffUI`, show 1-line hint from `DBConfigHideMusic` below tab bar (parent of `m_BtnOwn`). New GameObject on UI layer (`Camera_2D` cullingMask = UI) |
| `hiddenUnlockText.ts` | `Core/HiddenUnlockText.cs` | `invokeType` · `diffIndex` → hint text (pure rules) |
| `spine/` (`index`·`build`·`files`·`actions`) | `Spine/CustomSkinInjector.cs`, `NoteSkinInjector.cs`, `NoteSkinRules.cs` | Custom Spine skins |
| `records.ts` | `CustomRecordStore.cs`, `PlayRecordMerge.cs`, `CustomRecordUiPatchHelper.cs` | Custom song best records (`files/record/<song_folder>_<difficulty>.json`) and ready/victory screen display |
| `recordArchive.ts` | `Core/RecordArchive.cs` | Archive old records to `record/archive/<slot>.<fingerprint>.json` when chart fingerprint changes (pure rules) |
| `autoplay.ts` | `AutoPlayPatch.cs` | Autoplay from `info.txt` / `config` |
| `allPerfect.ts` | `APModPatch.cs`, `ForcePerfectPatch.cs` | Forced Perfect, victory screen `"ALL PERFECT !"` banner |
| `battle/apRule.ts` | `Core/AccuracyMath.cs` (`IsAllPerfect`) | AP = full combo + Great/Miss/Cool 0 + 100% accuracy (pure rules) |
| `fever.ts` | `ChangeFeverValuePatch.cs` | Block Fever charge |
| `christmas.ts` | `Patches/Scene/ChristmasFestivalPatch.cs` | Christmas background & boss (per-song `info.txt` or `config`) |
| `videoBga.ts` | `HwaBattleMediaController.Video.cs`, `HwaSyncManager` | Engine-swapped APK only: create native `VideoPlayer` via engine functions (`FindTypeByName`, `AddComponentUnchecked`), invoke icalls via fake wrapper, display `RenderTexture` on `Camera_2D` canvas (`sortingOrder −100`), sync to `bgm.time`, disable Fever background (`FeverEffectManager.m_Background`) |
| `engineSwap.ts` | (Android only) | On unstripped `libunity.so`, CModule NULL-method guard on `scripting_method_invoke` (skips missing C# callbacks) |
| `config.ts` | `InputOverlay.Config.cs` | Global `config.txt` settings, reloaded every 1 second |
| `cacheRestore.ts` | (Android only) | Extract archived patch OBB (tar) into `files/` to restore DLC asset cache |
| `index.ts` | — | Entry point: restore cache & import songs (pre-Unity) → poll `libil2cpp.so` → install modules inside `Il2Cpp.perform(..., "free")` |
| `frame.ts` | — | Per-frame callback (`UnityGameManager.LoopUpdate` `0x1E62D24`) |
| `perf.ts` | (Matches PC `9ee7036` profiling) | `frame-hitch` / `audio-update` lag logs, module `perfMark`s |
| `watchdog.ts` | (Android only) | Dump all thread backtraces to `mod.log` if frame stalls too long |
| `log.ts` | — | Single-line JSON logs in `files/mod.log` (script mode does not print to logcat) |
| `native.ts` | — | Decimal read/write, libc dir/file checks, pinned Il2Cpp strings, µs clock `nowUs` |
| `il2cpp.ts` | — | Shared helpers: class/image lookup cache, byte arrays, `Color`/`Vector2`/`Vector3`/enum/`GameObject` creation, Unity Object liveness/destroy |

## Key Hooks

| Target | RVA | Purpose |
|---|---|---|
| `MusicTagManager::InitAlbumTagInfo` | `0x1DE4E34` | Register custom tag after return |
| `MusicTagManager::RefreshStageDisplayMusics` | `0x1DE38C0` | Skip tag 1999 (original throws NRE); skip −1 only when current tag is 1999 and return `false` |
| `MusicInfo::GetLocal` | `0x1CAC538` | Virtual song title & artist (replace) |
| `DBConfigLocalALBUM::GetLocalAlbumInfoByIndex` | `0x20C2600` | `listIndex ≥ 100000` → virtual song info (replace) |
| `DBConfigAlbums::GetAlbumInfoByMusicInfo` | `0x1D36274` | Virtual song → virtual album |
| `ResourcesManager::LoadFromName<T>` | `0x1FDA3D4` | Replace cover Sprite and preview/main AudioClip (all reference-type `T`s share this body; `x2` = `MethodInfo`) |
| `DBStageInfo::SetRuntimeMusicData` | `0x20D29D4` | Inject chart after return |
| `DBStageInfo::get_delay` | `0x20D2860` | Override returned `Decimal` to `android delay` |
| `Boss::InitBossObject` / `Boss::Play` | — (by name) | Replace starting boss, `swap:<boss>:<scene>` |
| `GameMusicScene::LoadScene` | — (by name) | Switch to `info.txt` scene |
| `StageBattleComponent::IsIgnoreCurrentNoteChecking`, `GameMusicScene::IsIgnoreCurrentNoteChecking` | `0x1D65334` / `0x1D521A0` | Return `true` for custom songs |
| `GameMusicScene::InitTimer(Decimal)` | — (by name) | Song duration + 30 seconds |
| `StageBattleComponent::FixedOffset` / `FixedMusicOffset` | — / `0x1D60668` | Set `<offset>k__BackingField` (`+0xA8`) = `info.txt` offset after return |
| `TaskStageTarget::GetTrueAccuracy(New)` | `0x205BBC4` / `0x205B79C` | Custom song accuracy formula (replace) |
| `StageBattleComponent::GetTimeProgress`, `PnlBattle::<MusicProgressInit>b__48_1` | `0x1D5F4A8` / — | Progress ratio (replace) |
| `UnityGameManager::LoopUpdate` | `0x1E62D24` | Frame callback |
| `ChangeHealthValue::OnGameStart` / `OnHpRateChange` | `0x1BA4B74` / `0x1BA4EC0` | After return, set HP bar `text` (`+0x18`) to `"made in 화영왕"`. Only `OnHpRateChange` writes HP text, and there are 2 instances per battle (one with `text == null`), so it fires twice each |
| `StatisticsManager::UploadScore` / `GameAccountSystem::Synchronize` | `0x1ED32E8` / `0x22F5D78` | No-op (replace) |

## Data Layout (This Build)

- `MusicData`, `NoteConfigData`, `MusicConfigData`, and `MusicExInfo` are **structs** (no PC 6.7.0 boxing pitfall). `List<MusicData>._items` is an array of `0x160`-byte elements, so allocate a new array and update `_items` (`0x10`) / `_size` (`0x18`) / `_version` (`0x1C`). Array elements start at `+0x20`.
- `MusicData`: `objId` 0, `tick` 4, `configData` `0x18`, `noteData` `0x50`, `isLongPressing` `0x110`, `doubleIdx` `0x114`, `isDouble` `0x120`, `isLongPressEnd` `0x121`, `longPressPTick` `0x124`, `endIndex` `0x134`, `dt` `0x138`, `longPressNum` `0x148`, `showTick` `0x14C`.
- `System.Decimal` = `{flags(scale<<16, sign bit31), hi, lo, mid}`. Returned in `x0:x1`; value arg takes two GPRs.
- `MusicInfo`: `uid` `0x20`, `name` `0x28`, `author` `0x30`, `music` `0x40`, `demo` `0x48`, `cover` `0x50`, `noteJson` `0x60`, `unlockLevel` `0xDC`, `m_AlbumIndex` `0xE8`, `m_AlbumUidIndex` `0xEC`, `m_AlbumUidName` `0xF8`, `listIndex` `0x10`.

## How Virtual Songs Are Built

- `MemberwiseClone` the host song's (`uid` in `info.txt`) `MusicInfo`, then update `uid` (`1999-N`), title, composer, level designer, and difficulties.
- **Keep the host's album json index (`m_AlbumIndex`).** Setting 2000 like on PC kills the process with an `ALBUM2000` load exception.
- **Keep the host's music key (`music`) as well.** Setting a virtual key causes the game to try downloading a bundle and show `"Failed to download data"`. During battle, when loading by the host key, swap to the song folder's OGG if the current song is custom.
- Change only the cover/preview keys to `hwa_cover_1999-N` / `hwa_demo_1999-N` and supply them in `LoadFromName`. For titles, set `listIndex` to `100000+N` and override `GetLocalAlbumInfoByIndex`.
- Tag icons must use a `file://` path (without the prefix, it is parsed as an HTTP URL).

## BGM Sync

Game formula: music start = `−delay + offset` seconds after `GameStart`; music position = `elapsed + delay − offset` (`get_getMusicOffset`).

`delay` in PC mod `info.txt` (e.g., `−0.575`) is tuned for the PC streaming BGM path, so using it verbatim on Android makes music 0.57s late (observed). Therefore Android ignores `delay`, defaults to `0`, and adjusts only via `android delay` if needed. `offset` is written in the same order as PC (**after leaving** `FixedOffset`/`FixedMusicOffset`). Observed `music − game clock`: **+0.008 s**.

## Rules Followed When Hooking

- If original can throw a managed exception, use `Interceptor.replace` without calling original instead of `Interceptor.attach`. If a managed exception crosses a Frida `attach` frame, it aborts via `Il2CppExceptionWrapper`.
- Call managed code via bridge `invoke` (converts exceptions to JS errors). Wrap each module in `guard()` so one failure doesn't stop the rest. Frame callbacks also disable only that feature on failure.
- Wait for module load with bridge `Il2Cpp.perform` polling instead of `attachModuleObserver` (observer triggers linker SIGABRT).
- In `script` mode, console output doesn't go to logcat, so write single-line JSON to `files/mod.log`.

## What Was Tried and Failed

| Attempt | Outcome → What Was Done Instead |
|---|---|
| Port MelonLoader/LemonLoader | Won't boot on this build → Frida Gadget |
| Gadget `listen` mode + PC session | Hooks vanish when session drops → `script` mode |
| Virtual album json index 2000 | Aborts on `ALBUM2000` exception → keep host index + replace `GetLocal` |
| Virtual `music` key | Bundle download failure popup → keep host key, swap in battle |
| `GameMusicScene.Run` as frame hook | Called only once at `GameStart` → `UnityGameManager.LoopUpdate` |
| Writing `offset` before seek | Overwritten by original → write after leaving, same as PC |
| Using PC `delay` verbatim | Music 0.57s late → `android delay` (default 0) |
| `AudioSettings.get_outputSampleRate` | Stripped out → assume 48 kHz (for logging) |
| Reusing skin asset verbatim next battle | Returning to menu unloads original material's shader (battle asset bundle), turning skin material into `Hidden/InternalErrorShader` → invisible character. Sync shader, keywords, and `renderQueue` from this battle's original material on reuse (`spine/build.ts` `syncShader`) |
| BGA via MediaPlayer + `TextureView` | Unity window hardware acceleration is off so surface never creates, never played once → `SurfaceView` |
| `SurfaceView` overlay + `setAlpha` | Alpha failed so video covered screen (even fixed via layer alpha it covers notes), plus avg 2.6 ms binder calls on game thread → kept disabled, transplanted VideoPlayer |
| Running unstripped engine directly | Calls missing NavMesh C# callback every frame → SIGSEGV → `scripting_method_invoke` NULL guard |
| Writing to `CModule` (TinyCC) globals | Read-only page → SIGSEGV → JS `Memory.alloc` + `extern` |
| `VideoPlayer` `CameraFarPlane` + `Camera_2D` | Sprites don't write depth so video covers notes & UI → `RenderTexture` + canvas (`sortingOrder −100`) |
| Dedicated video camera (`depth −2`) far/near planes | Video frames tick but nothing appears on screen → `RenderTexture` + canvas |
