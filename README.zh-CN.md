[한국어](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

> 本文是韩文 README 的翻译。

# muse-dash-phone 🎵📱

**这是一个在安卓版 Muse Dash（喵斯快跑）中游玩自制 BMS 谱面的模组。**
它将 PC 模组 [muse-dash-test](https://github.com/magjangin/muse-dash-test)（MelonLoader）的自制谱面流程和便捷功能**无需 Root** 移植到了安卓。实现方式为 Frida Gadget + TypeScript（[frida-il2cpp-bridge](https://github.com/vfsfitvnm/frida-il2cpp-bridge)）。

> 本仓库**不包含任何**游戏文件（APK、OBB、`libil2cpp.so`、转储、反编译代码）。请从安装在自己设备上的正版游戏中自行提取。

---

## ✨ 支持的功能

以下功能均已在真机（Galaxy S21，Android 15）上直接验证。

- **“实验模式”（`실험 모드`）自定义标签** — 选曲界面的标签列表中会出现一个带专属图标的新标签，其下的**“实验专辑”（`실험 앨범`）**中会显示自制曲目。
- **虚拟曲目 `1999-N` 系统** — 一个曲目文件夹即一首曲目。标题、作曲者、关卡设计者、难度、**封面**、**试听**均可完整显示。
- **BMS → 音符注入** — 与 PC 模组的 BMS 解析器和 WAV 规则完全兼容。完整支持普通音符、长条（长按）、连打、同时击打、幽灵音符、爱心、音符道具和 dt（提前显示时间）。
- **自动演奏（AutoPlay）** — 配合 梦游少女 凛 的演出，全程完美自动演奏。
- **强制 Perfect 与全 Perfect 演出（All-Perfect）** — 将所有击打判定提升为 PERFECT，并在通关胜利界面显示“ALL PERFECT !”金色横幅。只有在全连击且 Great、Miss、Cool 均为 0、准确率为 100% 时才认定为 AP（一个音符都没打的局不算 AP）。
- **BGA 背景视频播放（需要替换引擎的 APK）** — 游戏构建中裁掉了 Unity 视频模块；在将 `libunity.so` 替换为同版本（2019.4.41f1）未裁剪 Unity 运行时的 APK 中恢复该模块，并将曲目文件夹中的 `.mp4` 铺在音符后方作为背景（与 PC 外观相同，Fever 期间保持显示，与 BGM 平均相差 8~9 ms）。仅靠本仓库的安装脚本和发布版 mod.js 不会替换引擎，因此 BGA 处于关闭状态。原理：[docs/paper_video_module_transplant.zh-CN.md](docs/paper_video_module_transplant.zh-CN.md)。
- **Fever 充能控制（Fever）** — 可通过 `피버충전금지`（禁止 Fever 充能）选项阻止 Fever 触发。
- **正曲 BGM 与高精度同步** — 播放曲目文件夹中的 `music.ogg`。实测音乐 − 游戏时钟的同步误差为 **+0.008 秒**。
- **Boss 替换与场景切换** — 自动选择 BMS 中的第一个 Boss 并支持中途替换 Boss（`swap:<Boss>:<场景>`），并自动恢复场景切换时丢失的**判定靶环（HitPoints）**。
- **准确率与进度条同步** — 按自制曲目的实际音符数计算准确率，每帧按游戏时钟 ÷ 曲目长度绘制进度条，曲目结束时填满。
- **自制曲目最佳记录** — 将每首曲目、每个难度的最高分、评级、连击、准确率和通关次数单独保存在 `files/record/` 中，并在准备界面和胜利界面显示（不改动游戏存档，自动演奏不记录）。更换谱面后，旧谱面的记录会保存在 `files/record/archive/` 中，切换回该谱面时记录会继续沿用。
- **文本编码自动识别** — `hwa info.txt`、BMS、`config.txt` 除了 UTF-8（含 BOM）和 UTF-16 外，用记事本“ANSI”（CP949）或日本 BMS（Shift-JIS）保存的文件也能读取。
- **BMS BPM 别名支持 3 位和 36 进制** — 不仅读取 `#BPM01` 这样的 2 位 16 进制别名，也读取 `#BPMA1`、`#BPM001`（0-9、A-Z）别名，并根据定义判断 08 通道的单元宽度（2 位或 3 位）。0 及以下的值、未定义的键和小节长度（02）通道会在日志中记录为警告。
- **隐藏谱面解锁提示** — 在选曲界面选中带有隐藏谱面的官方曲目时，会在顶部标签栏正下方用一行显示解锁条件，例如 `히든 해금: Master 버튼 여러 번 연타`（“隐藏解锁：连续多次点击 Master 按钮”）（自制曲目除外，设置项 `히든해금표시`）。
- **圣诞背景与 Boss** — 在曲目的 `hwa info.txt` 中写入 `크리스마스 배경 = 활성화` 后，无论日期如何，5 号场景都会变为圣诞版（`scene_05_christmas`）和圣诞 Boss。如需让官方曲目也改变，请使用设置项 `강제크리스마스`。
- **血条文字** — 在自制曲目的战斗中，血条上 `250/250` 的位置会显示 `made in 화영왕`（官方曲目保持不变）。
- **自定义 Spine 皮肤** — 在 `files/skin test/character/`（角色和幽灵，适用于所有曲目）和 `files/skin test/note/`（音符，仅限圣诞曲目）中放入 Spine 3.8 JSON 套件（`name.json`、`.atlas`、`.png`），即可在战斗中套用。请参阅下文“添加自定义皮肤”。
- **全局设置系统（`save custom key/config.txt`）** — 无需关闭游戏，只需编辑文本文件即可实时开关自动演奏、全 Perfect、Fever 等功能（热重载）。
- **安全措施** — 完全拦截分数上传和云存档请求，以避免封号风险。在写入游戏存档前清除虚拟曲目的痕迹（最佳记录、通关列表、最近游玩曲目等），因此即使移除模组，存档中也不会残留不存在的曲目。如果在选中自制曲目的状态下保存，存档的“最后选择”会写入最后选择的官方曲目（若没有则为 ALL 标签的第一首），因此无论移除还是重新启用模组，游戏都会从官方曲目打开，而不是空列表。

---

## ⚙️ 全局设置（`save custom key/config.txt`）

已将 PC 模组的设置系统移植到安卓。首次启动游戏时会自动生成设置文件，**无需关闭游戏，修改文件后 1 秒内即可实时生效**。

### 设置文件路径
```text
/sdcard/Android/data/com.prpr.musedash.mod/files/save custom key/config.txt
```

### 设置项及默认值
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

| 设置项 | 默认值 | 说明 |
|---|:---:|---|
| **`오토플레이`**（自动演奏） | `false` | 设为 `true` 时会出现 梦游少女 凛（zzz 动作），并自动演奏所有音符 |
| **`강제퍼펙트`**（强制 Perfect） | `true` | 将所有击打（Miss/Cool/Great）修正为 Perfect，胜利时显示 ALL PERFECT 金色横幅 |
| **`피버충전금지`**（禁止 Fever 充能） | `false` | 设为 `true` 时阻止 Fever 槽充能（禁用 Fever 模式） |
| **`시네마`**（影院） | `true` | 曲目文件夹中有 `.mp4` 时启用 BGA 背景视频播放 |
| **`고스트노트보이기`**（显示幽灵音符） | `true` | 将半透明的幽灵音符清晰地（不透明度 1.0）渲染出来 |
| **`강제크리스마스`**（强制圣诞） | `false` | 无论日期如何都开启圣诞（12 月 24、25 日）演出。官方曲目的 5 号场景背景和 Boss 会改变。自制曲目只遵循曲目 `info.txt` 中的选项 |
| **`스파인스킨`**（Spine 皮肤） | `true` | 套用 `files/skin test/` 中的自定义 Spine 皮肤 |
| **`히든해금표시`**（显示隐藏解锁） | `true` | 在选曲界面的标签栏下方用一行显示隐藏谱面的解锁条件 |

> **提示：** 单首曲目 `hwa info.txt` 中的设置与全局设置只要有一个开启，对应功能就会启用。

---

## ⚠️ 请先阅读

- **仅支持游戏版本 6.8.0（versionCode 632）、arm64。** 其他版本的内存地址不同，无法运行。**请务必在 Play 商店中关闭 Muse Dash 的自动更新**。
- 不改动原版应用，而是另行安装一个**更改了包名的副本（`com.prpr.musedash.mod`）**。
- 副本的签名不同，无法登录 Google Play 和使用云存档，**仅供离线实验使用**。
- **请勿将自制曲目的分数上传到官方排行榜。** 虽然模组会拦截上传，但异常游玩仍可能给账号带来风险。
- **不包含解锁付费内容（DLC、Muse Plus）的代码。** 请使用游戏自带曲目或已拥有的曲目作为宿主曲目。

---

## 📦 准备工作

- **Windows PC** 和 USB 数据线（或者仅用手机运行时使用 [Termux 环境](docs/termux_install.zh-CN.md)）
- **Java 17 及以上（JDK）** — 推荐 [Eclipse Temurin](https://adoptium.net)
- **Node.js 20 及以上** — 用于打包 TypeScript 模组
- **安卓设备**：已从 Play 商店获取正版 Muse Dash 6.8.0，并已下载完 2GB 的资源
- 在设备设置中启用 **USB 调试**

---

## 🚀 安装方法

### 1. 构建模组包
```bash
cd mod
npm install
npm run build
```
会生成 `mod/dist/mod.js` 文件。

### 2. 运行一键安装脚本
在设备通过 USB 连接的状态下，双击 **`install/install.bat`**。

脚本执行的操作：
1. 从设备中提取正版 APK
2. 将包名修改为 `com.prpr.musedash.mod`，注入 Frida Gadget 并重新签名
3. 复制/安装副本 APK 和 OBB（2GB）
4. 自动将构建好的 `mod.js` 放到设备上

> **📱 想不用 PC、仅用手机安装？**  
> 用于 Termux 的一键自动脚本尚未发布。作为替代，[Termux 安装指南（docs/termux_install.zh-CN.md）](docs/termux_install.zh-CN.md)介绍了使用无线调试（`adb pair` / `adb connect`）和 Termux 软件包（`openjdk-17`、`android-tools`、`xz-utils`、`curl`）的**手动安装步骤**。

### 3. 修改模组源码后快速更新
修改 TypeScript 代码后，无需重新安装 APK，只需推送 `mod.js` 即可立即更新：
```bash
npm run build
adb push dist/mod.js /sdcard/Android/data/com.prpr.musedash.mod/files/mod.js
```

---

## 🎵 添加自制曲目

```text
/sdcard/Android/data/com.prpr.musedash.mod/files/
├─ mod.js
├─ hwa_tag_icon.png          ← 实验模式标签图标（可选）
├─ save custom key/
│  └─ config.txt             ← 全局模组设置（自动演奏、全 Perfect、Fever 等）
└─ hwa/
   ├─ babyshark/             ← 曲目文件夹 1（建议使用英文文件夹名）
   │  ├─ hwa info.txt        ← 曲目元数据
   │  ├─ chart.bms           ← BMS 谱面（可以按难度添加更多文件）
   │  ├─ music.ogg           ← 背景音乐
   │  ├─ cover.png           ← 封面图片
   │  └─ bg.mp4              ← BGA 背景视频（可选）
   └─ neon/                  ← 曲目文件夹 2 ...
```

### 使用 Muse Dash 模组助手应用添加（Android 11+）

使用 [Muse Dash 模组助手](https://github.com/magjangin/muse-dash-app-support-tool)应用下载的曲目会保存到 `/sdcard/MuseDash/hwa/`。
在 Android 11 及以上版本中，游戏无法直接读取该文件夹中的文件，因此**在游戏启动时**，模组会从助手应用获取曲目并复制到上面的 `hwa/` 文件夹中（`src/hwa/assistant.ts`）。

- 只复制新文件或大小发生变化的文件。导入的曲目文件夹中会生成 `.from_assistant` 标记文件。
- 对于在助手应用中删除的曲目，只删除带有 `.from_assistant` 的文件夹。通过 adb 直接放入的曲目不会被改动。
- 下载曲目后，需要**完全关闭游戏再重新启动**才会生效。
- 如果强制停止了游戏或重启了设备，请先打开一次助手应用，或通过助手应用的启动按钮启动游戏。这样才能重新获得获取曲目的权限。
- 结果记录在 `mod.log` 的 `assistant-sync` 行中（`copied` = 复制的文件数，`removed` = 删除的曲目数）。

### `hwa info.txt` 主要键
支持与 PC 模组 100% 相同的格式。

| 键示例 | 说明 |
|---|---|
| `내가 가져올 uid` | 要复制的宿主曲目 UID（例：`0-4`） |
| `커스텀 곡 제목` | 显示在游戏画面上的曲名（例：`아기상어`、`neon`） |
| `커스텀 아티스트` | 作曲者名称 |
| `레벨 디자이너` | 谱面制作者名称 |
| `씬 번호` | 背景场景编号（例：`1` ~ `12`） |
| `난이도 1` ~ `난이도 5` | 各难度的等级数字（不存在的难度填 `null`） |
| `난이도 1 bms` ~ `난이도 5 bms` | 该难度下游玩的谱面文件（不填则使用默认谱面） |
| `offset` | 谱面偏移（单位：秒） |
| `android delay` | 仅限安卓环境的音乐延迟校正（单位：秒，默认 `0`） |
| `오토플레이` | 设为 `활성화`（启用）时仅对该曲目自动演奏 |
| `시네마` | 设为 `활성화`（启用）时播放 BGA 背景视频 |
| `커스텀 곡 고스트 보이기` | 设为 `활성화`（启用）时强制渲染幽灵音符 |

### 按难度区分的谱面

在曲目文件夹中按难度放入 BMS，并在 `hwa info.txt` 中写上文件名即可。

```text
난이도 1 : 3
난이도 2 : 7
난이도 3 : 11
난이도 1 bms : easy.bms
난이도 2 bms : hard.bms
```

- 未填写的难度使用默认谱面。在未分配给任何难度的文件中，优先选择 `chart.bms` / `main.bms` / `test.bms`，若没有则选择按名称排序的第一个文件。在上例中，曲目文件夹里的另一个 BMS 会用于 Master。
- 没有 `난이도 N bms` 行的曲目，会像以前一样由所有难度共用一个文件。
- 只接受曲目文件夹内的 `.bms`。如果文件不存在或值有误，会在 `mod.log` 中记录原因并使用默认谱面。
- 宿主曲目中没有的难度也可以使用（例：没有 Master 的 `0-4`）。
- 记录按难度分别保存，因此修改某个难度的谱面不会影响其他难度的记录。

BMS 谱面的编写和 `#WAV` 命名规则请参阅 PC 指南：  
[CUSTOM_CHART_GUIDE](https://github.com/magjangin/muse-dash-test/blob/main/docs/guides/CUSTOM_CHART_GUIDE.md) · [BMS_PARSING](https://github.com/magjangin/muse-dash-test/blob/main/docs/guides/BMS_PARSING.md)

### 圣诞曲目

```ini
씬 번호 : 5
크리스마스 배경 = 활성화
```

仅对 5 号场景的曲目有意义（圣诞版只存在于 5 号场景）。背景会变为 `scene_05_christmas`，5 号 Boss（`0501_boss`）会变为圣诞 Boss，下文的音符皮肤也只会套用到该曲目。

---

## 🎨 添加自定义皮肤

```text
/sdcard/Android/data/com.prpr.musedash.mod/files/skin test/
├─ character/
│  └─ char_1_rock/          ← 角色（名称固定，共 5 种）
│     ├─ char_1_rock.json
│     ├─ char_1_rock.atlas
│     └─ char_1_rock.png
└─ note/
   └─ 0512_road/            ← 音符（游戏原始骨骼名称）
      ├─ 0512_road.json
      ├─ 0512_road.atlas
      └─ 0512_road.png
```

- **角色**套件名称为 `char_3_black`、`char_1_sleepy`、`char_1_rock`、`char_1_rampage`、`char_3_violin` 五个。会在所有曲目中套用到对应角色的战斗对象和幽灵上（阴影保持不变）。
- **音符**套件名称为游戏资源名去掉 `_SkeletonData` 后的名称（`0512_road_SkeletonData` → `0512_road`）。**仅套用到圣诞曲目**。如果音符预制体调用的动画名称中有任何一个在皮肤中不存在，该音符将使用原版。
- 只读取用 Spine **3.8** 编辑器导出为 **JSON** 的文件（不支持 `.skel` 二进制）。缩放为原版 × 2（这是因为导入原版 `.skel` 后修改的皮肤坐标会减半的惯例，与 PC 模组相同）。
- 三个文件与文件夹的名称必须相同，且 `.atlas` 第一行的页面名称必须与 PNG 名称一致。格式不符时，为避免游戏崩溃会跳过该套件，并在 `mod.log` 中以 `skin-bad-files` 记录原因。
- 请在 PC 上通过 `adb push` 放入文件夹。在手机内创建的文件夹可能因权限问题无法被模组读取。
- 制作方法请参阅 PC 指南：[CUSTOM_SKIN_GUIDE](https://github.com/magjangin/muse-dash-test/blob/main/docs/guides/CUSTOM_SKIN_GUIDE.md)

---

## 🔍 查看模组日志

模组的运行和判定状态会记录在实时 JSON 日志中：
```bash
adb shell cat /sdcard/Android/data/com.prpr.musedash.mod/files/mod.log
```

---

## 🗂️ 项目结构

```text
mod/                 TypeScript 模组源码（npm run build → dist/mod.js）
  test/              纯规则的离线检查（在 mod/ 中执行 node test/rules.test.mjs）
  src/bms/           BMS 解析器及 #WAV 规范分析
  src/hwa/           曲目文件夹扫描、info.txt 解析器、按难度区分的谱面、助手应用同步、文本编码识别
  src/chart/         音符注入引擎
  src/config.ts      全局设置文件（config.txt）管理及热重载
  src/autoplay.ts    自动演奏逻辑
  src/allPerfect.ts  全 Perfect 判定提升及金色横幅演出
  src/videoBga.ts    Unity VideoPlayer BGA（仅限替换引擎的 APK，音符后方的背景）
  src/engineSwap.ts  跳过替换引擎 APK 中空 C# 回调的保护
  src/fever.ts       Fever 充能控制
  src/battle/        Boss 替换（boss）、场景与计时器（scene）、offset 与音符同步（sync）、准确率（accuracy）、AP 判定（apRule）
  src/ghost.ts       幽灵音符透明度修正
  src/hitpoints.ts   判定靶环场景恢复器
  src/progress.ts    进度条同步
  src/hpText.ts      血条文字 "made in 화영왕"（自制曲目）
  src/records.ts     自制曲目最佳记录的保存与显示（files/record/）
  src/recordArchive.ts  按谱面保存记录的规则（files/record/archive/）
  src/safety.ts      在线拦截及存档安全措施
  src/saveCleanRules.ts 要从存档中清除的虚拟曲目列表及清理时机规则
  src/saveSelection.ts  存档的“最后选择”为自制曲目时改为官方曲目保存（规则：saveSelectionRules.ts）
  src/hiddenGuide.ts   选曲界面的隐藏谱面解锁提示（文案规则：hiddenUnlockText.ts）
  src/christmas.ts   圣诞背景与 Boss（曲目选项、강제크리스마스）
  src/spine/         自定义 Spine 皮肤（角色与音符：文件检查、资源生成、Hook）
  src/tag/           “实验模式”标签、虚拟专辑、虚拟曲目、封面图，列表刷新规则（refreshRules）
  src/audio/         自制曲目试听及正曲音频片段（OGG 长度、片段组装）
  src/cacheRestore.ts  patch OBB tar 缓存的无人值守恢复
  src/probe.ts       验证各构建的 RVA 是否一致（版本保护）
  src/frame.ts       每帧回调（UnityGameManager.LoopUpdate）
  src/perf.ts        帧卡顿及音频解码延迟测量
  src/watchdog.ts    帧停滞监视及线程回溯转储
  src/log.ts         mod.log 记录、feature guard、NativeCallback GC 固定
  src/native.ts      Decimal、libc stat/readdir、固定的 Il2Cpp 字符串、µs 时钟
  src/il2cpp.ts      IL2CPP 类查找缓存、Unity Object 创建与存活检查等公共辅助函数
install/             PC 用一键自动安装脚本（install.bat、install.ps1）
gadget/              Frida Gadget 配置（Script 模式）
docs/                详细分析与文档
  ARCHITECTURE.md                  内部 Hook 的 RVA 及内存布局
  BUILD_CLONE.md                   手动构建副本的步骤
  termux_install.md                使用 Termux 仅在手机上手动安装的指南
  modder_guide_frida_gadget.md     为什么 Frida Gadget 是安卓 IL2CPP 模组制作的核心？
  modder_cookbook_step_by_step.md  安卓 Unity IL2CPP 模组制作实战手册
  modder_study_roadmap_cs_to_ts.md 面向 C# 模组作者的 TypeScript 与 Frida 学习路线图
  paper_frida_gadget_android_modding.md  Frida Gadget 应用内运行时注入架构白皮书
  paper_video_module_transplant.md       被裁剪视频模块的移植（替换引擎 + VideoPlayer）
CHANGELOG.md         各版本更新内容
```

---

## 🙏 致谢

- [Frida](https://frida.re/) & Frida Gadget — 动态二进制插桩引擎
- [frida-il2cpp-bridge](https://github.com/vfsfitvnm/frida-il2cpp-bridge)（vfsfitvnm） — 精确的 Il2Cpp 绑定
- [Il2CppDumper](https://github.com/Perfare/Il2CppDumper)、[apktool](https://apktool.org/)、[uber-apk-signer](https://github.com/patrickfav/uber-apk-signer)
- 原版 PC 模组：[magjangin/muse-dash-test](https://github.com/magjangin/muse-dash-test)
- Muse Dash © PeroPeroGames。本项目是以纯研究和离线自制游玩为目的的非官方同人项目。

---

## 📄 许可证

代码：[MIT](LICENSE)。游戏相关资源及商标权归原权利人所有。
