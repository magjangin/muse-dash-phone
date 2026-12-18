[한국어](../docs/modder_guide_frida_gadget.md) · [English](../docs-en/modder_guide_frida_gadget.md) · [日本語](../docs-ja/modder_guide_frida_gadget.md) · [简体中文](modder_guide_frida_gadget.md)

> 本文档为韩语原版的翻译。

# 模组作者技术指南：为什么 Frida Gadget 是核心？
## (Modder's Guide: Why Frida Gadget is the Silver Bullet for Unity Android IL2CPP)

本文档是面向分析与改造 **Muse Dash Android (Unity 2019.4.41f1, IL2CPP, arm64-v8a)** 及同类 Unity 手游的模组作者与逆向工程师的核心架构指南。

---

## 1. 安卓模组制作遭遇的三大壁垒 (The Dead Ends)

在 PC 环境下，通过 MelonLoader、BepInEx、Harmony 注入 C# DLL 已经形成了标准化工作流。但来到**安卓环境**，模组作者立刻会撞上三堵高墙：

1. **移动端模组加载器（LemonLoader 等）的局限**：
   - LemonLoader / MelonLoader-Android 在新版安卓系统（Android 11~15）收紧的内存保护策略（W^X、Scoped Storage）及特定 Unity 2019+ IL2CPP 构建上，经常引发严重崩溃甚至根本无法启动。
   - 近期虽然出现了在 PC 提前烤好 IL2CPP 代理绑定打进 APK 的**设备端修补方式**，但 .NET 运行时 + `Il2CppInterop` 双重加载带来的**真机卡顿、漫长加载、覆盖原版应用、2GB ZIP 限制报错**仍是结构性瓶颈。
2. **无 Root 环境与 `frida-server` 的不可行性**：
   - 绝大多数真机处于未 Root 的原厂状态（Verified Boot、Knox 保护等），无法在设备上拉起传统逆向方式所需的 `frida-server` 守护进程。
3. **正版存档丢失与签名不一致风险**：
   - Google Play 正版 (`com.prpr.musedash`) 设置了 `allowBackup=false`，若修改 APK 并重签名，因签名不一致只能**卸载原版后再安装**，所有存档和购买数据面临永久丢失的风险。

### 1.1 为什么 Frida Gadget 比 LemonLoader 现实得多？
在 PC 用惯了 MelonLoader 的模组作者到了安卓往往会习惯性先想到 LemonLoader，但只要考虑真机长期实际使用，**Frida Gadget 才是现实得多、可持续得多的选择。**

| 对比项 | LemonLoader + 预构建绑定 (C# DLL) | **Frida Gadget + TypeScript (`mod.js`)** |
| :--- | :--- | :--- |
| **优势** | 可复用部分现有 PC C# 代码 | **极致轻量（稳住 120fps）、原版应用共存 (`.mod`)、0.5 秒热重载** |
| **现实制约** | 沉重的双运行时（真机掉帧·启动慢）、需删原版与找独立 APK、2GB 限制、每次更新全量重编绑定 | 需用 TypeScript 重写 Hook（但与 C# 语法 80% 相似） |
| **实战结论** | 可用于实验或短期移植，但实际使用与维护成本过高 | **安卓 Unity IL2CPP 模组制作最现实的主力解法** |

---

## 2. 核心突破口：Frida Gadget (`libfrida-gadget.so`)

打破上述所有困局的关键钥匙，正是**通过 Frida Gadget 实现的应用内库内嵌 (In-App Injection) 技术**。

### 💡 工作原理
* Frida Gadget 不是外部调试器进程，而是作为**应用自身的原生共享库 (`.so`)** 运行。
* 应用启动时会自行把 Frida 运行时加载进内存，因此**完全不需要 Root 权限**，在安卓安全沙箱内合法地直接访问 Unity 与 IL2CPP 引擎内存。

---

## 3. 实战构建配方 (Implementation Blueprint)

### (1) smali 字节码入口点注入
在应用最早的入口 `UnityPlayerActivity.onCreate()` 顶部（annotation 紧后面）注入一行 Frida Gadget 加载指令：

```smali
# com/unity3d/player/UnityPlayerActivity.smali -> onCreate() 内部
const-string v0, "frida-gadget"
invoke-static {v0}, Ljava/lang/System;->loadLibrary(Ljava/lang/String;)V
```

### (2) Gadget 二进制与架构放置
* `lib/arm64-v8a/libfrida-gadget.so`（官方 Frida Release 中的 `frida-gadget-<version>-android-arm64.so`）
* `lib/arm64-v8a/libfrida-gadget.config.so`（配置文件，见下文第 4 节）
  * *技巧：安卓打包时必须命名为 `.config.so` 扩展名，才会归入原生库目录并被 `extractNativeLibs` 完整保留而不被漏掉。*

### (3) 保护正版的克隆打包 (Side-by-Side Clone)
为与正版应用和平共存，将 `AndroidManifest.xml` 中的核心标识符改为克隆版专用：
* 包名：`com.prpr.musedash` ➔ `com.prpr.musedash.mod`
* 所有 Provider 的 `android:authorities`：追加 `.mod` 后缀（防止安装时 Provider 冲突）
* 推送/SDK 权限、`taskAffinity`：做防冲突处理
* OBB 路径：复制到 `/sdcard/Android/obb/com.prpr.musedash.mod/`

---

## 4. “神之一手”：Gadget Script 模式 & 实时热重载

Frida Gadget 默认是 `listen` 模式，会卡住应用等待 PC 连上来调试。而面向分发与真机游玩，**`script` 模式**才是绝对首选。

### `libfrida-gadget.config.so` 配置：
```json
{
  "interaction": {
    "type": "script",
    "path": "/storage/emulated/0/Android/data/com.prpr.musedash.mod/files/mod.js",
    "on_change": "reload"
  }
}
```

### 该配置带来的革命性优势：
1. **0% PC / 终端依赖**：没有 USB 线和 PC，手机单独启动游戏时模组也会立即生效。
2. **实时热重载 (No-Recompile Modding)**：
   - 每次改代码都无需重新编译 APK (`apktool b`)、重签名、重安装 (`adb install`)。
   - 只需把 `mod.js` 单个文件覆盖到设备路径，Gadget 检测到文件变动 (`on_change: "reload"`) 后会**在游戏保持运行的状态下立即重新执行脚本！**
   - 可将谱面解析器、演出、判定数值调整等反馈周期缩短到几秒钟。

---

## 5. C# 模组作者的翅膀：接入 `frida-il2cpp-bridge`

若用原生 C++ 写二进制字节码 Hook（Dobby、Substrate 等），每次结构体偏移变动都要重新编译。但在 TypeScript 环境下使用 **`frida-il2cpp-bridge`**，就能像写 PC 的 Harmony 补丁或 C# 反射一样用高级 API 控制 IL2CPP 代码：

```typescript
// 拦截 C# 方法（例：将打击判定强制提升为 Perfect）
Il2Cpp.perform(() => {
    const GameTouchPlay = Il2Cpp.domain
        .assembly("Assembly-CSharp")
        .image.class("GameLogic.GameTouchPlay");

    GameTouchPlay.method("TouchResult").implementation = function (idx, isTouch, isLongPress) {
        const ret = this.method("TouchResult").invoke(idx, isTouch, isLongPress);
        // resultCode: Miss(1), Cool(2), Great(3) -> Perfect(4)
        return 4;
    };
});
```

* **摆脱对固定 RVA 的依赖**：动态查询 Il2Cpp 元数据表，面对小补丁和偏移波动更具韧性。
* **结构体/值类型处理**：ValueType（Color、Vector2 等）可通过 `alloc().unbox()` 在内存中安全构造和注入。

### 5.1 防止真机崩溃的 Frida 17 + IL2CPP 五大生存守则
1. **模块轮询 + `"free"` 线程解绑**：`Il2Cpp.perform` 默认的模块观察器在部分设备上会触发 `SIGABRT`，因此用 `setInterval` 轮询 `libil2cpp.so` 后再进入 `Il2Cpp.perform(..., "free")`。
2. **可能抛异常的方法用 `Interceptor.replace` + `keepCallback()`**：C# 异常一旦穿过 `Interceptor.attach` 栈帧就会立刻 `abort`。改用 `replace`，把回调引用存进模块全局数组（防 GC 回收）并用 `try/catch` 包裹。
3. **Frida 17 桥接与文件定位规范**：用 `import Java from "frida-java-bridge"` 替代全局 `Java`，`File.seek` 用 `File.SEEK_SET` 替代 `File.SEEK_CUR`。
4. **RVA 闸门 (`probe.ts`)**：直接使用 RVA 的 Hook 会在启动时核对关键方法地址，版本变化即自动拦截启用。
5. **UI 图层与存档清理**：新建 Unity UI 对象需指定 `UI(5)` 图层以便 `Camera_2D` 渲染，并在 `DataManager.Save` 前把虚拟曲键和最后选择清理回官方值，防止存档污染。

---

## 6. 突破 Scoped Storage (Android 11~15) 限制：原生脚本内嵌

在 Android 11+ 设备上，手机端 XAPK 安装器（SAI 等）无法直接向 `Android/data` 写文件。为此采用 **APK 内部库目录内嵌技术**：
* 将 `mod.js` 作为 `lib/arm64-v8a/libfrida-gadget.script.so` 放进 APK。
* 将 `libfrida-gadget.config.so` 的路径设为相对路径 `"libfrida-gadget.script.so"` (`on_change: "ignore"`)。
* 标签图标也打包为 `lib/arm64-v8a/libhwa_tag_icon.so` 一并分发。
* 效果：无需额外摆放外部文件，仅凭安装 XAPK 即可 100% 独立运行。**即使没有 USB 调试或 PC**，下载分发好的 XAPK 并用辅助应用（Muse Dash 模组助手）自带的 XAPK 安装器安装即可直接运行。

---

## 7. DLC 资源缓存的永久保存 (The Abandonware Engine)

当 Unity IL2CPP 游戏从官方 CDN 动态下载资源时，一旦停服所有 DLC 资源都会丢失。
* **解法**：将在设备上下载好的 `files/UnityCache` 与 `files/com.unity.addressables` 打包为 `patch.632...obb` tar 归档。
* **无人值守恢复 (`cacheRestore.ts`)**：脚本加载时 (`onCreate`) 由 JS 底层 tar 流解析器自动将资源恢复到 `files/` 路径。
* **防过期**：每次启动自动刷新 `__info` 时间戳，防止 Unity Cache 满 150 天未使用后被自动清理。

---

## 8. 跨进程曲目同步桥 (Assistant App IPC)

为了能在移动端脱离 PC 添加新自制曲目，与辅助应用（Muse Dash 模组助手）构建了 `ContentProvider` 桥接：
* 通过助手应用的 `SongProvider` 下载的 BMS/音乐/封面文件，在游戏启动时经由 Java IPC 安全高速地复制同步到 `files/hwa/`。
* 在不违反 Scoped Storage 安全策略的前提下建立完整的纯移动端自制曲注入生态。

---

## 9. 总结与结论

> **“如果在安卓 IL2CPP 模组制作中走不通 LemonLoader，正解就是 Frida Gadget 克隆包 (`com.prpr.musedash.mod`) + `script` 热重载模式 + `frida-il2cpp-bridge`。”**

该架构在未 Root 原厂设备上同时提供了：
1. 100% 保留正版存档，
2. 可独立运行的自制谱面引擎，
3. 实时热重载开发环境，
4. 堪比 C# Harmony 的高级 Hook 管线，
5. 官方停服后依然永久运转的离线保存 (Abandonware) 基础设施，

是目前最强的安卓 Unity 模组制作策略。
