[한국어](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

> This is a translation of the Korean README. Linked documents are written in Korean.

# muse-dash-phone 🎵📱

**A mod for playing your own BMS custom charts in Muse Dash for Android.**
It brings the custom chart pipeline and convenience features of the PC mod [muse-dash-test](https://github.com/magjangin/muse-dash-test) (MelonLoader) to Android **without rooting**. It works with Frida Gadget + TypeScript ([frida-il2cpp-bridge](https://github.com/vfsfitvnm/frida-il2cpp-bridge)).

> This repository contains **no game files at all** (APK, OBB, `libil2cpp.so`, dumps, or decompiled code). Extract the game yourself from the legitimately owned copy installed on your own device.

---

## ✨ Features

Everything below has been verified on a real device (Galaxy S21, Android 15).

- **"Experimental Mode" (`실험 모드`) custom tag** — A new tag with its own icon appears in the tag list on the song select screen, and custom songs appear under it in the **"Experimental Album" (`실험 앨범`)**.
- **Virtual song `1999-N` system** — One song folder is one song. Title, composer, level designer, difficulty, **jacket**, and **preview** are all displayed correctly.
- **BMS → note injection** — Fully compatible with the PC mod's BMS parser and WAV rules. Full support for normal notes, long notes (holds), mashers, simultaneous hits, ghosts, hearts, music notes, and dt (lead-in display time).
- **AutoPlay** — Flawless automatic play through the whole song, with the Sleepwalker Girl Rin animation.
- **Forced Perfect & All-Perfect effect (All-Perfect)** — Promotes every hit judgment to PERFECT and shows a golden "ALL PERFECT !" banner on the clear (victory) screen. An AP is only recognized for a full combo with Great, Miss, and Cool all at 0 and 100% accuracy (a run where nothing was hit is not an AP).
- **BGA background video playback (requires an engine-swapped APK)** — The Unity video module stripped from the game build is restored in an APK whose `libunity.so` has been replaced with an unstripped Unity runtime of the same version (2019.4.41f1), and the song folder's `.mp4` is laid behind the notes as the background (same look as on PC, kept during Fever, 8–9 ms from the BGM on average). The install script and release mod.js in this repository alone do not swap the engine, so BGA stays off. How it works: [docs/paper_video_module_transplant.md](docs/paper_video_module_transplant.md).
- **Fever charge control (Fever)** — The `피버충전금지` (no Fever charge) option can block Fever from triggering.
- **Main song BGM & high-precision sync** — Plays `music.ogg` from the song folder. Measured music − game clock sync: **+0.008 s**.
- **Boss swap & scene transitions** — Automatically picks the first boss from the BMS and swaps bosses mid-song (`swap:<boss>:<scene>`), and automatically restores the **judgment target rings (HitPoints)** that go missing when the scene changes.
- **Accuracy & progress bar sync** — Calculates accuracy from the custom song's actual note count, draws the progress bar every frame as game clock ÷ song length, and fills it to the end when the song finishes.
- **Custom song best records** — Best score, grade, combo, accuracy, and clear count per song and difficulty are saved separately in `files/record/` and shown on the ready screen and the victory screen (the game save is not touched, and autoplay is not recorded). If you change a chart, the records of the old chart are archived in `files/record/archive/`, and if you switch back to that chart, its records continue.
- **Automatic text encoding detection** — Reads `hwa info.txt`, BMS, and `config.txt` not only in UTF-8 (including BOM) and UTF-16, but also when saved as Notepad 'ANSI' (CP949) or as Japanese BMS (Shift-JIS).
- **3-character / base-36 BMS BPM aliases** — Reads not only 2-character hex aliases such as `#BPM01` but also aliases like `#BPMA1` and `#BPM001` (0-9, A-Z), and works out the cell width (2 or 3 characters) of channel 08 from the definitions. Values of 0 or less, undefined keys, and the measure length (02) channel are logged as warnings.
- **Hidden unlock hints** — When you pick an official song that has a hidden chart on the song select screen, the unlock condition is shown in one line just below the tab row at the top, e.g. `히든 해금: Master 버튼 여러 번 연타` ("Hidden unlock: tap the Master button repeatedly") (custom songs excluded; setting `히든해금표시`).
- **Christmas background & boss** — If you write `크리스마스 배경 = 활성화` in a song's `hwa info.txt`, scene 5 changes to the Christmas version (`scene_05_christmas`) and the Christmas boss regardless of the date. To change official songs too, use the `강제크리스마스` setting.
- **Health bar text** — In custom song battles, `made in 화영왕` is shown in place of `250/250` on the health bar (official songs are unchanged).
- **Custom Spine skins** — Put Spine 3.8 JSON sets (`name.json`, `.atlas`, `.png`) in `files/skin test/character/` (characters and ghosts, all songs) and `files/skin test/note/` (notes, Christmas songs only), and they are applied in battle. See "Adding custom skins" below.
- **Global settings system (`save custom key/config.txt`)** — Turn autoplay, All-Perfect, Fever, and more on and off in real time just by editing a text file, without closing the game (hot reload).
- **Safeguards** — Completely blocks score uploads and cloud save requests to avoid the risk of an account ban. Right before the game save is written, traces of virtual songs (best records, clear lists, recent songs, etc.) are removed, so no songs missing from the save are left behind even after you remove the mod. If the save is written while a custom song is selected, the save's "last selection" is set to the last official song you picked (or the first song of the ALL tag if there is none), so the game opens on an official song instead of an empty list even if you remove or re-enable the mod.

---

## ⚙️ Global settings (`save custom key/config.txt`)

The PC mod's settings system has been ported to Android. The settings file is created automatically the first time the game starts, and **edits to the file take effect in real time within 1 second, without closing the game**.

### Settings file path
```text
/sdcard/Android/data/com.prpr.musedash.mod/files/save custom key/config.txt
```

### Settings and defaults
```ini
오토플레이 = false
강제퍼펙트 = true
피버충전금지 = false
시네마 = true
고스트노트보이기 = true
강제크리스마스 = false
스파인스킨 = true
히든해금표시 = true
```

| Setting | Default | Description |
|---|:---:|---|
| **`오토플레이`** (autoplay) | `false` | When set to `true`, Sleepwalker Girl Rin (zzz animation) appears and every note is played automatically |
| **`강제퍼펙트`** (forced Perfect) | `true` | Corrects every hit (Miss/Cool/Great) to Perfect and shows the golden ALL PERFECT banner on victory |
| **`피버충전금지`** (no Fever charge) | `false` | When set to `true`, blocks the Fever gauge from charging (Fever disabled mode) |
| **`시네마`** (cinema) | `true` | Enables BGA background video playback when the song folder has an `.mp4` |
| **`고스트노트보이기`** (show ghost notes) | `true` | Renders semi-transparent ghost notes clearly (opacity 1.0) |
| **`강제크리스마스`** (force Christmas) | `false` | Turns on the Christmas (December 24–25) effects regardless of the date. The scene 5 background and boss of official songs change. Custom songs follow only the song's `info.txt` option |
| **`스파인스킨`** (Spine skins) | `true` | Applies the custom Spine skins in `files/skin test/` |
| **`히든해금표시`** (show hidden unlocks) | `true` | Shows the hidden chart unlock condition in one line below the tab row on the song select screen |

> **Tip:** A feature is enabled if either the setting in an individual song's `hwa info.txt` or the global setting is turned on.

---

## ⚠️ Please read first

- **Game version 6.8.0 (versionCode 632), arm64 only.** Memory addresses differ in other versions, so it will not work. **Be sure to turn off automatic updates for Muse Dash** in the Play Store.
- The original app is left untouched; a **clone with a changed package name (`com.prpr.musedash.mod`)** is installed separately.
- Because the clone has a different signature, Google Play sign-in and cloud saves do not work. It is **for offline experiments only**.
- **Do not submit custom song scores to the official leaderboards.** The mod blocks uploads, but abnormal play can put your account at risk.
- **No code for unlocking paid content (DLC, Muse Plus) is included.** Use built-in songs or songs you already own as host songs.

---

## 📦 What you need

- **A Windows PC** and a USB cable (or a [Termux environment](docs/termux_install.md) for running on the phone alone)
- **Java 17 or later (JDK)** — [Eclipse Temurin](https://adoptium.net) recommended
- **Node.js 20 or later** — used for bundling the TypeScript mod
- **An Android device** with the legitimately owned Muse Dash 6.8.0 installed from the Play Store and its 2 GB of assets fully downloaded
- **USB debugging** enabled in the device settings

---

## 🚀 Installation

### 1. Build the mod bundle
```bash
cd mod
npm install
npm run build
```
This creates the `mod/dist/mod.js` file.

### 2. Run the one-click install script
With the device connected over USB, double-click **`install/install.bat`**.

What the script does:
1. Extracts the legitimately owned APK from the device
2. Patches the package name to `com.prpr.musedash.mod`, injects Frida Gadget, and re-signs it
3. Copies/installs the clone APK and the OBB (2 GB)
4. Automatically places the built `mod.js` on the device

> **📱 Want to install on the phone alone, without a PC?**  
> A one-click automatic script for Termux has not been released yet. Instead, the [Termux installation guide (docs/termux_install.md)](docs/termux_install.md) walks you through a **manual installation** using wireless debugging (`adb pair` / `adb connect`) and the Termux packages (`openjdk-17`, `android-tools`, `xz-utils`, `curl`).

### 3. Quick updates after editing the mod source
After editing the TypeScript code, you do not need to reinstall the APK; just push `mod.js` and it updates immediately:
```bash
npm run build
adb push dist/mod.js /sdcard/Android/data/com.prpr.musedash.mod/files/mod.js
```

---

## 🎵 Adding custom songs

```text
/sdcard/Android/data/com.prpr.musedash.mod/files/
├─ mod.js
├─ hwa_tag_icon.png          ← Experimental Mode tag icon (optional)
├─ save custom key/
│  └─ config.txt             ← Global mod settings (autoplay, All-Perfect, Fever, etc.)
└─ hwa/
   ├─ babyshark/             ← Song folder 1 (English folder names recommended)
   │  ├─ hwa info.txt        ← Song metadata
   │  ├─ chart.bms           ← BMS chart (you can add more files per difficulty)
   │  ├─ music.ogg           ← Background music
   │  ├─ cover.png           ← Jacket image
   │  └─ bg.mp4              ← BGA background video (optional)
   └─ neon/                  ← Song folder 2 ...
```

### Adding songs with the Muse Dash Mod Assistant app (Android 11+)

Songs downloaded with the [Muse Dash Mod Assistant](https://github.com/magjangin/muse-dash-app-support-tool) app are saved to `/sdcard/MuseDash/hwa/`.
On Android 11 and later, the game cannot read files in this folder directly, so **when the game starts**, the mod fetches the songs from the assistant app and copies them into the `hwa/` folder above (`src/hwa/assistant.ts`).

- Only new files or files whose size has changed are copied. A `.from_assistant` marker file is created in each imported song folder.
- For songs deleted in the assistant app, only folders that have `.from_assistant` are deleted. Songs you added directly with adb are not touched.
- After downloading songs, you must **fully close and restart** the game for them to show up.
- If you force-stopped the game or rebooted the device, open the assistant app once, or start the game with the assistant app's launch button. This restores the permission to fetch songs.
- The result is recorded in the `assistant-sync` line of `mod.log` (`copied` = number of files copied, `removed` = number of songs deleted).

### Main `hwa info.txt` keys
Supports exactly the same format as the PC mod.

| Example key | Description |
|---|---|
| `내가 가져올 uid` | UID of the host song to clone (e.g. `0-4`) |
| `커스텀 곡 제목` | Song name shown on the game screen (e.g. `아기상어`, `neon`) |
| `커스텀 아티스트` | Composer name |
| `레벨 디자이너` | Chart creator name |
| `씬 번호` | Background scene number (e.g. `1` to `12`) |
| `난이도 1` ~ `난이도 5` | Level number for each difficulty (`null` for difficulties that do not exist) |
| `난이도 1 bms` ~ `난이도 5 bms` | Chart file to play at that difficulty (the default chart if omitted) |
| `offset` | Chart offset (in seconds) |
| `android delay` | Music delay correction for Android only (in seconds, default `0`) |
| `오토플레이` | When `활성화` (enabled), autoplay for this song only |
| `시네마` | When `활성화` (enabled), plays the BGA background video |
| `커스텀 곡 고스트 보이기` | When `활성화` (enabled), forces ghost notes to render |

### Charts per difficulty

Put a BMS file for each difficulty in the song folder and write the file names in `hwa info.txt`.

```text
난이도 1 : 3
난이도 2 : 7
난이도 3 : 11
난이도 1 bms : easy.bms
난이도 2 bms : hard.bms
```

- Difficulties without an entry use the default chart. Among the files not assigned to a difficulty, `chart.bms` / `main.bms` / `test.bms` is picked first, and otherwise the first file in name order. In the example above, the song folder's other BMS is used for Master.
- Songs without any `난이도 N bms` lines share one file across all difficulties, as before.
- Only `.bms` files inside the song folder are accepted. If the file is missing or the value is invalid, the reason is written to `mod.log` and the default chart is used.
- Difficulties that the host song does not have also work (e.g. `0-4`, which has no Master).
- Records are saved separately for each difficulty, so editing the chart for one difficulty leaves the records of the other difficulties intact.

For writing BMS charts and the `#WAV` naming rules, see the PC guides:  
[CUSTOM_CHART_GUIDE](https://github.com/magjangin/muse-dash-test/blob/main/docs/guides/CUSTOM_CHART_GUIDE.md) · [BMS_PARSING](https://github.com/magjangin/muse-dash-test/blob/main/docs/guides/BMS_PARSING.md)

### Christmas songs

```ini
씬 번호 : 5
크리스마스 배경 = 활성화
```

This only matters for scene 5 songs (the Christmas version exists only for scene 5). The background changes to `scene_05_christmas`, the scene 5 boss (`0501_boss`) changes to the Christmas boss, and the note skins below are applied only to this song.

---

## 🎨 Adding custom skins

```text
/sdcard/Android/data/com.prpr.musedash.mod/files/skin test/
├─ character/
│  └─ char_1_rock/          ← Character (5 fixed names)
│     ├─ char_1_rock.json
│     ├─ char_1_rock.atlas
│     └─ char_1_rock.png
└─ note/
   └─ 0512_road/            ← Note (the game's original skeleton name)
      ├─ 0512_road.json
      ├─ 0512_road.atlas
      └─ 0512_road.png
```

- The five **character** set names are `char_3_black`, `char_1_sleepy`, `char_1_rock`, `char_1_rampage`, and `char_3_violin`. They are applied to that character's battle object and ghost in all songs (the shadow stays as is).
- A **note** set name is the game asset name with `_SkeletonData` removed (`0512_road_SkeletonData` → `0512_road`). Note skins are applied **only to Christmas songs**. If the skin lacks even one of the animation names that the note prefab calls, that note uses the original.
- Only files exported as **JSON** from the Spine **3.8** editor are read (`.skel` binaries are not supported). The scale is original × 2 (by convention, skins edited from an imported original `.skel` have their coordinates halved, same as the PC mod).
- The three files and the folder must have the same name, and the page name on the first line of the `.atlas` must match the PNG name. If the format is wrong, the set is skipped so that the game does not crash, and the reason is logged in `mod.log` as `skin-bad-files`.
- Push the folders from a PC with `adb push`. Folders created on the phone itself may not be readable by the mod because of permissions.
- For how to make them, see the PC guide: [CUSTOM_SKIN_GUIDE](https://github.com/magjangin/muse-dash-test/blob/main/docs/guides/CUSTOM_SKIN_GUIDE.md)

---

## 🔍 Checking the mod log

The mod's execution and judgment state are recorded in a real-time JSON log:
```bash
adb shell cat /sdcard/Android/data/com.prpr.musedash.mod/files/mod.log
```

---

## 🗂️ Project structure

```text
mod/                 TypeScript mod source (npm run build → dist/mod.js)
  test/              Offline checks for pure rules (in mod/: node test/rules.test.mjs)
  src/bms/           BMS parser and #WAV spec analysis
  src/hwa/           Song folder scanning, info.txt parser, per-difficulty charts, assistant app sync, text encoding detection
  src/chart/         Note injection engine
  src/config.ts      Global settings file (config.txt) management and hot reload
  src/autoplay.ts    Autoplay logic
  src/allPerfect.ts  All-Perfect judgment promotion and golden banner effect
  src/videoBga.ts    Unity VideoPlayer BGA (engine-swapped APK only, background behind the notes)
  src/engineSwap.ts  Guard that skips empty C# callbacks in the engine-swapped APK
  src/fever.ts       Fever charge control
  src/battle/        Boss swap (boss), scene and timer (scene), offset and note sync (sync), accuracy (accuracy), AP judgment (apRule)
  src/ghost.ts       Ghost note alpha correction
  src/hitpoints.ts   Judgment target ring scene restorer
  src/progress.ts    Progress bar sync
  src/hpText.ts      Health bar text "made in 화영왕" (custom songs)
  src/records.ts     Custom song best record saving and display (files/record/)
  src/recordArchive.ts  Per-chart record archive rules (files/record/archive/)
  src/safety.ts      Online blocking and save safeguards
  src/saveCleanRules.ts Rules for which virtual songs to remove from the save and when to clean up
  src/saveSelection.ts  Saves an official song instead when the save's "last selection" is a custom song (rules: saveSelectionRules.ts)
  src/hiddenGuide.ts   Hidden unlock hints on the song select screen (text rules: hiddenUnlockText.ts)
  src/christmas.ts   Christmas background and boss (song option, 강제크리스마스)
  src/spine/         Custom Spine skins (characters and notes: file checks, asset creation, hooks)
  src/tag/           "Experimental Mode" tag, virtual album, virtual songs, covers, list refresh rules (refreshRules)
  src/audio/         Custom song preview and main song audio clips (OGG length, clip assembly)
  src/cacheRestore.ts  Unattended restore of the patch OBB tar cache
  src/probe.ts       Verifies per-build RVA matches (version guard)
  src/frame.ts       Per-frame callback (UnityGameManager.LoopUpdate)
  src/perf.ts        Measures frame hitches and audio decode lag
  src/watchdog.ts    Frame freeze watchdog and thread backtrace dumps
  src/log.ts         mod.log writing, feature guard, NativeCallback GC pinning
  src/native.ts      Decimal, libc stat/readdir, pinned Il2Cpp strings, µs clock
  src/il2cpp.ts      Shared helpers such as an IL2CPP class lookup cache and Unity Object creation and liveness checks
install/             One-click automatic install scripts for PC (install.bat, install.ps1)
gadget/              Frida Gadget configuration (Script mode)
docs/                Detailed analysis and documentation
  ARCHITECTURE.md                  Internal hooking RVAs and memory layout
  BUILD_CLONE.md                   Manual clone build procedure
  termux_install.md                Guide to manual installation on the phone alone with Termux
  modder_guide_frida_gadget.md     Why is Frida Gadget the key to Android IL2CPP modding?
  modder_cookbook_step_by_step.md  Practical cookbook for Android Unity IL2CPP modding
  modder_study_roadmap_cs_to_ts.md TypeScript and Frida learning roadmap for C# modders
  paper_frida_gadget_android_modding.md  White paper on the Frida Gadget in-app runtime injection architecture
  paper_video_module_transplant.md       Transplanting the stripped video module (engine swap + VideoPlayer)
CHANGELOG.md         Changes by version
```

---

## 🙏 Credits

- [Frida](https://frida.re/) & Frida Gadget — dynamic binary instrumentation engine
- [frida-il2cpp-bridge](https://github.com/vfsfitvnm/frida-il2cpp-bridge) (vfsfitvnm) — precise Il2Cpp bindings
- [Il2CppDumper](https://github.com/Perfare/Il2CppDumper), [apktool](https://apktool.org/), [uber-apk-signer](https://github.com/patrickfav/uber-apk-signer)
- Original PC mod: [magjangin/muse-dash-test](https://github.com/magjangin/muse-dash-test)
- Muse Dash © PeroPeroGames. This project is an unofficial fan project for pure research and offline custom play.

---

## 📄 License

Code: [MIT](LICENSE). Rights to game-related resources and trademarks belong to their original owners.
