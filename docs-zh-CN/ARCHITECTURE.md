[한국어](../docs/ARCHITECTURE.md) · [English](../docs-en/ARCHITECTURE.md) · [日本語](../docs-ja/ARCHITECTURE.md) · [简体中文](ARCHITECTURE.md)

> 本文档为韩语原版的翻译。

# 结构说明 (Muse Dash Android 6.8.0, arm64-v8a)

将 PC 模组 [muse-dash-test](https://github.com/magjangin/muse-dash-test)（MelonLoader + Harmony, C#）的自制谱面管线移植到了 **Frida Gadget + [frida-il2cpp-bridge](https://github.com/vfsfitvnm/frida-il2cpp-bridge) (TypeScript)**。由于 MelonLoader/LemonLoader 在该构建上无法启动，因此未采用。

## 游戏信息

- Unity 2019.4.41f1、**IL2CPP**、metadata v24.4。Java 侧只有标准的 `UnityPlayerActivity`，因此所有 Hook 均挂载在 `libil2cpp.so` 上。
- 以下 RVA 仅限 6.8.0 (`versionCode 632`) arm64 使用。应用更新后必须全部重新查找。绝大多数模块通过 bridge **按名称**查找（`probe.ts` 会核对名称 ↔ RVA 并写入日志），仅少数模块直接使用数字 RVA。
- 游戏侧热更新只更新资源（曲包），不修改代码。

## 流程

```
应用启动 ─ Gadget (script 模式) → files/mod.js
  └ Il2Cpp.perform
      ├ safety      拦截成绩上传与云存档
      ├ customChart 扫描 files/hwa/<曲目>/ → BMS 解析 → 虚拟曲目 1999-N
      ├ tag/        MusicTagManager.InitAlbumTagInfo 之后注册“实验模式”标签·专辑·曲目
      ├ battle/     Boss·场景·计时器·准度·offset
      ├ ghost / hitpoints / progress
选曲     ─ LoadFromName Hook: hwa_cover_1999-N → Sprite, hwa_demo_1999-N → AudioClip
战斗开始 ─ DBStageInfo.SetRuntimeMusicData → BMS → 注入 MusicData 数组
          └ 正曲 AudioClip: 按宿主曲目 music 键加载时替换为曲目文件夹 OGG
每帧     ─ 离开 UnityGameManager.LoopUpdate → HitPoints 重试、进度条、同步采样
```

## 文件 ↔ PC 原版

| TS 文件 | PC 原版 | 作用 |
|---|---|---|
| `bms/parser.ts` | `Bms/BmsParser.cs` + `.Lexer.cs` + `BmsModels.cs` | BMS → 音符·BPM·时间。`#BPMxx`/`#BPMxxx` 0-9A-Z 别名、08 通道格宽 2/3 判断 (`bpmCellWidth`)、单 BPM 快速路径 (`constantBpmOf`) |
| `bms/wav.ts` | `Bms/BmsWavParser.cs` | `#WAV` 文件名 → uid·dt·音符种类·Boss 标记 |
| `hwa/manifest.ts` | `Patches/Hwa/HwaManifestLoader.cs` | `info.txt` 解析器（键包含规则与判定顺序相同）+ `android delay` |
| `hwa/library.ts` | `HwaResourceManager(.Bms).cs`, `Core/CustomContentIds.cs` | 曲目文件夹扫描、虚拟 uid `1999-N`、按难度读取谱面 |
| `hwa/textDecode.ts` | `Core/TextFileDecoder.cs` | BOM → 严格 UTF-8 → CP949/Shift-JIS（字符集打分）→ 有损 UTF-8 判定（纯规则） |
| `hwa/textFile.ts` | `Core/TextFileDecoder.cs` | 读取用户文本：旧编码用 Java `Charset` 严格模式 (`x-windows-949`·`windows-31j`) 解码 |
| `hwa/chartFiles.ts` | `Bms/BmsFileNames.cs`, `Bms/BmsHostMaps.cs` | 选择谱面文件与宿主谱面资源的纯规则 |
| `hwa/difficulty.ts` | `Core/CustomRecordStore.cs` | 读取战斗难度 (`m_MapDifficulty`) 与菜单标签 (`selectedDiffTglIndex`) |
| `chart/spec.ts` | `DBStageInfoExperimentChart.*.cs`, `BmsNoteMatcher.cs`, `BmsDtTable.cs` | 音符规格·预制体·dt·Boss 自动替换 |
| `chart/inject.ts` | `DBStageInfoExperimentChart.cs` + `.Sorting.cs` | 构建 `MusicData` 数组·双押·`showTick` 排序 |
| `customChart.ts` | `DBStageInfoPatch.cs` | `SetRuntimeMusicData` Hook、delay |
| `tag/` (`index`·`virtual`·`icon`·`sprite`) | `CustomTagRegistry.cs`, `CustomTagPatch.cs` | 标签·虚拟专辑·虚拟曲目·标题·封面 |
| `tag/refreshRules.ts` | `Core/TagRefreshRules.cs` | 是否阻止 `RefreshStageDisplayMusics`：1999 始终阻止，−1 仅当当前标签为 1999 时阻止 |
| `audio/` (`index`·`clips`·`ogg`) | (对应 PC `9ee7036`) | 试听流式片段·正曲提前解码 |
| `battle/` (`boss`·`scene`·`sync`·`accuracy`) | `BossPatch.cs`, `GameMusicScene*Patch.cs`, `SceneFlowPatch.cs`, `NoteAnimationSyncPatch.cs`, `APModPatch.Accuracy.cs`, `OffsetHookPatches` | 战斗辅助 |
| `ghost.ts` | 显示幽灵音符 | Spine 时间轴透明度 |
| `hitpoints.ts` | `ExperimentHitPointInstaller.cs` | 恢复切换场景后丢失的判定靶环 |
| `progress.ts` | `ProgressBarPatch.cs`, `HwaSyncManager` | 进度条 = 游戏时钟 / 自制 OGG 时长，从 `FixedOffset` 起每帧更新，`StageBattleComponent.End` 时 100% |
| `hpText.ts` | `HpMod/ChangeHealthValuePatch.cs`, `HywTextStyler.cs` | 自制曲血条文字 `"made in 화영왕"` |
| `safety.ts` | `Patches/Save/DataManagerSavePatch.cs` (+ 安卓专用上传拦截) | 拦截服务器上报、在 `DataManager.Save` 前清理 Achievement·Account 列表中的虚拟曲痕迹 |
| `saveCleanRules.ts` | `Patches/Save/DataManagerSavePatch.cs`, `Core/CustomContentIds.cs` | 要清理的列表名 (`highest`·`fail_count`·`*_pass`·`History` 等) 与清理时机（纯规则） |
| `saveSelection.ts` | `Patches/Save/SaveSelectionGuard.cs` | 进入 `DataManager.Save` 时若 `SelectedAlbumTagIndex`·`SelectedAlbumUid`·`SelectedMusicUidFromInfoList` 为自制项，则用 `Nice.Interface.VariableUtils.SetResult` 写入最后官方选择并在 `onLeave` 恢复 |
| `saveSelectionRules.ts` | `Core/SaveSelectionRules.cs` | 何为自制项、替换成什么（纯规则）。默认标签为 ALL (1)：本构建中 0 为“收藏” |
| `hiddenGuide.ts` | `Patches/Menu/Stage/HiddenUnlockGuide*.cs` | 在 `PnlStage.RefreshDiffUI` 后查 `DBConfigHideMusic` 表于标签栏（`m_BtnOwn` 的父节点）下方显示一行提示。新建 GameObject 置于 UI 层 (`Camera_2D` cullingMask = UI) |
| `hiddenUnlockText.ts` | `Core/HiddenUnlockText.cs` | `invokeType`·`diffIndex` → 提示文本（纯规则） |
| `spine/` (`index`·`build`·`files`·`actions`) | `Spine/CustomSkinInjector.cs`, `NoteSkinInjector.cs`, `NoteSkinRules.cs` | 自定义 Spine 皮肤 |
| `records.ts` | `CustomRecordStore.cs`, `PlayRecordMerge.cs`, `CustomRecordUiPatchHelper.cs` | 自制曲最佳记录 (`files/record/<曲目文件夹>_<难度>.json`) 与准备·胜利界面显示 |
| `recordArchive.ts` | `Core/RecordArchive.cs` | 谱面指纹变化时将旧记录归档至 `record/archive/<槽位>.<指纹>.json`（纯规则） |
| `autoplay.ts` | `AutoPlayPatch.cs` | `info.txt`·`config` 的自动演奏 |
| `allPerfect.ts` | `APModPatch.cs`, `ForcePerfectPatch.cs` | 强制 Perfect、胜利界面 `"ALL PERFECT !"` 横幅 |
| `battle/apRule.ts` | `Core/AccuracyMath.cs` (`IsAllPerfect`) | AP = 全连 + Great·Miss·Cool 0 + 准度 100%（纯规则） |
| `fever.ts` | `ChangeFeverValuePatch.cs` | 阻止 Fever 充能 |
| `christmas.ts` | `Patches/Scene/ChristmasFestivalPatch.cs` | 圣诞背景与 Boss（曲目 `info.txt` 或 `config`） |
| `videoBga.ts` | `HwaBattleMediaController.Video.cs`, `HwaSyncManager` | 仅限替换引擎 APK：用引擎函数 (`FindTypeByName`·`AddComponentUnchecked`) 创建原生 `VideoPlayer` 并用假包装器调 icall，将 `RenderTexture` 放到 `Camera_2D` 画布 (`sortingOrder −100`)，与 `bgm.time` 同步，关闭 Fever 背景 (`FeverEffectManager.m_Background`) |
| `engineSwap.ts` | (仅安卓) | 使用未裁剪 `libunity.so` 时在 `scripting_method_invoke` 挂 CModule NULL 方法防护（跳过缺失的 C# 回调） |
| `config.ts` | `InputOverlay.Config.cs` | `config.txt` 全局设置，每 1 秒重读一次 |
| `cacheRestore.ts` | (仅安卓) | 将归档的 patch OBB (tar) 解压到 `files/` 恢复 DLC 资源缓存 |
| `index.ts` | — | 入口：恢复缓存与导入曲目（Unity 之前）→ 轮询 `libil2cpp.so` → 在 `Il2Cpp.perform(..., "free")` 中安装模块 |
| `frame.ts` | — | 每帧回调 (`UnityGameManager.LoopUpdate` `0x1E62D24`) |
| `perf.ts` | (对应 PC `9ee7036` 埋点) | `frame-hitch`·`audio-update` 卡顿日志、模块记录的 `perfMark` |
| `watchdog.ts` | (仅安卓) | 帧卡死过久时将所有线程位置写入 `mod.log` |
| `log.ts` | — | `files/mod.log` 单行 JSON 日志（script 模式不会输出到 logcat） |
| `native.ts` | — | Decimal 读写、libc 目录与文件检查、固定 Il2Cpp 字符串、微秒时钟 `nowUs` |
| `il2cpp.ts` | — | 类与镜像查找缓存、字节数组、Color/Vector2/Vector3·enum·GameObject 创建、Unity Object 存活检查与销毁公用辅助 |

## 主要 Hook

| 目标 | RVA | 作用 |
|---|---|---|
| `MusicTagManager::InitAlbumTagInfo` | `0x1DE4E34` | 返回后注册自定义标签 |
| `MusicTagManager::RefreshStageDisplayMusics` | `0x1DE38C0` | 标签 1999 跳过（原函数会 NRE），−1 仅在当前标签为 1999 时跳过并返回 `false` |
| `MusicInfo::GetLocal` | `0x1CAC538` | 虚拟曲目标题与艺术家 (replace) |
| `DBConfigLocalALBUM::GetLocalAlbumInfoByIndex` | `0x20C2600` | `listIndex ≥ 100000` → 虚拟曲目信息 (replace) |
| `DBConfigAlbums::GetAlbumInfoByMusicInfo` | `0x1D36274` | 虚拟曲目 → 虚拟专辑 |
| `ResourcesManager::LoadFromName<T>` | `0x1FDA3D4` | 替换封面 Sprite、试听与正曲 AudioClip（所有引用型 T 共用此函数体，`x2` = `MethodInfo`） |
| `DBStageInfo::SetRuntimeMusicData` | `0x20D29D4` | 返回后注入谱面 |
| `DBStageInfo::get_delay` | `0x20D2860` | 将返回的 Decimal 设为 `android delay` |
| `Boss::InitBossObject` / `Boss::Play` | — (按名称) | 替换开场 Boss，`swap:<Boss>:<场景>` |
| `GameMusicScene::LoadScene` | — (按名称) | 切换至 `info.txt` 场景 |
| `StageBattleComponent::IsIgnoreCurrentNoteChecking`, `GameMusicScene::IsIgnoreCurrentNoteChecking` | `0x1D65334` / `0x1D521A0` | 自制曲时返回 `true` |
| `GameMusicScene::InitTimer(Decimal)` | — (按名称) | 曲长 + 30 秒 |
| `StageBattleComponent::FixedOffset` / `FixedMusicOffset` | — / `0x1D60668` | 返回后设 `<offset>k__BackingField` (`+0xA8`) = `info.txt` offset |
| `TaskStageTarget::GetTrueAccuracy(New)` | `0x205BBC4` / `0x205B79C` | 自制曲准度公式 (replace) |
| `StageBattleComponent::GetTimeProgress`, `PnlBattle::<MusicProgressInit>b__48_1` | `0x1D5F4A8` / — | 进度比例 (replace) |
| `UnityGameManager::LoopUpdate` | `0x1E62D24` | 帧回调 |
| `ChangeHealthValue::OnGameStart` / `OnHpRateChange` | `0x1BA4B74` / `0x1BA4EC0` | 返回后将血条 `text` (`+0x18`) 改为 `"made in 화영왕"`。写血量文字的只有 `OnHpRateChange`，每局有 2 个实例（其中一个 `text` 为 null）故各调用两次 |
| `StatisticsManager::UploadScore` / `GameAccountSystem::Synchronize` | `0x1ED32E8` / `0x22F5D78` | 置为空函数 (replace) |

## 数据布局（本构建）

- `MusicData`、`NoteConfigData`、`MusicConfigData`、`MusicExInfo` 均为 **struct**（没有 PC 6.7.0 的装箱陷阱）。`List<MusicData>._items` 是 `0x160` 字节元素的数组，因此需创建新数组并替换 `_items` (`0x10`) / `_size` (`0x18`) / `_version` (`0x1C`)。数组数据从 `+0x20` 开始。
- `MusicData`：`objId` 0, `tick` 4, `configData` `0x18`, `noteData` `0x50`, `isLongPressing` `0x110`, `doubleIdx` `0x114`, `isDouble` `0x120`, `isLongPressEnd` `0x121`, `longPressPTick` `0x124`, `endIndex` `0x134`, `dt` `0x138`, `longPressNum` `0x148`, `showTick` `0x14C`。
- `System.Decimal` = `{flags(scale<<16, 符号 bit31), hi, lo, mid}`。返回值在 `x0:x1`，值参数占两个通用寄存器。
- `MusicInfo`：`uid` `0x20`, `name` `0x28`, `author` `0x30`, `music` `0x40`, `demo` `0x48`, `cover` `0x50`, `noteJson` `0x60`, `unlockLevel` `0xDC`, `m_AlbumIndex` `0xE8`, `m_AlbumUidIndex` `0xEC`, `m_AlbumUidName` `0xF8`, `listIndex` `0x10`。

## 构造虚拟曲目的方式

- 将宿主曲目（`info.txt` 中的 uid）`MusicInfo` 执行 `MemberwiseClone` 后修改 `uid` (`1999-N`)、曲名、作曲者、谱师与难度。
- **专辑 json 编号 (`m_AlbumIndex`) 保留宿主值。** 像 PC 那样填 2000 会因 `ALBUM2000` 加载异常导致进程崩溃。
- **音乐键 (`music`) 也保留宿主值。** 填虚拟键会让游戏尝试下载资源包并弹出“数据下载失败”。战斗中按宿主键加载时若当前曲为自制曲，则替换为曲目文件夹 OGG。
- 只把封面·试听键改为 `hwa_cover_1999-N` / `hwa_demo_1999-N` 并在 `LoadFromName` 中生成提供。标题通过把 `listIndex` 设为 `100000+N` 并替换 `GetLocalAlbumInfoByIndex` 解决。
- 标签图标必须使用 `file://` 路径（不加前缀会被当作 http URL 读取）。

## BGM 同步

游戏公式：音乐开始 = `GameStart` 后 `(−delay + offset)` 秒，音乐位置 = `已过时间 + delay − offset` (`get_getMusicOffset`)。

PC 模组 `info.txt` 中的 `delay`（如 `−0.575`）是针对 PC 流式 BGM 路径校准的值，在安卓原样使用会让音乐慢 0.57 秒（实测）。因此安卓不读取 `delay` 而默认 0，仅在需要时用 `android delay` 调整。`offset` 按与 PC 相同顺序（`FixedOffset`·`FixedMusicOffset` **返回后**）写入。实测 `音乐 − 游戏时钟`：**+0.008 秒**。

## 挂 Hook 时遵循的原则

- 如果原函数可能抛出托管异常，不用 `Interceptor.attach`，而用不调用原函数的 `Interceptor.replace`。托管异常一旦穿过 Frida `attach` 栈帧就会以 `Il2CppExceptionWrapper` abort。
- 调用托管代码统一走 bridge `invoke`（会将异常转为 JS 错误）。每个功能用 `guard()` 包裹，单个失败不影响其余运行。帧回调失败时也只关闭该功能。
- 监听模块加载使用 bridge 的 `Il2Cpp.perform` 等待而不用 `attachModuleObserver`（观察器会触发链接器 SIGABRT）。
- `script` 模式下 console 输出不会进 logcat，因此逐行写入 `files/mod.log` JSON。

## 试过但行不通的方法

| 尝试 | 结果 → 替代方案 |
|---|---|
| 移植 MelonLoader/LemonLoader | 在该构建下起不来 → Frida Gadget |
| Gadget listen 模式 + PC 会话 | 会话断开 Hook 即失效 → script 模式 |
| 虚拟专辑 json 编号 2000 | `ALBUM2000` 异常 abort → 保留宿主编号 + 替换 `GetLocal` |
| 虚拟 `music` 键 | 资源包下载失败弹窗 → 保留宿主键，战斗时替换 |
| 用 `GameMusicScene.Run` 作帧 Hook | 只在 GameStart 调用一次 → `UnityGameManager.LoopUpdate` |
| 在 seek 前写 `offset` | 被原函数覆盖 → 同 PC 在返回后写入 |
| 原样沿用 PC `delay` | 音乐慢 0.57 秒 → `android delay`（默认 0） |
| `AudioSettings.get_outputSampleRate` | 被裁剪不存在 → 假定 48 kHz（仅日志用） |
| 下一局直接复用创建好的皮肤资源 | 经过菜单时原材质的着色器（战斗 AssetBundle）被卸载，皮肤材质变成 `Hidden/InternalErrorShader` → 角色不可见。复用时同步本局原材质的着色器·关键字·`renderQueue` (`spine/build.ts` `syncShader`) |
| 用 MediaPlayer + `TextureView` 做 BGA | Unity 窗口未开启硬件加速导致无法创建表面，一次都没播放过 → `SurfaceView` |
| `SurfaceView` 叠加层 + `setAlpha` | alpha 不生效导致视频挡住屏幕（即使用图层 alpha 修复也挡在音符上方），游戏线程 binder 调用平均 2.6 ms → 关闭并移植 VideoPlayer |
| 原样运行未裁剪引擎 | 每帧调用 NavMesh C# 回调（不存在的方法）触发 SIGSEGV → `scripting_method_invoke` NULL 防护 |
| 写 `CModule` (TinyCC) 全局变量 | 位于只读页引发 SIGSEGV → JS `Memory.alloc` + `extern` |
| VideoPlayer `CameraFarPlane` + `Camera_2D` | 精灵不写深度导致视频挡住音符和 UI → `RenderTexture` + 画布 (`sortingOrder −100`) |
| 视频专用摄像机 (`depth −2`) 远/近平面 | 视频帧在走但屏幕不绘制 → `RenderTexture` + 画布 |
