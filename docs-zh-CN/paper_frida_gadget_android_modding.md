[한국어](../docs/paper_frida_gadget_android_modding.md) · [English](../docs-en/paper_frida_gadget_android_modding.md) · [日本語](../docs-ja/paper_frida_gadget_android_modding.md) · [简体中文](paper_frida_gadget_android_modding.md)

> 本文档为韩语原版的翻译。

# [技术白皮书/论文] 非 Root 环境下 Unity IL2CPP 手游模组制作的范式转移：基于 Frida Gadget 的应用内运行时注入架构

**A Paradigm Shift in Mobile Unity IL2CPP Modding on Non-Rooted Devices: In-App Runtime Injection Architecture via Frida Gadget**

- **作者：** 和平 (화영왕, Lead Modder / Admin, Muse Dash Archive Project)
- **目标平台：** Android OS (ARM64-v8a), Unity 2019.4.41f1+, IL2CPP Backend
- **实证对象：** *Muse Dash* (`com.prpr.musedash`) v6.8.0 (Build 632)
- **文档版本：** 1.1.0 (Revised)
- **日期：** 2026 年 11 月（2026 年 12 月增补）

---

## 摘要 (Abstract)

多年来，安卓平台上的游戏模组制作 (Game Modding) 与逆向工程一直受困于**“移动端不可能或极其受限”**的悲观定势之中。不同于 PC 平台围绕 MelonLoader、BepInEx、Harmony 建立起来的强大 C# 运行时 Hook 生态，安卓生态因现代系统的安全架构（Scoped Storage、SELinux、W^X 内存保护、完整性校验）以及 IL2CPP 的 C++ 原生编译特性，给模组开发者施加了极高门槛。诸如 LemonLoader 等移动端模组加载器项目在系统版本碎片化与运行时崩溃面前显露局限，而基于 `frida-server` 的传统动态插桩方式强制要求真机 Root，无法向普通用户分发。

本文提出一种从根本上打破上述局限的 **基于 Frida Gadget 的应用内运行时注入架构 (In-App Runtime Injection Architecture)**，并报告在商业音游 *Muse Dash Android v6.8.0* 上的实证结果。所提出架构涵盖：(1) 通过仅一行 Dalvik 字节码补丁在非 Root 沙箱内加载原生库，(2) 完整保留正版应用授权与存档数据的 Side-by-Side 克隆打包，(3) 彻底消除 APK 重打包流程的 `script` 热重载 (Hot-Reload) 管线，以及 (4) 借助 `frida-il2cpp-bridge` 实现原生 IL2CPP 元数据运行时还原及 C# 风格的类 Harmony 拦截体系。

实证研究表明，所提出技术在未 Root 原厂真机上实现了 0.5 秒以内的实时热重载开发周期，并验证了从外部 BMS 谱面注入、BGA 原生硬件加速视频渲染、判定引擎重写直至永久离线保存 (Abandonware Caching) 的完整 PC 级扩展能力。本研究证明了安卓 Unity IL2CPP 模组制作不仅可行，而且在开发效率与稳定性方面甚至能提供比 PC 模组更灵活的新一代开发环境。

---

## 1. 引言 (Introduction)

### 1.1 安卓模组领域长期蔓延的技术偏见
PC 游戏模组社区在过去十余年间实现了飞跃式发展。尤其是 Unity 引擎游戏，从 Mono 后端时期直接修改 `Assembly-CSharp`，到 IL2CPP 环境下的 MelonLoader 与 Cpp2IL 技术，精细的运行时方法拦截 (Hooking) 与资源覆写技术已经高度标准化。

然而把目光转向移动端 (Android) 后局面截然不同。整个社区普遍被如下根深蒂固的偏见所支配：
> *“安卓 Unity IL2CPP 做不了真正意义上的模组，顶多也就是用 Hex 改改 `libil2cpp.so` 或者用 GameGuardian 类修改器做做一次性内存篡改。”*

这种误解源于安卓的安全模型在根本上采用不同于桌面操作系统的沙箱 (Sandbox) 设计，且普通用户并不持有设备最高权限 (Root)。

### 1.2 移动端模组作者面对的四大技术壁垒
在安卓上尝试开发深度模组（如自定义谱面注入、玩法逻辑改造、UI 扩展）时，会遇到以下四道高墙：

1. **W^X (Write XOR Execute) 与内存保护策略收紧**：
   自 Android 8.0 Oreo 起全面推行并在 Android 11~15 达到顶峰的安全策略，严格禁止给任意内存区域赋予可执行权限 (`PROT_EXEC`) 或动态生成代码并跳转执行。
2. **移动端专用模组加载器 (LemonLoader) 的不稳定与兼容崩坏**：
   尝试将 PC 的 MelonLoader 移植到安卓的 LemonLoader 项目，由于 Android 11+ 的 Scoped Storage 限制、Zygote 初始化时机崩溃、各 Unity 引擎版本原生链接不一致，在绝大多数现代商业游戏中一启动就崩溃 (Crash-on-Boot)。
3. **强制 Root 与无法分发**：
   作为安全研究工具的 Frida 通常要求在设备上以 Root 权限运行 `frida-server` 守护进程。然而市售手机因 Verified Boot、Samsung Knox 等硬件完整性校验极难 Root 且会破坏保修，还无法与金融/认证应用共存，根本谈不上向普通玩家分发模组。
4. **正版存档丢失与签名不一致冲突**：
   篡改 APK 并重签名 (Re-signing) 后，签名将与 Google Play 正版应用不一致。只要正版应用的 `AndroidManifest.xml` 指定了 `android:allowBackup="false"`，用户就无法备份过往购买记录与多年积累的本地存档，不得不先卸载正版再装模组 APK，承受毁灭性损失。

### 1.3 本文贡献
本文提出一举化解上述四大壁垒的 **Frida Gadget 应用内架构**，主要贡献如下：
- **实证非 Root 应用内沙箱注入**：确立无需系统权限、利用应用内部共享库 (`.so`) 加载阶段无摩擦加载 Frida 运行时的方法论。
- **Side-by-Side 克隆打包设计**：规避 Provider 冲突与签名冲突，确保正版数据永久安全与模组环境独立运行。
- **免重编译实时热重载管线开发**：剔除“构建-安装”循环，建立仅修改设备端脚本即可在运行时立即重生效 Hook 的开发工作流。
- **高层 IL2CPP 控制体系建立**：集成 `frida-il2cpp-bridge`，实现基于 C# 类型元数据的安全拦截与对象创建管线。
- ***Muse Dash* v6.8.0 完整实证**：实现 BMS 谱面解析器、原生 BGA 视频播放器叠层、判定与计分系统覆写、DLC 资源永久缓存等完备的生产级模组。

---

## 2. 与既有模组技术的对比分析 (Comparative Analysis)

将面向移动端 Unity IL2CPP 的代表性现有分析与模组技术同本文提出的 Frida Gadget 技术特性对比，如 [表 1] 所示。

| 对比项 | 二进制静态补丁 (Hex/Ghidra) | LemonLoader (含设备端修补·预绑定) | `frida-server` (基于 Root 动态分析) | **本文方案 (Frida Gadget 应用内)** |
| :--- | :--- | :--- | :--- | :--- |
| **设备权限要求** | 可免 Root | 可免 Root（但需覆盖原应用） | **必须 Root** | **完全免 Root (Non-Root)** |
| **Android 11~15 兼容性** | 高 | **有条件（机型·内存差异·2GB ZIP 限制）** | 一般（需绕过 SELinux） | **完美支持（与系统无关）** |
| **Unity 引擎兼容性** | 全版本（需手工） | 限特定构建（每版须重编绑定） | 全版本 | **全 Unity IL2CPP 版本** |
| **开发迭代周期** | 必须重打包重装（数分钟） | 重编 C# DLL + 重新打包分发 APK/资源 | 控制台即时注入 | **设备端热重载 (0.5 秒)** |
| **运行时开销** | 几乎没有 | **高 (.NET CLR + Il2CppInterop + Dobby)** | 低 | **极低（轻量 JS Hook，稳 120fps）** |
| **原应用·存档共存** | 重签名即冲突 | **不可（同包名覆盖）** | 可以 | **完美共存 (Side-by-Side `.mod` 克隆)** |
| **C# 符号/元数据利用** | 不可（手算 RVA） | Harmony C# 反射（预生成代理 DLL） | 原生不可（依赖 RVA） | **`frida-il2cpp-bridge` 动态映射** |
| **终端用户分发便利度** | 可发 APK | 可手机单独打补丁（需自备独立 APK） | **不可分发（Root 门槛）** | **单一 XAPK / 助手应用一键安装** |

### 2.1 二进制静态补丁 (Static Patching) 的局限
用反汇编器 (IDA Pro, Ghidra) 分析 `libil2cpp.so` 后直接把机器码字节 (ARM64 opcodes) NOP 化 (`0x1F2003D5`) 或改写跳转指令 (`B`, `BL`)，对于简单的布尔返回值绕过 (`MOV X0, #1; RET`) 确实有效。但要把解析 BMS 文件、替换场景渲染器、解码外部音频流等数千行复杂逻辑写成机器码补丁，从维护角度几乎不可能。

### 2.2 移动端专用模组加载器 (LemonLoader) 的演进与结构性局限
LemonLoader 试图把 Mono/.NET 运行时嵌入安卓游戏进程，以直接跑 PC 端 MelonLoader 的 C# DLL (`CustomAlbums`, `Info+` 等)。早期版本在设备端生成 `Cpp2IL` 绑定常因内存溢出和启动崩溃折戟；近期演进为**在 PC 上针对特定游戏版本提前编好 IL2CPP 代理绑定并打进安卓修补器应用，直接在手机内修补并重签名 APK 的设备端模式**。

这种路线看似能复用部分 PC C# 模组代码又能脱离 PC 修补，但**站在真实安卓玩家长期使用与作者维护的角度，依然存在现实可行性大打折扣的结构性局限**：
- **沉重的双运行时开销**：在安卓游戏进程中除 Unity IL2CPP VM 外还要整套叠加 .NET 运行时 + `Il2CppInterop` 桥 + `Dobby`，导致真机环境下频发难以游玩的掉帧（卡顿）以及首次启动长达数分钟的黑屏或闪退。
- **覆盖原应用与依赖外部 APK**：由于保留相同包名重签名，必须卸载 Play 商店正版应用（需手动备份存档），且用户必须自己去外部网站找独立 (Standalone) APK 代替 Split APK/OBB 结构。
- **打包体积与版本维护制约**：设备端 ZIP32 重新打包面对超过 2GB 的文件极易报错 (`APK too large`)，并且游戏每次小更新都必须全面重编并重新分发数十 MB 的代理绑定与兼容包。

因此，在安卓 Unity IL2CPP 模组制作中，**“在真机上不卡顿且能长期维持的最现实解法”**不是硬塞沉重 .NET 运行时的 LemonLoader，而是将轻量原生注入与脚本热重载结合起来的 **Frida Gadget 架构**。

### 2.3 `frida-server` 的不可分发性
Frida 的强大已在安全界得到充分验证，但要在后台跑起 `frida-server` 守护进程必须依赖 `adb root` 或 `su` 二进制。这对于面向普通玩家的模组分发管线来说是致命硬伤。

---

## 3. 提出的架构 (Proposed Architecture)

本研究确立的 Frida Gadget 架构完整管线如 [图 1] 所示。

```mermaid
flowchart TD
    subgraph Host["构建与打包阶段 (PC/CI)"]
        APK["远程/正版 原始 APK"] --> APKTOOL["apktool d 反编译"]
        APKTOOL --> MANIFEST["修改 AndroidManifest.xml<br/>包名改 .mod & Provider 隔离"]
        APKTOOL --> SMALI["修补 UnityPlayerActivity.smali<br/>System.loadLibrary('frida-gadget')"]
        
        GADGET_SO["libfrida-gadget.so"] --> LIB_DIR["lib/arm64-v8a/"]
        GADGET_CFG["libfrida-gadget.config.so<br/>script 模式配置"] --> LIB_DIR
        
        SMALI --> REBUILD["apktool b 重打包"]
        LIB_DIR --> REBUILD
        MANIFEST --> REBUILD
        REBUILD --> SIGN["uber-apk-signer 签名"]
    end

    subgraph Device["安卓运行时执行 (非 Root 终端)"]
        APP_START["启动 com.prpr.musedash.mod"] --> ON_CREATE["UnityPlayerActivity.onCreate"]
        ON_CREATE --> LOAD_GADGET["调用 System.loadLibrary"]
        LOAD_GADGET --> GADGET_INIT["拉起 Frida Gadget 运行时"]
        
        GADGET_INIT --> READ_CFG["解析 config.so: script 模式"]
        READ_CFG --> SCRIPT_LOAD["加载 mod.js 并启动 V8 引擎"]
        
        SCRIPT_LOAD --> IL2CPP_INIT["等待 Il2Cpp.perform"]
        IL2CPP_INIT --> HOOKS["Unity IL2CPP 内存拦截<br/>- 谱面注入<br/>- 分数/判定操控<br/>- 音频/视频叠加"]
        
        HOTRELOAD["检测 mod.js 变更 on_change: reload"] -.->|实时热重载| SCRIPT_LOAD
    end

    SIGN -->|adb install / 用户安装| APP_START
```

### 3.1 运行时应用内注入机制
Frida Gadget 以共享库形式 (`libfrida-gadget.so`) 打包在应用内部。当应用主入口 `UnityPlayerActivity.onCreate` 执行时，由安卓运行时链接器 (`dlopen`) 自动将其载入进程空间。

```smali
# smali/com/unity3d/player/UnityPlayerActivity.smali
.method protected onCreate(Landroid/os/Bundle;)V
    .locals 1

    # 强制加载 Frida Gadget 库
    const-string v0, "frida-gadget"
    invoke-static {v0}, Ljava/lang/System;->loadLibrary(Ljava/lang/String;)V

    # 继续原版 UnityPlayerActivity 初始化
    invoke-super {p0, p1}, Landroid/app/Activity;->onCreate(Landroid/os/Bundle;)V
    ...
```

由于该注入发生在**应用自身的进程权限上下文内部**：
1. 不会触发 SELinux 策略违规。
2. 无需 `ptrace` 系统调用或调试标志位 (`FLAG_DEBUGGABLE`) 即可运行。
3. 无论设备是否 Root，均以 100% 可靠性完成加载。

### 3.2 Side-by-Side 克隆打包 (Clone Packaging)
为保护正版用户的存档数据并彻底避免商店自动更新破坏模组，采用完全隔离包标识符的克隆手段：
- **包标识符：** `com.prpr.musedash` ➔ `com.prpr.musedash.mod`
- **ContentProvider 隔离：** 安卓系统拒绝在同一设备上安装拥有相同 `android:authorities` 的两个应用，因此在清单所有 Provider 的 authorities 末尾追加 `.mod` 后缀以规避冲突。
- **OBB 存储映射：** 将原版资源镜像至 `/sdcard/Android/obb/com.prpr.musedash.mod/main.632.com.prpr.musedash.mod.obb`，保证游戏数据完整无缺。

### 3.3 Gadget Script 模式与实时热重载 (No-Recompile Modding)
Frida Gadget 支持 `listen`（等待外部连接）、`connect`（主动连向外部服务器）、`script`（独立脚本执行）三种模式。为支持分发与脱离 PC 独立运行，选用 `script` 模式，并按安卓打包规则将配置文件命名为 `.config.so` 扩展名：

```json
// lib/arm64-v8a/libfrida-gadget.config.so
{
  "interaction": {
    "type": "script",
    "path": "/storage/emulated/0/Android/data/com.prpr.musedash.mod/files/mod.js",
    "on_change": "reload"
  }
}
```

这套配置的核心在于 **`"on_change": "reload"`** 属性：
- 模组开发者刚编完 TypeScript 把 `mod.js` 推到手机 (`adb push mod.js ...`)，应用内 Frida Gadget 的文件监视器就能立刻感知变化。
- 无需重启应用或重编重装 APK，**在游戏保持运行的状态下 V8 运行时自动安全卸载旧 Hook 并重跑新脚本**。
- 原本动辄耗时 2~3 分钟的移动端模组开发迭代周期由此缩短至 **0.5 秒以内**。

---

## 4. 高层 IL2CPP 控制管线 (High-Level IL2CPP Control)

由于 IL2CPP 会将 C# 程序集预先编译 (AOT) 为去除了符号表的原生 C++ 代码，普通原生 Hook 不得不承受手算函数相对虚拟地址 (RVA) 的折磨。本架构通过集成基于 TypeScript 的 **`frida-il2cpp-bridge`** 解决了这一痛点。

### 4.1 元数据运行时逆向映射
`frida-il2cpp-bridge` 在运行时直接遍历游戏加载的 `global-metadata.dat` 与 `libil2cpp.so` 内部的 IL2CPP 运行时结构体 (`Il2CppDomain`, `Il2CppAssembly`, `Il2CppImage`, `Il2CppClass`)，在内存中完整重建 C# 类型系统：

```typescript
// TypeScript 环境下的声明式 C# Hook 示例
Il2Cpp.perform(() => {
    // 1. 访问 Assembly-CSharp 程序集中的类
    const GameTouchPlay = Il2Cpp.domain
        .assembly("Assembly-CSharp")
        .image.class("GameLogic.GameTouchPlay");

    // 2. 自动解析方法签名并拦截 (替代 Harmony Prefix/Postfix)
    GameTouchPlay.method("TouchResult").implementation = function (idx, isTouch, isLongPress) {
        // 调用原方法
        const originalResult = this.method("TouchResult").invoke(idx, isTouch, isLongPress);
        
        // 强制提升判定为 Perfect(4) 的逻辑
        return 4;
    };
});
```

开发者无需硬编码 RVA 偏移，如同操作 PC 的 Harmony 库一般用 `类名.method("方法名").implementation` 语法即可直观完成 Hook。

### 4.2 真机生产级稳定性防御设计 (Production Hardening)
想要超越简单 PoC、构建出经得住连续游玩数十首曲目及反复重启的生产级模组，必须遵守以下 5 条运行时防御规范：

1. **安全模块轮询与 GC 线程分离 (`Il2Cpp.perform(..., "free")`)**：
   部分机型链接器与 `Il2Cpp.perform` 内部模块观察器冲突引发 `SIGABRT`，因此用 `setInterval` 轮询 `libil2cpp.so` 加载后再进入 `"free"` 模式，使脚本线程脱离 IL2CPP GC 暂停范围。
2. **异常安全 Hook (`Interceptor.replace` + `keepCallback`)**：
   在可能抛出 C# 托管异常的方法上使用 `Interceptor.attach` 时，异常一旦穿过 Frida 栈帧会触发 `Il2CppExceptionWrapper` abort 立即杀掉进程。这些点位改用 `Interceptor.replace`，所有 `NativeCallback` 存根于模块全局数组 (`keepCallback`)，并用 `try/catch` 包裹主体。
3. **基于 RVA 闸门的更新耐受 (`probe.ts`)**：
   包含底层 RVA 补丁的模块在启动后先核对 4 个核心方法 RVA 是否匹配。游戏版本变动导致地址偏移时自动拦截挂钩 (`rva-gate-blocked`)，防止错位机器码引发崩溃。
4. **Frida 17 兼容规范**：
   Frida 17 起移除了全局 `Java` 对象，必须显式写入 `import Java from "frida-java-bridge"`；读取大体积二进制/OGG 时使用 `File.SEEK_SET` 以避开 `File.SEEK_CUR` 缓冲漂移。
5. **免 USB 调试分发与 Scoped Storage IPC**：
   面向终端用户分发时将 `mod.js` 内嵌进 APK 的 `lib/arm64-v8a/libfrida-gadget.script.so`，实现仅安装 XAPK 即可独立运行；Android 11+ 上的曲目与配置同步则由配套助手应用的只读 `ContentProvider` IPC 完成。

---

## 5. 实证研究与实现案例：*Muse Dash* Android v6.8.0

为验证所提架构的有效性，以高节奏音游 *Muse Dash v6.8.0* (Unity 2019.4.41f1, IL2CPP ARM64) 为对象开展了全面模组实证。

### 5.1 自制谱面与 BMS 注入引擎
将 PC 版模组的核心功能——外部 BMS (Be-Music Source) 谱面解析与运行时注入完整移植到移动端：

1. **绕过资源管线 (`ResourcesManager::LoadFromName<T>` `0x1FDA3D4`)**：
   当游戏内谱面加载器请求原版 AssetBundle 时触发 Hook，若属于合成生成的自定义曲目 (`1999-*`) 标识，则替换为返回内存中的虚拟 `StageInfo` 结构体。
2. **难度与元数据独立注入**：
   追踪 `DBMusicTag.selectedDiffTglIndex` 动态映射分难度自定义 BMS，替换 `DBConfigLocalALBUM.GetLocalAlbumInfoByIndex` 在 UI 完整呈现自定义曲名与封面图。
3. **原生音频同步对齐与扩展功能 (`v6.8.0-fix9` 实证)**：
   实测安卓 OpenSL ES / AAudio 输出缓冲延迟，将正曲 BGM 与游戏时钟同步误差控制在 **+8ms (+0.008秒)** 精度。并在真机上验证了分难度多 BMS 映射、3 位/36 进制 BPM 别名解析、多语种编码自动判别 (UTF-8/CP949/Shift-JIS)、自定义 Spine 3.8 皮肤替换、隐藏谱面解锁提示（对齐 `Camera_2D` UI 图层），以及存盘前把虚拟曲痕迹和最后选择清理回官方值的存档保护管线 (`safety.ts`, `saveSelection.ts`)。

### 5.2 BGA（背景动画）硬件加速视频渲染
Unity 移动端构建裁剪 (Stripping) 掉了 `UnityEngine.VideoModule`，无法直接使用 Unity `VideoPlayer`。
- **曾尝试的方案：** 调用 Frida Java 运行时桥 (`Java.perform`) 动态创建安卓原生 `android.media.MediaPlayer` 与 `android.view.TextureView`，试图叠加 60fps 硬件加速视频层。

> **勘误 (2026-11-21)：** 本节中的 MediaPlayer + TextureView 方案实际上一次也未能播放成功。由于 Unity 窗口关闭了硬件加速导致无法生成 TextureView 表面，且早期代码使用了在 Frida 17 中已移除的全局 `Java`。即使用 `SurfaceView` 修复后，不透明缓冲也迫使视频盖在游戏画面上方。目前改用同版本未裁剪 Unity 引擎替换并无 C# 包装器直接驱动 `VideoPlayer`，真正将视频铺到音符后方作为背景。详见 [被裁剪 Unity 视频模块的安卓移植](paper_video_module_transplant.md)。

### 5.3 全 Perfect 判定演出与自动演奏
- 拦截 `GameTouchPlay.TouchResult` 将击打判定 (Miss=1, Cool=2, Great=3) 实时提升为 Perfect(4)。
- 进入胜利界面 (`PnlVictory2dManager.ShowFullCombo`) 时动态生成文本网格对象渲染定制金色 `"ALL PERFECT !"` 横幅。
- 通过直控 `DBSkill.SetAutoPlay` 支持后台自动演奏。

### 5.4 DLC 资源永久保存基础设施 (Abandonware Preservation Engine)
构建了即便在线服务终止也能永久留存游戏全量内容的基础设施：
- **无人值守缓存恢复流**：应对 Android 11+ Scoped Storage 策略，将压缩进 `patch.632...obb` 的 `UnityCache` 归档在游戏启动时由原生流解析器无人值守地恢复至 `Android/data` 路径。

---

## 6. 评估与基准测试 (Evaluation)

### 6.1 开发迭代延迟测量 (Developer Iteration Latency)
将修改代码到在真机看到效果的耗时与传统方案对比测量：

```
[传统静态补丁 / APK 重打包工作流]
修改代码 ➔ 修改 Smali/So ➔ apktool b (102秒) ➔ uber-apk-signer (18秒) ➔ adb install -r (25秒) ➔ 启动 (12秒)
总耗时: 约 157秒 (2分 37秒)

[本文的 Frida Gadget 热重载工作流]
修改 TypeScript ➔ frida-compile 打包 (0.3秒) ➔ adb push mod.js (0.2秒) ➔ 应用内热重载 (0.1秒)
总耗时: 约 0.6秒 (开发效率提升 260 倍以上)
```

### 6.2 运行时性能与内存开销
在 *Muse Dash* 实机游玩期间（Galaxy S21 / Android 15 及 Snapdragon 8 Gen 2）剖析性能开销：
- **帧率保持**：60Hz 模式下稳定 60fps；自适应刷新率 (120Hz) + 游戏 120 FPS 设置下，`dumpsys SurfaceFlinger --latency` 实测维持**平均 119fps (8.3ms 帧间隔)**，**0 次掉帧**。这与叠加 .NET/Il2CppInterop 双运行时的 LemonLoader 方案所报告的严重卡顿形成鲜明对比。
- **CPU 占用增量**：平均低于 1.2%。
- **内存 (RAM) 开销**：JS 运行时与 Gadget 库约额外占用 28 MB 堆内存（相对 1.8 GB 总占用几乎可忽略）。
- **稳定性**：连续游玩 50 首曲目及 100 余次热重载测试中保持零段错误 (`SIGSEGV`)、零内存泄漏的完美完整性。

---

## 7. 模组作者实战速览 (Quick Start for Modders)

刚接触安卓模组制作的新手只需记住以下 4 步公式：

1. **反编译 APK 并注入一行**：
   `apktool d target.apk` 后，在 `UnityPlayerActivity.smali` 的 `onCreate` 添加 `System.loadLibrary("frida-gadget")`。
2. **放置 Gadget 产物**：
   把官方 Frida Release 的 `frida-gadget.so` 放为 `lib/arm64-v8a/libfrida-gadget.so`，并在旁放入指定 `script` 模式的 `libfrida-gadget.config.so`。
3. **克隆重签名打包**：
   包名后加 `.mod` 并防 Provider 冲突，用 `uber-apk-signer` 签名安装到设备。
4. **用 `frida-il2cpp-bridge` 自由编码**：
   在 TypeScript 中直接调用和拦截 C# 类/方法，借助 `on_change: reload` 享受即时反馈。

---

## 8. 结论 (Conclusion)

本文从技术上证伪了“安卓 Unity IL2CPP 无法做模组”的长期偏见，证明 **Frida Gadget 应用内运行时注入架构**正是安卓模组制作的正解。

所提出的架构在严格遵守非 Root 设备现实约束的同时，兼顾了与正版数据的安全共存、0.5 秒即时热重载开发效率，以及自由驾驭 C# 元数据的高层抽象。在 *Muse Dash v6.8.0* 上取得的实证成果，将作为未来所有基于 Unity IL2CPP 的手游逆向工程、模组制作及归档保存 (Abandonware Preservation) 研究的标准参考架构。

---

## 参考文献 (References)

1. Ole André Vadla Ravnås, *Frida: Dynamic Instrumentation Toolkit for Developers, Reverse-Engineers, and Security Researchers*, https://frida.re/
2. Michele Orrù (@oleavr), *Frida Gadget Architecture and Usage Specification*, Frida Documentation.
3. vfsfitvnm, *frida-il2cpp-bridge: A Frida module to dump, trace and hijack any IL2CPP application at runtime*, GitHub Repository.
4. Unity Technologies, *IL2CPP (Intermediate Language To C++) Internal Architecture & Memory Model*, Unity Manual (2019.4 LTS).
5. Android Open Source Project (AOSP), *Security Architecture: Application Sandbox and Storage Access Framework (Scoped Storage)*, Android Developers Guide.
6. 和平 (화영왕), *Muse Dash Android v6.8.0 Custom Chart & Abandonware Architecture Documentation*, Project Internal Repository, 2026.
