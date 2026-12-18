[한국어](../docs/ARCHITECTURE.md) · [English](../docs-en/ARCHITECTURE.md) · [日本語](ARCHITECTURE.md) · [简体中文](../docs-zh-CN/ARCHITECTURE.md)

> このドキュメントは韓国語版の翻訳です。

# 構造説明 (Muse Dash Android 6.8.0, arm64-v8a)

PC 版 MOD [muse-dash-test](https://github.com/magjangin/muse-dash-test)（MelonLoader + Harmony, C#）のカスタム譜面パイプラインを **Frida Gadget + [frida-il2cpp-bridge](https://github.com/vfsfitvnm/frida-il2cpp-bridge) (TypeScript)** へ移植したものです。MelonLoader/LemonLoader はこのビルドでは起動しなかったため使用していません。

## ゲーム情報

- Unity 2019.4.41f1、**IL2CPP**、metadata v24.4。Java 側は標準の `UnityPlayerActivity` だけなので、フックはすべて `libil2cpp.so` に掛けます。
- 以下の RVA は 6.8.0 (`versionCode 632`) arm64 専用です。アプリがアップデートされたらすべて探し直す必要があります。大半は bridge が**名前で**探すため（`probe.ts` が名前 ↔ RVA を照合してログ出力）、数値 RVA は一部のモジュールのみ使います。
- ゲーム側のホットフィックスはアセット（アルバム）だけを受け取り、コードは変わりません。

## 処理の流れ

```
アプリ起動 ─ Gadget (script モード) → files/mod.js
  └ Il2Cpp.perform
      ├ safety      スコア送信・クラウドセーブ遮断
      ├ customChart files/hwa/<曲>/ スキャン → BMS パース → 仮想曲 1999-N
      ├ tag/        MusicTagManager.InitAlbumTagInfo のあと「実験モード」タグ・アルバム・曲登録
      ├ battle/     ボス・シーン・タイマー・精度・offset
      ├ ghost / hitpoints / progress
選曲     ─ LoadFromName フック: hwa_cover_1999-N → Sprite, hwa_demo_1999-N → AudioClip
バトル開始 ─ DBStageInfo.SetRuntimeMusicData → BMS → MusicData 配列注入
          └ 本編 AudioClip: ホスト曲の music キーでロードされるとき曲フォルダ OGG に差し替え
毎フレーム ─ UnityGameManager.LoopUpdate 離脱 → HitPoints 再試行、進行バー、同期サンプル
```

## ファイル ↔ PC 原本

| TS ファイル | PC 原本 | 役割 |
|---|---|---|
| `bms/parser.ts` | `Bms/BmsParser.cs` + `.Lexer.cs` + `BmsModels.cs` | BMS → ノーツ・BPM・時間。`#BPMxx`/`#BPMxxx` 0-9A-Z エイリアス、08 チャンネルセル幅 2・3 判定 (`bpmCellWidth`)、単一 BPM 時の高速経路 (`constantBpmOf`) |
| `bms/wav.ts` | `Bms/BmsWavParser.cs` | `#WAV` ファイル名 → uid・dt・ノーツ種別・ボス標識 |
| `hwa/manifest.ts` | `Patches/Hwa/HwaManifestLoader.cs` | `info.txt` パーサー（キー包含規則・判定順は同一）+ `android delay` |
| `hwa/library.ts` | `HwaResourceManager(.Bms).cs`, `Core/CustomContentIds.cs` | 曲フォルダ探索、仮想 uid `1999-N`、難易度別譜面読込 |
| `hwa/textDecode.ts` | `Core/TextFileDecoder.cs` | BOM → 厳格 UTF-8 → CP949/Shift-JIS（文字群スコア）→ 損失 UTF-8 判別（純粋ルール） |
| `hwa/textFile.ts` | `Core/TextFileDecoder.cs` | ユーザーテキスト読込: レガシーエンコーディングは Java `Charset` 厳格モード (`x-windows-949`・`windows-31j`) でデコード |
| `hwa/chartFiles.ts` | `Bms/BmsFileNames.cs`, `Bms/BmsHostMaps.cs` | 譜面ファイルとホスト譜面アセットを選ぶ純粋ルール |
| `hwa/difficulty.ts` | `Core/CustomRecordStore.cs` | バトル難易度 (`m_MapDifficulty`) とメニュータブ (`selectedDiffTglIndex`) 読取 |
| `chart/spec.ts` | `DBStageInfoExperimentChart.*.cs`, `BmsNoteMatcher.cs`, `BmsDtTable.cs` | ノーツ仕様・プレハブ・dt・ボス自動差し替え |
| `chart/inject.ts` | `DBStageInfoExperimentChart.cs` + `.Sorting.cs` | `MusicData` 配列生成・同時押し・`showTick` ソート |
| `customChart.ts` | `DBStageInfoPatch.cs` | `SetRuntimeMusicData` フック、delay |
| `tag/` (`index`·`virtual`·`icon`·`sprite`) | `CustomTagRegistry.cs`, `CustomTagPatch.cs` | タグ・仮想アルバム・仮想曲・タイトル・カバー |
| `tag/refreshRules.ts` | `Core/TagRefreshRules.cs` | `RefreshStageDisplayMusics` を止めるか: 1999 は常時、−1 は現在タグが 1999 のときのみ |
| `audio/` (`index`·`clips`·`ogg`) | (PC `9ee7036` 対応) | プレビューストリーミングクリップ・本編事前デコード |
| `battle/` (`boss`·`scene`·`sync`·`accuracy`) | `BossPatch.cs`, `GameMusicScene*Patch.cs`, `SceneFlowPatch.cs`, `NoteAnimationSyncPatch.cs`, `APModPatch.Accuracy.cs`, `OffsetHookPatches` | バトル補助 |
| `ghost.ts` | ゴーストノーツ表示 | Spine タイムラインアルファ |
| `hitpoints.ts` | `ExperimentHitPointInstaller.cs` | シーン切り替え後に消える判定ターゲットリング復旧 |
| `progress.ts` | `ProgressBarPatch.cs`, `HwaSyncManager` | 進行バー = ゲーム時計 / カスタム OGG 長さ、`FixedOffset` から毎フレーム、`StageBattleComponent.End` で 100% |
| `hpText.ts` | `HpMod/ChangeHealthValuePatch.cs`, `HywTextStyler.cs` | カスタム曲体力バー文字 `"made in 화영왕"` |
| `safety.ts` | `Patches/Save/DataManagerSavePatch.cs` (+ Android 専用送信遮断) | サーバー送信遮断、`DataManager.Save` 直前に Achievement・Account 一覧から仮想曲の痕跡を整理 |
| `saveCleanRules.ts` | `Patches/Save/DataManagerSavePatch.cs`, `Core/CustomContentIds.cs` | 整理する一覧名 (`highest`・`fail_count`・`*_pass`・`History` 等) と整理タイミング（純粋ルール） |
| `saveSelection.ts` | `Patches/Save/SaveSelectionGuard.cs` | `DataManager.Save` 突入時に `SelectedAlbumTagIndex`・`SelectedAlbumUid`・`SelectedMusicUidFromInfoList` がカスタムなら最後の公式選択を `Nice.Interface.VariableUtils.SetResult` で書き、onLeave で戻す |
| `saveSelectionRules.ts` | `Core/SaveSelectionRules.cs` | 何がカスタムか、何に差し替えるか（純粋ルール）。デフォルトタグは ALL (1): このビルドで 0 は「お気に入り」 |
| `hiddenGuide.ts` | `Patches/Menu/Stage/HiddenUnlockGuide*.cs` | `PnlStage.RefreshDiffUI` 後に `DBConfigHideMusic` 表でタブ行（`m_BtnOwn` の親）の下へ案内 1 行。新 GameObject は UI レイヤーへ (`Camera_2D` cullingMask = UI) |
| `hiddenUnlockText.ts` | `Core/HiddenUnlockText.cs` | `invokeType`・`diffIndex` → 案内文言（純粋ルール） |
| `spine/` (`index`·`build`·`files`·`actions`) | `Spine/CustomSkinInjector.cs`, `NoteSkinInjector.cs`, `NoteSkinRules.cs` | カスタム Spine スキン |
| `records.ts` | `CustomRecordStore.cs`, `PlayRecordMerge.cs`, `CustomRecordUiPatchHelper.cs` | カスタム曲ベスト記録 (`files/record/<曲フォルダ>_<難易度>.json`) と準備・勝利画面表示 |
| `recordArchive.ts` | `Core/RecordArchive.cs` | 譜面指紋が変わったら旧記録を `record/archive/<スロット>.<指紋>.json` に保管（純粋ルール） |
| `autoplay.ts` | `AutoPlayPatch.cs` | `info.txt`・`config` のオートプレイ |
| `allPerfect.ts` | `APModPatch.cs`, `ForcePerfectPatch.cs` | 強制パーフェクト、勝利画面 `"ALL PERFECT !"` バナー |
| `battle/apRule.ts` | `Core/AccuracyMath.cs` (`IsAllPerfect`) | AP = フルコンボ + Great・Miss・Cool 0 + 精度 100%（純粋ルール） |
| `fever.ts` | `ChangeFeverValuePatch.cs` | フィーバーチャージ停止 |
| `christmas.ts` | `Patches/Scene/ChristmasFestivalPatch.cs` | クリスマス背景・ボス（曲 `info.txt` または `config`） |
| `videoBga.ts` | `HwaBattleMediaController.Video.cs`, `HwaSyncManager` | エンジン差し替え APK のみ: エンジン関数 (`FindTypeByName`・`AddComponentUnchecked`) でネイティブ `VideoPlayer` を作り偽ラッパーで icall 呼出、`RenderTexture` を `Camera_2D` キャンバス (`sortingOrder −100`) に表示、`bgm.time` 同期、フィーバー背景 (`FeverEffectManager.m_Background`) オフ |
| `engineSwap.ts` | (Android 専用) | 未ストリッピング `libunity.so` 時に `scripting_method_invoke` へ CModule NULL メソッドガード（不在 C# コールバックをスキップ） |
| `config.ts` | `InputOverlay.Config.cs` | `config.txt` グローバル設定、1 秒ごとに再読込 |
| `cacheRestore.ts` | (Android 専用) | アーカイブの patch OBB (tar) を `files/` へ展開し DLC アセットキャッシュ復元 |
| `index.ts` | — | エントリポイント: キャッシュ復元・曲取り込み（Unity 前）→ `libil2cpp.so` ポーリング → `Il2Cpp.perform(..., "free")` でモジュール設置 |
| `frame.ts` | — | 毎フレームコールバック (`UnityGameManager.LoopUpdate` `0x1E62D24`) |
| `perf.ts` | (PC `9ee7036` 計測対応) | `frame-hitch`・`audio-update` ラグログ、モジュールが残す `perfMark` |
| `watchdog.ts` | (Android 専用) | フレームが長時間止まれば全スレッド位置を `mod.log` に出力 |
| `log.ts` | — | `files/mod.log` 1 行 JSON ログ（script モードは logcat に出ない） |
| `native.ts` | — | Decimal 読み書き、libc ディレクトリ・ファイル検査、固定 Il2Cpp 文字列、µs 時計 `nowUs` |
| `il2cpp.ts` | — | クラス・イメージ検索キャッシュ、バイト配列、Color/Vector2/Vector3・enum・GameObject 生成、Unity Object 生存確認・破棄の共用ヘルパー |

## 主なフック

| 対象 | RVA | 処理内容 |
|---|---|---|
| `MusicTagManager::InitAlbumTagInfo` | `0x1DE4E34` | 離脱後にカスタムタグ登録 |
| `MusicTagManager::RefreshStageDisplayMusics` | `0x1DE38C0` | タグ 1999 はスキップ（元は NRE）、−1 は現在タグが 1999 のときだけスキップし `false` 返却 |
| `MusicInfo::GetLocal` | `0x1CAC538` | 仮想曲タイトル・アーティスト (replace) |
| `DBConfigLocalALBUM::GetLocalAlbumInfoByIndex` | `0x20C2600` | `listIndex ≥ 100000` → 仮想曲情報 (replace) |
| `DBConfigAlbums::GetAlbumInfoByMusicInfo` | `0x1D36274` | 仮想曲 → 仮想アルバム |
| `ResourcesManager::LoadFromName<T>` | `0x1FDA3D4` | カバー Sprite、プレビュー・本編 AudioClip 差し替え（すべての参照型 T がこの本体を共有、`x2` = `MethodInfo`） |
| `DBStageInfo::SetRuntimeMusicData` | `0x20D29D4` | 離脱後に譜面注入 |
| `DBStageInfo::get_delay` | `0x20D2860` | 戻り値 Decimal を `android delay` に |
| `Boss::InitBossObject` / `Boss::Play` | — (名前) | 開始ボス差し替え、`swap:<ボス>:<シーン>` |
| `GameMusicScene::LoadScene` | — (名前) | `info.txt` シーンへ |
| `StageBattleComponent::IsIgnoreCurrentNoteChecking`, `GameMusicScene::IsIgnoreCurrentNoteChecking` | `0x1D65334` / `0x1D521A0` | カスタム曲なら `true` |
| `GameMusicScene::InitTimer(Decimal)` | — (名前) | 曲長 + 30 秒 |
| `StageBattleComponent::FixedOffset` / `FixedMusicOffset` | — / `0x1D60668` | 離脱後に `<offset>k__BackingField` (`+0xA8`) = `info.txt` offset |
| `TaskStageTarget::GetTrueAccuracy(New)` | `0x205BBC4` / `0x205B79C` | カスタム曲精度計算式 (replace) |
| `StageBattleComponent::GetTimeProgress`, `PnlBattle::<MusicProgressInit>b__48_1` | `0x1D5F4A8` / — | 進行率 (replace) |
| `UnityGameManager::LoopUpdate` | `0x1E62D24` | フレームコールバック |
| `ChangeHealthValue::OnGameStart` / `OnHpRateChange` | `0x1BA4B74` / `0x1BA4EC0` | 離脱後に体力バー `text` (`+0x18`) を `"made in 화영왕"` に。体力文字を書くのは `OnHpRateChange` だけで、バトルごとに 2 つ（1 つは `text` が null）あるため 2 回ずつ呼ばれる |
| `StatisticsManager::UploadScore` / `GameAccountSystem::Synchronize` | `0x1ED32E8` / `0x22F5D78` | 空関数化 (replace) |

## データレイアウト（このビルド）

- `MusicData`, `NoteConfigData`, `MusicConfigData`, `MusicExInfo` は **struct** です（PC 6.7.0 のボックス化罠なし）。`List<MusicData>._items` は `0x160` バイト要素の配列なので、新配列を作って `_items` (`0x10`) / `_size` (`0x18`) / `_version` (`0x1C`) を差し替えます。配列データは `+0x20` から。
- `MusicData`: `objId` 0, `tick` 4, `configData` `0x18`, `noteData` `0x50`, `isLongPressing` `0x110`, `doubleIdx` `0x114`, `isDouble` `0x120`, `isLongPressEnd` `0x121`, `longPressPTick` `0x124`, `endIndex` `0x134`, `dt` `0x138`, `longPressNum` `0x148`, `showTick` `0x14C`.
- `System.Decimal` = `{flags(scale<<16, 符号 bit31), hi, lo, mid}`。戻り値は `x0:x1`、値引数は GPR 2 つ。
- `MusicInfo`: `uid` `0x20`, `name` `0x28`, `author` `0x30`, `music` `0x40`, `demo` `0x48`, `cover` `0x50`, `noteJson` `0x60`, `unlockLevel` `0xDC`, `m_AlbumIndex` `0xE8`, `m_AlbumUidIndex` `0xEC`, `m_AlbumUidName` `0xF8`, `listIndex` `0x10`.

## 仮想曲の作り方

- ホスト曲（`info.txt` の uid）の `MusicInfo` を `MemberwiseClone` したあと、`uid` (`1999-N`)・曲名・作曲者・レベルデザイナー・難易度を変えます。
- **アルバム json 番号 (`m_AlbumIndex`) はホストのものをそのまま残します。** PC のように 2000 を入れると `ALBUM2000` ロード例外でプロセスが落ちます。
- **音楽キー (`music`) もホストのものを残します。** 仮想キーを入れるとゲームがバンドルダウンロードを試みて「データダウンロードに失敗しました」が出ます。バトルでホストキーによりロードされるとき、現在の曲がカスタムなら曲フォルダ OGG に差し替えます。
- カバー・プレビューキーだけを `hwa_cover_1999-N` / `hwa_demo_1999-N` に変えて `LoadFromName` で生成します。タイトルは `listIndex` に `100000+N` を与えて `GetLocalAlbumInfoByIndex` を差し替えて解決しました。
- タグアイコンは `file://` パスである必要があります（先頭に付けないと http URL として読まれる）。

## BGM 同期

ゲーム計算式: 音楽開始 = GameStart 後 `(−delay + offset)` 秒、音楽位置 = `経過 + delay − offset` (`get_getMusicOffset`)。

PC 版 MOD `info.txt` の `delay`（例 `−0.575`）は PC ストリーミング BGM 経路に合わせた値なので、Android でそのまま使うと音楽が 0.57 秒遅れます（実測）。そのため Android は `delay` を読まず既定 0 とし、必要なら `android delay` だけで調整します。`offset` は PC と同じ順（`FixedOffset`・`FixedMusicOffset` **離脱後**）に書き込みます。実測 `音楽 − ゲーム時計`: **+0.008 秒**。

## フックを掛ける際に守った原則

- オリジナルがマネージド例外を投げ得るなら `Interceptor.attach` ではなくオリジナルを呼ばない `Interceptor.replace` を使います。マネージド例外が Frida attach フレームを通過すると `Il2CppExceptionWrapper` で abort します。
- マネージドコード呼出は bridge `invoke` で行います（例外を JS エラーに変換）。各機能は `guard()` で囲み、1 つが失敗しても残りは動くようにします。フレームコールバックも失敗したらその機能だけ止めます。
- モジュールロード監視は `attachModuleObserver` の代わりに bridge の `Il2Cpp.perform` 待機を使います（オブザーバーはリンカー SIGABRT）。
- `script` モードでは console 出力が logcat に出ないため `files/mod.log` に JSON 1 行ずつ書きます。

## 試してダメだったこと

| 試み | 結果 → 代わりにやったこと |
|---|---|
| MelonLoader/LemonLoader 移植 | このビルドで起動しない → Frida Gadget |
| Gadget listen モード + PC セッション | セッションが切れるとフック消滅 → script モード |
| 仮想アルバム json 番号 2000 | `ALBUM2000` 例外で abort → ホスト番号維持 + `GetLocal` 差し替え |
| 仮想 `music` キー | バンドルダウンロード失敗ポップアップ → ホストキー維持、バトル時差し替え |
| `GameMusicScene.Run` をフレームフックに | GameStart で 1 回しか呼ばれない → `UnityGameManager.LoopUpdate` |
| `offset` を seek 前に書く | オリジナルに上書きされる → PC と同じく離脱後 |
| PC `delay` をそのまま使用 | 音楽 0.57 秒遅延 → `android delay`（既定 0） |
| `AudioSettings.get_outputSampleRate` | ストリッピングされて存在せず → 48 kHz 仮定（ログ用） |
| スキンアセットを作ったまま次戦でも再利用 | メニューを経由すると元マテリアルのシェーダー（バトルアセットバンドル）がアンロードされ、スキンマテリアルが `Hidden/InternalErrorShader` になる → キャラが見えない。再利用時に今戦の元マテリアルのシェーダー・キーワード・`renderQueue` に合わせる (`spine/build.ts` `syncShader`) |
| BGA を MediaPlayer + `TextureView` で | Unity ウィンドウのハードウェアアクセラレーションがオフでサーフェスが生成されず、一度も再生されず → `SurfaceView` |
| `SurfaceView` オーバーレイ + `setAlpha` | アルファが効かず映像が画面を覆う（レイヤーアルファで直してもノーツ上を覆う）、ゲームスレッド binder 呼出平均 2.6 ms → 無効化して VideoPlayer 移植 |
| 未ストリッピングエンジンをそのまま実行 | 毎フレーム NavMesh C# コールバック（不在メソッド）呼出で SIGSEGV → `scripting_method_invoke` NULL ガード |
| `CModule` (TinyCC) グローバル変数への書込 | 読み取り専用ページで SIGSEGV → JS `Memory.alloc` + `extern` |
| VideoPlayer `CameraFarPlane` + `Camera_2D` | スプライトが深度を書かないため映像がノーツ・UI を覆う → `RenderTexture` + キャンバス (`sortingOrder −100`) |
| 映像専用カメラ (`depth −2`) に遠/近平面 | 映像フレームは回るが画面に描かれず → `RenderTexture` + キャンバス |
