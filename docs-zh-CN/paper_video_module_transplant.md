[한국어](../docs/paper_video_module_transplant.md) · [English](../docs-en/paper_video_module_transplant.md) · [日本語](../docs-ja/paper_video_module_transplant.md) · [简体中文](paper_video_module_transplant.md)

> 本文档为韩语原版的翻译。

# [技术论文] 剥离后的 Unity 视频模块 Android 移植：同版本引擎替换与无 C# 包装器驱动 VideoPlayer

- **作者：** 火平 (화영왕 / HwaYeongWang, Muse Dash Archive Project)
- **目标对象：** *Muse Dash* Android v6.8.0 (versionCode 632), Unity 2019.4.41f1 (changeset `fb553f8fdd6c`), IL2CPP, `arm64-v8a`
- **测试设备：** Galaxy S21 (SM-G991N), Android 15, Mali-G78, OpenGL ES 3.2 (`maxTextureSize = 16383`)
- **先导文档：** [非 Root 环境下 Unity IL2CPP 移动游戏 Mod 开发的范式转移](paper_frida_gadget_android_modding.md) (Frida Gadget 注入架构)
- **日期：** 2026年11月21日 (修订：2026年11月29日)

---

## 摘要 (Abstract)

PC 版自制谱面 Mod 使用 Unity `VideoPlayer` 将歌曲目录中的 `video.mp4` 渲染为背景（BGA，Cinema 模式）。然而 Android 版在构建时启用了引擎代码剥离（Strip Engine Code），导致视频模块从**托管代码层（`UnityEngine.VideoModule`）与原生引擎层（`libunity.so`）两层均被移除**。早期使用 Android `MediaPlayer` 绕过的实现因硬件加速被禁用及桥接兼容性问题从未成功播放过一帧；即使改为 `SurfaceView` 后，受限于游戏画面不透明 RGB565 缓冲区的约束，视频也只能半透明地覆盖在音符**上方**，严重破坏可读性。

本文提出并实证验证了一种将 Mono 游戏 BCL 移植（从其他游戏或运行时移植库的技术）思想扩展至 IL2CPP 移动环境的**双层引擎移植（Two-Layer Engine Transplant）**方案。由于 IL2CPP 采用 AOT 编译结构，无法注入新的 C# 类；但引擎二进制（`libunity.so`）可以替换为**同 Unity 版本、同 changeset 的未剥离官方运行时**。替换后的引擎每帧调用缺失的 C# 回调所引发的崩溃，通过在引擎托管代码调用入口（`scripting_method_invoke`）插入基于 Frida `CModule`（原生 C）的 NULL 守卫得以从源头阻断。随后，在没有 `VideoPlayer` C# 类的情况下，我们利用供体调试符号定位到的引擎内部函数直接创建原生组件，并通过仅填充 `m_CachedPtr` 的伪包装器（Fake Wrapper）经由 `il2cpp_resolve_icall` 直接驱动 23 个视频内部函数（icall）。视频输出连接至 `RenderTexture` 与 `Camera_2D` 最底层画布（`sortingOrder = -100`），将其置于所有精灵与音符后方的真正背景层。

真机验证结果表明，在 301.49 秒（1920×1080, 60fps, 10.16 Mbps）完整曲目全程中，相对 BGM 实现了**平均 8–9 ms、最大 29–41 ms 的音画误差且 0 次 Seek**。游戏线程同步开销按 0.1 秒周期计最高仅 0.2–1.1 ms，相比 `MediaPlayer` 游戏线程方案（平均 2.6 ms、最大 20 ms）大幅降低。在 Fever、暂停/恢复、失败/重开、退出、无视频自制曲、官方曲目等全生命周期场景下均验证无崩溃正常运作。

---

## 1. 问题定义与运行时诊断

### 1.1 双层剥离（Two-Layer Stripping）的现状

当 Unity Android IL2CPP 构建启用 `Strip Engine Code` 时，未使用的引擎子系统会同时从托管代码层与原生引擎层中被移除。将 *Muse Dash* v6.8.0 原版 `libunity.so` 与同版本官方未剥离运行时对比结果如下：

| 检查项目 | 游戏原版 `libunity.so` | 同版本官方运行时（供体） | 备注 |
| --- | --- | --- | --- |
| 磁盘文件大小 | 17,971,040 B | 23,354,000 B | +5,382,960 B（内存映射 24,465,408 B） |
| 版本与 changeset 字符串 | `2019.4.41f1 (fb553f8fdd6c)` | `2019.4.41f1 (fb553f8fdd6c)` | 完全一致 |
| 已注册 icall 名称数量 | 4,733 个 | 6,092 个 | 恢复 +1,359 个 |
| `UnityEngine.Video.VideoPlayer::…` | **0 个** | **82 个** | 视频子系统完整恢复 |
| 调试符号 (`libunity.sym.so`) | 无 (stripped) | **82,299 个** | 可精确定位内部 C++ 函数偏移 |

在托管代码（IL2CPP 元数据）侧，整个 `UnityEngine.VideoModule` 程序集也完全缺失。残留的仅有 `VideoPlayerProxy` 等少数符号和部分底层解码器（`AMediaExtractor`），因此在 C# API 层面调用 `VideoPlayer` 的路径被完全阻断。

### 1.2 Android 原生绕过方案（`MediaPlayer`）的失败与局限

在不修改引擎的前提下，使用 Android `MediaPlayer` 绕过的两次尝试均遭遇了致命局限：

1. **第一次尝试（`MediaPlayer` + `TextureView`）：** 在实机测量前曾被误以为可用，但实际上**从未播放过一次**。
   - Unity `Activity` 窗口禁用了硬件加速（`hwAccelerated = false`），挂载 `TextureView` 时出现 `A TextureView or a subclass can only be used with hardware acceleration enabled` 错误，未能创建表面（`SurfaceTexture`），导致 `prepareAsync` 根本未被调用。
   - Frida 17 移除了全局 `Java` 对象，需要显式导入 `frida-java-bridge`。
2. **第二次尝试（`MediaPlayer` + `SurfaceView` + `SurfaceControl.Transaction.setAlpha`）：** 播放本身得以成功，但遗留了两个结构性问题：
   - **可读性崩溃（Z-Order 倒置）：** 由于 Unity 画面是不透明的 `SurfaceView`，无法将视频置于其后方，只能通过 `setZOrderMediaOverlay(true)` 叠放在上方。又因关闭硬件加速的窗口中 `View.setAlpha` 同样无效，只能通过 `SurfaceControl.Transaction.setAlpha(0.5)` 强制设置合成器图层透明度。结果视频半透明地遮盖在音符与判定线上方，造成了与 PC 版（背景四边形）截然不同的游玩体验。
   - **Binder IPC 开销：** `getCurrentPosition` 与 `setPlaybackParams` 属于向 Android 媒体服务发起的 Binder IPC，在游戏线程每 0.1 秒调用一次时会引发**平均 2.6 ms、最高 20 ms** 的帧时间尖峰。即使将其拆离至脚本线程 `setInterval`，除游戏线程仍残留 0.3–1.7 ms 外，脚本线程侧还会存在 4–6 ms（最高 28–85 ms）延迟及视频开始瞬间的 129 ms 卡顿。

### 1.3 运行时图形环境诊断（`bgaProbe.ts`）

为确认“将 Unity 背景挖空透明并在下方铺设 Android 视频”的替代方案是否可行，我们在进入战斗的首帧直接对渲染线程的 `eglSwapBuffers` 及 Unity/Android 状态进行了插桩测量（`48_bga_probe_mod.log`, `50_video_bga_mod.log`）。

| 诊断领域 | 实测项目 | 实测值 | 设计含义 |
| --- | --- | --- | --- |
| **EGL / 画面缓冲** | `configId = 7` | **RGB565 (R5 G6 B5, Alpha 0 bit)**, Depth 24, Stencil 8, MSAA 0, `nativeVisualId = 4` | 帧缓冲没有 Alpha 通道，从根本上无法挖空透明区域 |
| **Android 窗口** | `UnityPlayer` / `SurfaceView` | `hwAccelerated = false`, `isWindowTranslucent = false`, `requestedFormat = 4 (RGB_565)`, 2400×1080 | `TextureView` 不可用，`View.setAlpha` 无效 |
| **图形 / 纹理** | OpenGL ES / `Texture2D` | OpenGL ES 3.2、多线程渲染、`CreateExternalTexture = true`, `GetNativeTexturePtr = false` | 外部 GL 纹理指针提取路径受限 |
| **着色器留存情况** | 内置着色器查询 | 存在：`Sprites/Default`, `UI/Default`, `Hidden/BlitCopy`, `Spine/Skeleton` / 缺失：`Unlit/Texture`, `Unlit/Transparent` | 适合改用基于 `UI/Default` 的 `RawImage` 替代 `Unlit/Texture` 四边形 |
| **场景相机与排序** | `Camera_2D` / `Camera_3D` | `Camera_2D` (depth -1, 正交, SolidColor), `Camera_3D` (depth 0, DepthOnly, Layer 18) | 在 `Camera_2D` 内以 `sortingOrder < -70` 放置即可退居所有 2D/3D 元素后方 |
| **背景与对象排序** | `SceneObjectController` | 背景 `scene_XX`：-70~-27（332 个渲染器）/ 音符：-15~-14 / Boss：-5 | 画布 `sortingOrder = -100` 即可确保最底层完整背景 |

### 1.4 三种方案综合对比

| 对比项目 | ① MediaPlayer + TextureView | ② MediaPlayer + SurfaceView（覆盖层） | ③ 引擎替换 + Wrapperless VideoPlayer（本文） |
| --- | --- | --- | --- |
| 能否播放 | 否（HW 加速关闭 + Frida 17） | 可 | **可** |
| 画面层级（Z-Order） | — | 半透明覆盖在游戏**上方**（遮挡音符） | 位于游戏**后方**的完整背景层（`sortingOrder -100`） |
| 同步游戏线程开销 | — | 平均 2.6 ms、最大 20 ms（拆分线程后 0.3–1.7 ms） | **最大 0.2–1.1 ms**（纯原生 icall，无 Binder） |
| 平均 / 最大音画误差 | — | 7–11 ms / 15–25 ms（初始 303 ms） | **8–9 ms / 29–41 ms**（初始 143–177 ms，0 次 Seek） |
| APK 二进制修改 | 无需 | 无需 | 替换 1 个 `libunity.so`（+1.9 MB） |

---

## 2. 核心原理：IL2CPP 中的双层引擎移植

Mono 游戏的 BCL 移植之所以成立，是因为 JIT/解释器可在运行时加载新的 `.dll`。而 IL2CPP 游戏将全部 C# 逻辑静态编译进 `libil2cpp.so`，无法追加新的托管类。但只要将 Unity 运行时边界拆分为两层，解法便豁然开朗：

1. **原生引擎层（`libunity.so`）：** Unity 会为每个引擎版本与 changeset 预先构建通用二进制，剥离仅仅是从该二进制中移除未使用模块并重新链接。因此**同版本、同 changeset 的未剥离官方 `libunity.so`** 可与游戏的 `libil2cpp.so` ABI 无缝对接。
2. **托管代码层（`libil2cpp.so`）：** `VideoPlayer` C# 类永久缺失。因此不去尝试恢复 C# 类，而是**通过引擎 C++ 内部函数直接创建原生组件，再借助仅注入 `m_CachedPtr` 的伪包装器直接调用 icall**。

```mermaid
flowchart LR
    subgraph Managed["托管代码层 (libil2cpp.so - 保持原版)"]
        GameCS["游戏 C# 逻辑\n(缺失 VideoModule)"]
        FakeWrap["伪包装器\nUnityEngine.Behaviour.alloc\nm_CachedPtr = NativeComp*"]
        Resolve["il2cpp_resolve_icall"]
    end

    subgraph GuardLayer["Frida Gadget (mod.js)"]
        CMod["CModule NULL 守卫\nInterceptor.replaceFast"]
        SyncCtrl["videoBga.ts\n100ms 比例同步控制"]
    end

    subgraph Native["原生引擎层 (供体 libunity.so - 未剥离)"]
        Invoke["scripting_method_invoke\n(+0x5dc8c0)"]
        NavMesh["NavMeshManager::Update\n(调用缺失的 C# 回调)"]
        Factory["FindTypeByName (+0x41a274)\nAddComponentUnchecked (+0x5039ec)"]
        VP["原生 VideoPlayer\n(恢复 82 个 icall)"]
        RT["RenderTexture\n(1920x1080)"]
    end

    NavMesh -->|"MethodInfo* == NULL"| CMod
    CMod -->|"若为 NULL 则返回 0\n(每秒拦截 ~118 次)"| NavMesh
    CMod -->|"放行正常方法"| Invoke
    Invoke --> GameCS

    SyncCtrl -->|"1. 创建原生组件"| Factory
    Factory -->|"NativeComp*"| FakeWrap
    SyncCtrl -->|"2. 解析 23 个 icall 地址"| Resolve
    Resolve --> VP
    FakeWrap -->|"3. 传入 self(m_CachedPtr)"| VP
    VP -->|"帧解码输出"| RT
```

### 2.1 获取供体（Donor）引擎与兼容性验证

从 Unity 官方分发服务器中提取同版本 Android Target Support 安装包里的未剥离运行时：

- **分发 URL：** `https://download.unity3d.com/download_unity/fb553f8fdd6c/TargetSupportInstaller/UnitySetup-Android-Support-for-Editor-2019.4.41f1.exe`
- **完整性与签名：** 351,922,256 B，验证 Authenticode 签名 `'Unity Technologies SF'` 有效
- **提取方式：** 不安装，直接解压提取（Bandizip）
- **供体引擎：** `Variations/il2cpp/Release/Libs/arm64-v8a/libunity.so`（23,354,000 B，SHA-256 `50268324…`）
- **调试符号：** `Variations/il2cpp/Release/Symbols/arm64-v8a/libunity.sym.so`（82,299 个符号）

通过以下三项对 ABI 兼容性进行了交叉验证：
1. 二进制内的版本字符串与 changeset（`2019.4.41f1 (fb553f8fdd6c)`）与原版完全一致。
2. 同目录附带的 `libmain.so` 与游戏 APK 内部的 `libmain.so` **逐字节完全相同**。
3. 通过附带的 `libunity.sym.so` 可确认未剥离 C++ 内部符号的精确偏移与签名。

### 2.2 APK 重打包（`swap_libunity_apk.py`）

`swap_libunity_apk.py` 仅将现有 Frida Gadget 克隆 APK 中的 `lib/arm64-v8a/libunity.so` 条目替换为供体文件。在此过程中会原样保留原有 `ZipInfo` 元数据（尤其是 `resources.arsc` 的无压缩存储及对齐属性），仅移除 `META-INF/` 签名文件后使用同一测试密钥通过 `uber-apk-signer` 重新签名。由于签名密钥保持不变，使用 `adb install -r` 覆盖安装时可完整保留原有存档与下载缓存。最终 APK 大小为 100,321,614 B（较原克隆版约 +1.9 MB）。

---

## 3. 启动稳定性：CModule NULL 守卫与双重完整性校验

### 3.1 启动崩溃根因分析

替换为未剥离 `libunity.so` 后立即运行应用，在 `UnityMain` 线程进入首帧后随即触发 `SIGSEGV (fault addr 0x4a)`。利用供体符号（`libunity.sym.so`）还原调用栈如下：

```text
nativeRender → UnityPlayerLoop → PlayerLoop → NavMeshManager::Update
  → ScriptingInvocation::Invoke → scripting_method_invoke → (libil2cpp) NULL + 0x4a
```

未剥离引擎启用了所有内置模块，因此每帧都会调用 AI（`NavMesh`）模块的 C# 回调。但游戏的 `libil2cpp.so` 已剥离 AI 模块的 C# 方法，导致传入的 `ScriptingMethodPtr`（`MethodInfo*`）为 `NULL`。`0x4a` 正是 IL2CPP v24 `MethodInfo` 结构体中 `parameters_count` 字段的偏移量，解引用 `NULL` 指针从而立即崩溃。

### 3.2 原生 CModule NULL 守卫实现

该问题只需在引擎调用托管代码的唯一关口 `scripting_method_invoke`（`libunity+0x5dc8c0`）处拦截，当 `method == NULL` 时直接返回 `0` 即可解决。

核心在于**实现层级的选择**。实测结果（`49_engine_swap_mod.log`）显示，该函数在正常运行期间每帧也会被调用数次，仅因 NULL 被拦截的调用就高达**每 10 秒 1,181–1,186 次（每秒约 118.2 次，累计 20,432 次）**，且调用方无一例外均为单一点位 `libunity+0x5e0b74`（`ScriptingInvocation::Invoke`）。若挂载常规 Frida JS `Interceptor.attach`，每秒将产生数百至数千次 QuickJS/V8 上下文切换与锁竞争；因此 [engineSwap.ts](../mod/src/engineSwap.ts) 采用 **Frida `CModule`（ARM64 机器码编译）+ `Interceptor.replaceFast`**，将开销降至纳秒级。

```c
typedef void * (*InvokeFn) (void * method, void * obj, void * args, void * exc, int convert);
extern void * orig_slot;            /* Interceptor.replaceFast 返回的跳板 */
extern int skipped;                 /* 由 JS Memory.alloc(4) 分配的可写内存 */
extern void * last_skipped_caller;  /* 由 JS Memory.alloc(8) 分配的调用方记录槽 */

void * guard (void * method, void * obj, void * args, void * exc, int convert)
{
  if (method == 0 || orig_slot == 0)
  {
    skipped++;
    last_skipped_caller = __builtin_return_address (0);
    return 0;
  }
  return ((InvokeFn) orig_slot) (method, obj, args, exc, convert);
}
```

> **实现陷阱（TinyCC 内存保护）：** 早期实现中若在 `CModule` 内部声明全局变量 `int skipped = 0;`，在执行 `skipped++` 时会触发 `SIGSEGV`（pc `<anonymous>+0x80`，fault 位于同一页 `+0x110`）。原因在于 Frida 内置的 TinyCC 会将静态/全局数据与代码放置在同一只读可执行（`r-x`）页面上。所有可写状态必须由 JS 侧通过 `Memory.alloc` 分配，再经 `extern` 符号映射注入。

### 3.3 双重完整性安全屏障（Safety Invariant）

硬编码偏移在其他构建或原版 APK 上可能引发误补丁或崩溃。为彻底杜绝该隐患，`engineSwap.ts` 与 `videoBga.ts` 仅在**文件大小校验（`23,354,000 B`）**与**目标地址前 16 字节 ARM64 序言指纹比对**均通过时才会启用：

| 符号名称 | 偏移 (`libunity.so`) | 校验序言（16 字节，ARM64） | 用途 |
| --- | --- | --- | --- |
| `scripting_method_invoke` | `0x5dc8c0` | `ff4301d1f80b00f9f75b02a9f55303a9` | NULL 方法调用守卫 |
| `Unity::Type::FindTypeByName` | `0x41a274` | `c89000f0086d44f93f040071e2179f1a` | 查询 `"VideoPlayer"` 原生类型 |
| `AddComponentUnchecked` | `0x5039ec` | `f60f1df8f55301a9f37b02a9f30303aa` | 向隔离 GameObject 挂载组件 |

在原版（已剥离）APK 中运行时，仅会记录 `engine-swap {full: false}` 与 `vbga-off {reason: "stripped engine"}` 并安全禁用自身，完全不干扰现有功能。

---

## 4. 无 C# 包装器创建与管理 VideoPlayer 生命周期

### 4.1 直接创建原生组件

由于托管代码中不存在 `UnityEngine.Video.VideoPlayer` 类型，`GameObject.AddComponent(typeof(VideoPlayer))` 无法调用。取而代之的是在 [videoBga.ts](../mod/src/videoBga.ts#L143-L148) 中通过 `NativeFunction` 直接调用经供体符号确认的两个引擎内部函数：

1. 调用 `Unity::Type::FindTypeByName("VideoPlayer", 0)`（`+0x41a274`）获取原生 `Unity::Type*` 指针。
2. 提取通过 C# 新建的 `GameObject("hwa_bga")` 的 `m_CachedPtr`（原生 `GameObject&`）。
3. 调用 `AddComponentUnchecked(nativeGo, type, NULL, NULL)`（`+0x5039ec`）。经反汇编验证，第 3 个参数（`ScriptingClassPtr`, `x2`）与第 4 个参数（`core::string* error`, `x20`）在函数入口处均会执行 `cbz` 判空，因此均传入 `NULL` 亦可安全返回原生 `VideoPlayer` 组件指针。

> **隔离原则：** 创建出的 `VideoPlayer` 挂载于游戏代码绝不会调用 `GetComponents` 遍历的专用 `GameObject("hwa_bga")` 上。若游戏脚本枚举该对象的组件，引擎会尝试反向构建缺失的 `VideoPlayer` C# 包装器，从而引发异常或崩溃。

### 4.2 伪包装器（Fake Wrapper）与内存生命周期协议

在 IL2CPP 环境下，Unity 内部函数（icall）不会在运行时校验第一个参数 `self`（`Il2CppObject*`）的实际 C# 类型，而仅读取 `UnityEngine.Object` 基类的 `m_CachedPtr` 字段以访问对应的原生 C++ 对象。

利用这一特性，[videoBga.ts](../mod/src/videoBga.ts#L150-L152) 按以下 3 个阶段管理伪包装器的生命周期：

1. **分配：** 通过 `UnityEngine.Behaviour.alloc()` 分配不调用构造函数的空托管对象，并将原生 `VideoPlayer` 指针写入其 `m_CachedPtr` 字段。
2. **GC 固定：** 通过 `wrapper.ref(true)` 持有强 GC 句柄，防止战斗期间垃圾回收器回收或移动伪包装器。
3. **两阶段安全释放（`release()`）：** 战斗结束（`End`/`Exit`）或进入新战斗时先调用 `Stop` icall，**先将 `m_CachedPtr = NULL` 清零，随后再调用 `handle.free()` 释放 GC 句柄**。由此杜绝 Finalizer 或残留引用对已销毁原生组件进行二次释放或悬空指针访问的风险。

### 4.3 `il2cpp_resolve_icall` 直接绑定（23 个函数）

利用 `libil2cpp.so` 导出的 `il2cpp_resolve_icall`，仅解析一次以下 23 个 icall 地址并缓存为 `NativeFunction`：

| 分类 | 已绑定的 `UnityEngine.Video.VideoPlayer::*` icall |
| --- | --- |
| **视频源与输出配置（10 个）** | `set_source` (URL=1), `set_url`, `set_renderMode` (RenderTexture=2), `set_targetTexture`, `set_aspectRatio` (Stretch=5), `set_audioOutputMode` (None=0), `set_playOnAwake`, `set_isLooping`, `set_skipOnDrop`, `set_waitForFirstFrame` |
| **播放控制（6 个）** | `Prepare`, `Play`, `Pause`, `Stop`, `set_time`, `set_playbackSpeed` |
| **状态与元数据查询（7 个）** | `get_isPrepared`, `get_isPlaying`, `get_time`, `get_length`, `get_frame`, `get_width`, `get_height` |

---

## 5. 渲染管线、宽高比校正及背景/Fever 处理

### 5.1 渲染路径探索结果

| 尝试的渲染方式 | 真机结果与失败原因 |
| --- | --- |
| `renderMode = CameraFarPlane` + `targetCamera = Camera_2D` | 视频可输出，但会遮盖音符、分数与血条。游戏 2D 精灵未开启 Z-Write，导致远裁剪面通过深度测试（仅 `Camera_3D` 绘制的角色保留在上方）。 |
| 视频专用相机（`depth = -2`）+ `Camera_2D`（`clearFlags = Depth`） | `get_frame` 正常递增，但画面仅显示纯色（`cullingMask` 设为 0 或 31 号图层均如此）。 |
| **`renderMode = RenderTexture` → `Camera_2D` 最底层画布 `RawImage`** | **完美运行。** 位于所有 2D 精灵、音符、Boss、UI 与 3D 角色后方的背景层。 |

### 5.2 最终渲染 Z-Order 层级结构

```mermaid
flowchart TD
    subgraph Cam2D["Camera_2D (depth = -1, Orthographic, Clear: SolidColor)"]
        L1["1. hwa_bga_canvas (ScreenSpaceCamera, sortingOrder = -100, planeDistance = 90)\n全屏 RawImage <- RenderTexture (1920x1080)"]
        L2["2. 原背景 scene_XX (sortingOrder -70 ~ -27, 332 个渲染器)\nReady-Go 阶段通过 localScale = (0,0,0) 隐藏"]
        L3["3. Fever 背景 FeverEffectManager.m_Background (bg_S)\n在 Fever 进入 Postfix 中 SetActive(false)"]
        L4["4. 音符、障碍物、判定线 (sortingOrder -15 ~ -14)"]
        L5["5. Boss Spine 网格 (sortingOrder -5)"]
        L6["6. Fever 粒子、分数、连击、血条 UI"]
        L1 --> L2 --> L3 --> L4 --> L5 --> L6
    end

    subgraph Cam3D["Camera_3D (depth = 0, Clear: DepthOnly, Layer 18)"]
        C1["7. 玩家角色与精灵"]
    end

    L6 --> C1
```

### 5.3 Fit-Outside 宽高比校正（UV 裁剪公式）

为在无黑边（Letterbox）的情况下填满移动设备（2400×1080, $20:9$）与标准 BGA 视频（1920×1080, $16:9$）的宽高比差异，`RenderTexture` 本身按视频原生分辨率（$W_v \times H_v$）创建，并通过 `RawImage.uvRect` 以中心为基准裁剪超出轴（[videoBga.ts](../mod/src/videoBga.ts#L202-L212)）。

设屏幕宽高比 $r_s = W_s / H_s$，视频宽高比 $r_v = W_v / H_v$，则 UV 矩形 $[u_0, v_0, u_w, v_h]$ 按下式确定：

$$[u_0, v_0, u_w, v_h] = \begin{cases} \left[0,\; \dfrac{1 - r_v/r_s}{2},\; 1,\; \dfrac{r_v}{r_s}\right] & \text{if } r_s > r_v \text{ (宽屏：上下裁剪)} \\[10pt] \left[\dfrac{1 - r_s/r_v}{2},\; 0,\; \dfrac{r_s}{r_v},\; 1\right] & \text{if } r_s \le r_v \text{ (竖屏：左右裁剪)} \end{cases}$$

在 Galaxy S21（$r_s = 20/9$）上播放 16:9 视频（$r_v = 16/9$）时，$r_v/r_s = 0.8$，按 $[0, 0.1, 1, 0.8]$ 上下各均匀裁剪 10%，真机日志记录 `uv: [0, 0.1, 1, 0.8]` 予以证实。

### 5.4 背景隐藏时机优化与 Fever 背景冲突解决

1. **背景隐藏开销与时机优化：** 在 `Prepare` 完成时刻（进入战斗后 1.2–1.9 秒，即**音乐开始前约 4.6 秒的 Ready–Go 阶段**）预先完成 `RenderTexture` 绑定（5–9 ms）与原背景 `scene_XX` 隐藏。
   - 早期采用 `SetActive(false)` 会级联触发 `scene_04` 下 332 个渲染器的 `OnDisable` 回调，耗时高达 **614 ms**，若在音乐开始后执行会导致首拍卡顿。
   - 改为设置根 Transform 的 `localScale = (0, 0, 0)` 并在音乐开始前（`musicStarted: false`）执行后，耗时降至 **295–582 ms**（4 次实测：295 / 568 / 571 / 582 ms），判定区间卡顿降为 0 次。
2. **解决 Fever 背景冲突：** Fever 触发时，`FeverEffectManager` 会激活自身背景对象 `m_Background`（`bg_S`，字段偏移 `0x28`）并遮挡视频。在 `ActivateFever`, `InvokeNormalFever`, `InvokeBadAppleFever` 三个方法的 `onLeave` 中，仅当视频正在显示（`st.shown`）时执行 `m_Background.SetActive(false)`。实测在 `InvokeNormalFever` 中以 `wasActive: true → false` 立即拦截成功，同时保留了 Fever 粒子、文字、反色演出及无视频曲目的默认 Fever 背景。

---

## 6. 音画同步控制模型与状态机

遵循与 PC Mod（`HwaSyncManager`）相同的主时钟原则。由于视频与歌曲音频基于同一时间轴制作，基准时钟采用 `AudioManager.get_bgm().get_time()` 而非游戏帧计时器。

### 6.1 生命周期状态机

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Preparing : "检测到 SceneObjectController\ncreate() + Prepare()"
    Preparing --> Ready : "get_isPrepared() == true\n绑定 RenderTexture + 隐藏 scene_XX"
    Ready --> Playing : "越过 FixedOffset && bgm.isPlaying\nset_time(expected) + Play()"
    Playing --> Paused : "bgm.isPlaying == false\n(暂停 / 失败 / 切后台)\nPause()"
    Paused --> Playing : "bgm.isPlaying == true\nset_time(expected) + Play()\n冷却 2s"
    Playing --> Playing : "100ms 周期误差校正\n(Deadband / 比例调速 / Hard Seek)"
    Preparing --> Released : "End / Exit / NewBattle"
    Ready --> Released : "End / Exit / NewBattle"
    Playing --> Released : "End / Exit / NewBattle"
    Paused --> Released : "End / Exit / NewBattle"
    Released --> [*] : "Stop() -> m_CachedPtr=NULL -> handle.free()"
```

### 6.2 比例速率控制律（Proportional Rate Control）

在战斗帧钩子（`UnityGameManager.LoopUpdate`）内以 $T_s = 100\text{ ms}$ 为周期比较 BGM 播放时间 $t_{\text{bgm}}$ 与视频时间 $t_{\text{video}}$。当视频长度 $L > 0.5\text{ s}$ 时，为避免循环边界跳变，预期时间与环绕误差 $\Delta t$ 定义如下：

$$t_{\text{expected}} = t_{\text{bgm}} \bmod L, \qquad \Delta t = \mathrm{wrap}_L(t_{\text{video}} - t_{\text{expected}}) \in \left[-\frac{L}{2},\; \frac{L}{2}\right]$$

在开始或 Seek 后经过 2 秒冷却期（`SEEK_COOLDOWN_MS = 2000`），应用以下三段式控制律（[videoBga.ts](../mod/src/videoBga.ts#L341-L357)）：

$$\text{Action}(\Delta t) = \begin{cases} \text{Hard Seek: } t_{\text{video}} \leftarrow t_{\text{expected}},\; v \leftarrow 1.0,\; \text{cooldown} \leftarrow 2\text{ s} & \text{if } |\Delta t| > 0.5\text{ s} \\ \text{Rate Adjust: } v_{\text{target}} = 1.0 - \mathrm{clip}(\Delta t,\; -0.15,\; 0.15) & \text{if } 0.02\text{ s} < |\Delta t| \le 0.5\text{ s} \\ \text{Deadband: } v_{\text{target}} = 1.0 & \text{if } |\Delta t| \le 0.02\text{ s} \end{cases}$$

同时引入速率变更滞回 $|v_{\text{target}} - v_{\text{curr}}| > 0.005$，抑制微小抖动引发的无谓 `set_playbackSpeed` 调用。BGM 查询（`get_time`, `get_isPlaying`）同样每局战斗仅缓存一次 `NativeFunction`，消除了 IL2CPP 桥接开销。

---

## 7. 真机验证与定量评估

### 7.1 实验条件

- **测试曲目：** *il vento d'oro*（自定义场景 4，音频 301.487 秒）
- **测试视频：** `video.mp4` — 1920×1080, 60fps, 10.16 Mbps（`10,159,235 bps`），18,089 帧，301.49 秒（`durationMs = 301504`）
- **测量日志：** `50_video_bga_mod.log`（完播时间序列），`52_video_bga_cases_mod.log`（边界场景）

### 7.2 300 秒全区段音画误差与游戏线程开销时间序列

从曲目开始至结束，按每 30 秒一个窗口共 10 个窗口（总计 300 秒）记录到的全部 `vbga-drift` 实测数据如下：

| 区间 | 经过时间 | 平均误差 (`avgMs`) | 最大误差 (`maxMs`) | Hard Seek 次数 | 游戏线程最大开销 (`costMaxUs`) |
| --- | --- | --- | --- | --- | --- |
| 1 | 0–30 s | 14 ms | 171 ms | 0 | 304 µs (0.30 ms) |
| 2 | 30–60 s | 8 ms | 29 ms | 0 | 208 µs (0.21 ms) |
| 3 | 60–90 s | 9 ms | 34 ms | 0 | 277 µs (0.28 ms) |
| 4 | 90–120 s | 8 ms | 41 ms | 0 | 661 µs (0.66 ms) |
| 5 | 120–150 s | 8 ms | 35 ms | 0 | 205 µs (0.21 ms) |
| 6 | 150–180 s | 8 ms | 31 ms | 0 | 214 µs (0.21 ms) |
| 7 | 180–210 s | 8 ms | 37 ms | 0 | 307 µs (0.31 ms) |
| 8 | 210–240 s | 9 ms | 41 ms | 0 | 1,082 µs (1.08 ms) |
| 9 | 240–270 s | 8 ms | 31 ms | 0 | 243 µs (0.24 ms) |
| 10 | 270–300 s | 8 ms | 37 ms | 0 | 261 µs (0.26 ms) |

```mermaid
xychart-beta
    title "300秒全曲各区段音画同步误差 (ms)"
    x-axis ["30s", "60s", "90s", "120s", "150s", "180s", "210s", "240s", "270s", "300s"]
    y-axis "误差 (ms)" 0 --> 180
    bar [171, 29, 34, 41, 35, 31, 37, 41, 31, 37]
    line [14, 8, 9, 8, 8, 8, 8, 9, 8, 8]
```

- **初始收敛特性：** 首个 30 秒窗口的最大误差（143–177 ms）发生在解码器输出首个关键帧后（0.1 秒时 `frame: -1` → 2.1 秒时 `frame: 125` 误差 167 ms），无需 Hard Seek 仅靠比例调速即在 4 秒内收敛至 6 ms 水平（`4.250 s` vs `4.256 s`）。
- **稳态稳定性：** 30 秒后的全部 9 个区段中，平均误差保持在 **8–9 ms**，最大误差 **29–41 ms**，Seek **0 次**，游戏线程开销多数维持在 **0.2–0.3 ms**（最大 1.08 ms）。

### 7.3 生命周期与边界场景验证

| 验证场景 | 观测日志与画面证据 | 结果 |
| --- | --- | --- |
| **触发 Fever** | `vbga-fever-bg {where: "InvokeNormalFever", wasActive: true, name: "bg_S"}`, `51_video_bga_fever.png` | 仅禁用 Fever 背景，视频与粒子正常共存 |
| **无操作导致失败** | `vbga-paused {bgmTime: 28.416}` | 视频随 BGM 停止同步暂停 |
| **失败 → 从头重来** | `vbga-stopped {why: "exit"}` → `vbga-created` → `vbga-started`（误差 10 ms） | 完整清理后以新实例干净重启 |
| **切后台 → 暂停 → 恢复** | `vbga-paused {bgmTime: 99.936}` → `vbga-resumed {bgmTime: 100.057}`, `52_video_bga_pause/resumed.png` | 返回后从同一时间戳立即续播 |
| **暂停 → 退出** | `vbga-paused {bgmTime: 126.585}` → `vbga-stopped {why: "exit"}` | 无泄漏清理并返回选曲界面 |
| **无视频自制曲（*neon*）** | `vbga-*` 日志 0 条，`52_no_video_song_neon.png` | 未创建 VideoPlayer，正常显示原背景 |
| **官方曲目（*Replay*）** | `vbga-*` 日志 0 条，`52_official_song_replay.png` | 未创建 VideoPlayer，原背景与血条 UI 正常 |
| **胜利横幅阶段** | `record-skip` 2.9 秒后 `vbga-stopped {why: "end"}` | 持续流畅播放至胜利横幅结束（295 秒后黑屏为原视频自身亮度：ffmpeg `signalstats` YAVG 145 → 15） |

全部场景崩溃次数均为 0。

---

## 8. 与现有技术对比、有效性威胁及泛化能力

### 8.1 与现有 Mod 技术的定位对比

| 方案 | 适用对象 | 优点 | 在本问题中的局限 |
| --- | --- | --- | --- |
| **Mono BCL 移植** | Unity Mono | 通过新增托管 DLL 完整恢复类 | 无法向 IL2CPP AOT 二进制注入托管 DLL |
| **Android IL2CPP 加载器（LemonLoader 等）** | Unity IL2CPP | 兼容 C# Mod 生态 | 在目标设备/APK 组合下无法运行，且无法恢复被剥离的原生引擎模块 |
| **Android 原生覆盖层** | 所有 Android 应用 | 无需修改 APK 引擎 | 无法置于不透明 RGB565 游戏画面后方，Binder IPC 开销大 |
| **双层引擎移植（本文）** | Unity IL2CPP | 原生模块完整恢复、零 Binder 开销、精确 Z-Order | 需要同版本供体引擎，存在引擎替换后 APK 的分发限制 |

### 8.2 有效性威胁（Threats to Validity）与遗留局限

1. **单一设备 / SoC 偏差：** 真机验证仅在 Galaxy S21（Mali-G78, Android 15, OpenGL ES 3.2）单台设备上完成。在 Adreno GPU、Vulkan 后端或较旧的 Android MediaCodec 实现上，`Prepare` 延迟或 `set_playbackSpeed` 响应特性可能有所不同。
2. **RGB565 色彩量化：** 由于游戏窗口帧缓冲为 16 位 RGB565，视频在暗部渐变处会出现轻微色彩断层（Color Banding）。除非修改 EGL 配置本身，否则该硬件约束将一直存在。
3. **Ready–Go 阶段单帧隐藏背景卡顿：** 改用 `localScale = 0` 后，隐藏 `scene_04` 仍需 295–582 ms（在音乐开始前执行，不影响判定）。未来可考虑将 `scene_XX` 移至独立隐藏图层或控制 `Camera_2D.cullingMask`，以实现 $O(1)$ 级缩减。
4. **引擎替换前提与分发模型：** 单独分发公开脚本（`mod.js`）时，会检测到原版 APK 的已剥离引擎并自动禁用该功能。由于供体 `libunity.so` 属于 Unity 官方运行时二进制文件，无法在公开仓库直接再分发。公开发布时需采用**客户端自动修补器（Client-Side Patcher）**模型：由安装脚本在用户 PC 上从 Unity 官方 URL 直接下载安装包、校验签名后再通过 `swap_libunity_apk.py` 本地修补。
5. **未测试路径与观测到的警告：** 自动演示模式下游戏内暂停按钮处于隐藏状态，因此未能直接点击触控暂停路径（其共享同一 BGM 暂停标志）。此外，替换引擎启动时在 logcat 中观测到 1 次 `GLSL link error: The number of vertex shader storage blocks (1) is greater than the maximum number allowed (0)` 警告，但未出现渲染异常或崩溃。

### 8.3 向其他 Unity 版本及剥离模块的泛化检查清单

本文确立的框架不仅适用于视频模块，同样适用于被剥离的 AI、物理扩展、音频滤镜等其他 Unity 原生模块。移植所需的五大核心要素如下：

1. **同版本、同 changeset 的供体引擎：** 从官方 TargetSupportInstaller 提取，并通过 `libmain.so` 逐字节一致校验 ABI 兼容性。
2. **供体调试符号（`libunity.sym.so`）：** 获取 `scripting_method_invoke`, `Unity::Type::FindTypeByName`, `AddComponentUnchecked` 的偏移及 16 字节序言指纹。
3. **原生 NULL 方法守卫：** 使用 `CModule` + `Interceptor.replaceFast` 拦截不存在的 C# 回调调用（可写状态务必由 JS `Memory.alloc` 从外部注入）。
4. **隔离 GameObject + 伪包装器：** 向 `Behaviour.alloc()` 注入 `m_CachedPtr`，用 `ref(true)` 固定，销毁时先执行 `m_CachedPtr = NULL`。
5. **icall 直接绑定：** 通过 `il2cpp_resolve_icall` 仅按需解析并调用所需引擎 API。

---

## 9. 结论

IL2CPP 移动游戏中被剥离的 Unity 模块并非永久不可恢复，而是**被划分为原生引擎层与托管代码层并被截断的功能**。引擎层可借助同版本、同 changeset 的官方未剥离运行时复原，而托管代码层的空缺则可通过原生 NULL 回调守卫、基于 `m_CachedPtr` 的伪包装器以及 icall 直接调用来绕过。

将该方法应用于 *Muse Dash* Android v6.8.0 后，彻底消除了此前 `MediaPlayer` 覆盖方案的 Z-Order 倒置与 Binder 延迟问题，实现了与 PC 版一致的背景视频（BGA）以及**平均 8–9 ms 误差、0 次 Seek、游戏线程峰值 0.2–1.1 ms** 的稳定同步表现。

---

## 附录 A. 复现步骤

1. 从 Unity 官方服务器下载 `UnitySetup-Android-Support-for-Editor-2019.4.41f1.exe`，核验 Authenticode 签名并免安装直接解压。
2. 使用 `swap_libunity_apk.py` 将克隆 APK 中的 `lib/arm64-v8a/libunity.so` 替换为供体 `Variations/il2cpp/Release/Libs/arm64-v8a/libunity.so`，并用同一测试密钥重新签名。
3. 将 [engineSwap.ts](../mod/src/engineSwap.ts)（NULL 守卫）与 [videoBga.ts](../mod/src/videoBga.ts)（VideoPlayer 驱动）纳入 `mod.js` 构建。NULL 守卫必须在首帧进入前（紧接 `il2cpp-ready` 之后）完成安装。
4. 在曲目目录放入 `video.mp4`，开启 Cinema 选项并进入战斗后，`mod.log` 将依次记录 `engine-swap {full: true}` → `vbga-created` → `vbga-prepared` → `vbga-display` → `vbga-started`。

## 附录 B. 日志事件架构

| 事件 | 主要字段 | 含义 |
| --- | --- | --- |
| `engine-swap` | `full`, `size`, `guard`, `at` | 供体引擎匹配状态与 NULL 守卫安装结果 |
| `engine-swap-skipped` | `total`, `since`, `lastCaller` | 因方法为 NULL 被拦截的引擎→C# 调用累计次数（10 秒周期） |
| `bga-probe-unity` / `-egl` / `-android` / `-scene` | 图形 API, EGL RGB565, 着色器, 相机与背景 | 运行时渲染环境诊断快照 |
| `vbga-created` / `-prepared` / `-display` / `-started` | `ms`, `afterMs`, `rt`, `uv`, `hideMs`, `bgmTime` | VideoPlayer 创建 → 就绪 → 挂载画面与隐藏背景 → 开始播放 |
| `vbga-drift` | `seconds`, `avgMs`, `maxMs`, `seeks`, `speed`, `costMaxUs` | 每 30 秒窗口音画误差与游戏线程峰值开销 |
| `vbga-fever-bg` | `where`, `wasActive`, `name` | 进入 Fever 时禁用 `bg_S` 背景的记录 |
| `vbga-paused` / `-resumed` / `-stopped` | `bgmTime`, `videoTime`, `why` (`end`/`exit`/`new-battle`) | 暂停/恢复与资源安全释放 |
