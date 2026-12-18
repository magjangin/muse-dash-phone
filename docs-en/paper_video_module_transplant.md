[한국어](../docs/paper_video_module_transplant.md) · [English](paper_video_module_transplant.md) · [日本語](../docs-ja/paper_video_module_transplant.md) · [简体中文](../docs-zh-CN/paper_video_module_transplant.md)

> This is a translation of the Korean document.

# [Technical Paper] Transplanting a Stripped Unity Video Module on Android: Same-Version Engine Replacement and Driving VideoPlayer without a Managed Wrapper

- **Author:** Hwapyeong (화영왕, Muse Dash Archive Project)
- **Target:** *Muse Dash* Android v6.8.0 (versionCode 632), Unity 2019.4.41f1 (changeset `fb553f8fdd6c`), IL2CPP, `arm64-v8a`
- **Test Device:** Galaxy S21 (SM-G991N), Android 15, Mali-G78, OpenGL ES 3.2 (`maxTextureSize = 16383`)
- **Predecessor Document:** [A Paradigm Shift in Modding Unity IL2CPP Mobile Games in a Non-Rooted Environment](paper_frida_gadget_android_modding.md) (Frida Gadget injection architecture)
- **Date:** November 21, 2026 (Revised: November 29, 2026)

---

## Abstract

The PC custom chart mod renders `video.mp4` from the song folder in the background (BGA, cinema mode) using Unity's `VideoPlayer`. On Android, however, Strip Engine Code was enabled during build, stripping the video module from **both the managed code layer (`UnityEngine.VideoModule`) and the native engine layer (`libunity.so`)**. An initial workaround using Android `MediaPlayer` never played a single frame due to disabled hardware acceleration and bridge compatibility issues, and even after switching to `SurfaceView`, the game's opaque RGB565 surface constraint forced the video to overlay **above** the notes semi-transparently, degrading readability.

This paper proposes and empirically validates **Two-Layer Engine Transplant**, extending the concept of BCL transplantation in Mono games (transplanting libraries from another game or runtime) to an IL2CPP mobile environment. Because IL2CPP uses AOT compilation, new C# classes cannot be injected; however, the engine binary (`libunity.so`) can be replaced with an **unstripped official runtime of the exact same Unity version and changeset**. Crashes caused by the replaced engine invoking missing C# callbacks every frame are prevented at the source by inserting a Frida `CModule` (native C) NULL guard at the engine's managed-invocation entrypoint (`scripting_method_invoke`). Without any `VideoPlayer` C# class, we then instantiate the native component using internal engine functions identified via donor debug symbols and directly drive 23 video internal calls (icalls) resolved through `il2cpp_resolve_icall` using a Fake Wrapper populated only with `m_CachedPtr`. Video output is routed through a `RenderTexture` to a bottom-most canvas under `Camera_2D` (`sortingOrder = -100`), placing it in a true background layer behind all sprites and notes.

On-device validation across the full duration of a 301.49 s track (1920×1080, 60 fps, 10.16 Mbps) achieved **an average A/V drift of 8–9 ms, a maximum drift of 29–41 ms, and 0 seeks** relative to BGM. Game-thread synchronization cost per 0.1 s interval peaked at only 0.2–1.1 ms, a dramatic reduction compared to the game-thread `MediaPlayer` approach (average 2.6 ms, max 20 ms). Crash-free operation was verified across the entire lifecycle: Fever, pause/resume, fail/restart, exit, custom songs without video, and official songs.

---

## 1. Problem Definition and Runtime Diagnosis

### 1.1 Reality of Two-Layer Stripping

When `Strip Engine Code` is enabled in a Unity Android IL2CPP build, unused engine subsystems are simultaneously removed from both the managed code layer and the native engine layer. Comparing the original `libunity.so` of *Muse Dash* v6.8.0 against the official unstripped runtime of the same version yields the following:

| Check Item | Original Game `libunity.so` | Official Same-Version Runtime (Donor) | Notes |
| --- | --- | --- | --- |
| Disk file size | 17,971,040 B | 23,354,000 B | +5,382,960 B (24,465,408 B memory-mapped) |
| Version & changeset string | `2019.4.41f1 (fb553f8fdd6c)` | `2019.4.41f1 (fb553f8fdd6c)` | Exact match |
| Registered icall names | 4,733 | 6,092 | +1,359 restored |
| `UnityEngine.Video.VideoPlayer::…` | **0** | **82** | Video subsystem fully restored |
| Debug symbols (`libunity.sym.so`) | None (stripped) | **82,299** | Internal C++ function offsets resolvable |

On the managed code (IL2CPP metadata) side as well, the entire `UnityEngine.VideoModule` assembly is missing. Only residual symbols like `VideoPlayerProxy` and parts of low-level decoders (`AMediaExtractor`) remain, leaving the C# API path to invoke `VideoPlayer` completely blocked.

### 1.2 Failures and Limitations of the Android Native Workaround (`MediaPlayer`)

Two attempts to work around the missing module using Android `MediaPlayer` without touching the engine each ran into fatal limitations:

1. **Attempt 1 (`MediaPlayer` + `TextureView`):** Assumed to be working prior to on-device measurement, yet in reality **never played once**.
   - The Unity `Activity` window had hardware acceleration disabled (`hwAccelerated = false`), so attaching a `TextureView` threw `A TextureView or a subclass can only be used with hardware acceleration enabled`; no `SurfaceTexture` was ever created, and `prepareAsync` was never even called.
   - Frida 17 removed the global `Java` object, requiring explicit import of `frida-java-bridge`.
2. **Attempt 2 (`MediaPlayer` + `SurfaceView` + `SurfaceControl.Transaction.setAlpha`):** Playback itself succeeded, but two structural problems remained:
   - **Readability Collapse (Z-Order Inversion):** Because the Unity surface is an opaque `SurfaceView`, the video could not be placed behind it and had to be layered on top via `setZOrderMediaOverlay(true)`. Since `View.setAlpha` is also ignored on non-hardware-accelerated windows, compositor layer alpha had to be forced with `SurfaceControl.Transaction.setAlpha(0.5)`. As a result, the video semi-transparently covered notes and the judgment line, creating a play experience completely different from the PC version (background quad).
   - **Binder IPC Cost:** Because `getCurrentPosition` and `setPlaybackParams` perform Binder IPC to the Android media server, calling them every 0.1 s on the game thread caused frame spikes of **2.6 ms average, 20 ms max**. Even when offloaded to a script-thread `setInterval`, 0.3–1.7 ms remained on the game thread alongside 4–6 ms (max 28–85 ms) delays on the script thread and a 129 ms hitch right after video start.

### 1.3 Runtime Graphics Environment Diagnosis (`bgaProbe.ts`)

To check whether the alternative of "punching a transparent hole in the Unity background and placing Android video underneath" was viable, we directly instrumented `eglSwapBuffers` on the render thread and Unity/Android state on the first frame after battle entry (`48_bga_probe_mod.log`, `50_video_bga_mod.log`).

| Diagnostic Area | Measured Item | Measured Value | Design Implication |
| --- | --- | --- | --- |
| **EGL / Surface Buffer** | `configId = 7` | **RGB565 (R5 G6 B5, 0-bit Alpha)**, Depth 24, Stencil 8, MSAA 0, `nativeVisualId = 4` | Framebuffer has no alpha channel; punching a transparent hole is fundamentally impossible |
| **Android Window** | `UnityPlayer` / `SurfaceView` | `hwAccelerated = false`, `isWindowTranslucent = false`, `requestedFormat = 4 (RGB_565)`, 2400×1080 | `TextureView` impossible; `View.setAlpha` ineffective |
| **Graphics / Texture** | OpenGL ES / `Texture2D` | OpenGL ES 3.2, multithreaded rendering, `CreateExternalTexture = true`, `GetNativeTexturePtr = false` | External GL texture pointer extraction path restricted |
| **Shader Availability** | Built-in shader lookup | Present: `Sprites/Default`, `UI/Default`, `Hidden/BlitCopy`, `Spine/Skeleton` / Absent: `Unlit/Texture`, `Unlit/Transparent` | Suitable to use `UI/Default`-backed `RawImage` instead of an `Unlit/Texture` quad |
| **Scene Cameras & Sorting** | `Camera_2D` / `Camera_3D` | `Camera_2D` (depth -1, Orthographic, SolidColor), `Camera_3D` (depth 0, DepthOnly, Layer 18) | Placing at `sortingOrder < -70` inside `Camera_2D` puts it behind all 2D/3D elements |
| **Background & Object Sorting** | `SceneObjectController` | Background `scene_XX`: -70 to -27 (332 renderers) / Notes: -15 to -14 / Boss: -5 | Canvas `sortingOrder = -100` guarantees a true bottom-most background |

### 1.4 Comprehensive Comparison of the Three Approaches

| Comparison Item | 1. MediaPlayer + TextureView | 2. MediaPlayer + SurfaceView (Overlay) | 3. Engine Swap + Wrapperless VideoPlayer (This Paper) |
| --- | --- | --- | --- |
| Playback works | No (HW accel off + Frida 17) | Yes | **Yes** |
| Screen layer (Z-Order) | — | Semi-transparent overlay **above** game (obscures notes) | True background layer **behind** game (`sortingOrder -100`) |
| Sync game-thread cost | — | Avg 2.6 ms, max 20 ms (0.3–1.7 ms when offloaded) | **Max 0.2–1.1 ms** (pure native icall, zero Binder) |
| Avg / Max A/V drift | — | 7–11 ms / 15–25 ms (initial 303 ms) | **8–9 ms / 29–41 ms** (initial 143–177 ms, 0 seeks) |
| APK binary modification | Not needed | Not needed | Swap 1 `libunity.so` (+1.9 MB) |

---

## 2. Core Principle: Two-Layer Engine Transplant in IL2CPP

BCL transplantation in Mono games works because a JIT/interpreter can load new `.dll` files at runtime. In contrast, IL2CPP games statically compile all C# logic into `libil2cpp.so`, making it impossible to inject new managed classes. However, decomposing the Unity runtime boundary into two layers reveals a solution:

1. **Native Engine Layer (`libunity.so`):** Unity prebuilds a shared binary per engine version and changeset, and stripping merely removes unused modules from this binary and relinks it. Therefore, an **unstripped official `libunity.so` of the exact same version and changeset** aligns directly with the game's `libil2cpp.so` ABI.
2. **Managed Code Layer (`libil2cpp.so`):** The `VideoPlayer` C# class is permanently absent. Instead of trying to restore the C# class, we **directly instantiate the native component via internal C++ engine functions and invoke icalls directly using a Fake Wrapper populated only with `m_CachedPtr`**.

```mermaid
flowchart LR
    subgraph Managed["Managed Layer (libil2cpp.so - kept intact)"]
        GameCS["Game C# Logic\n(VideoModule absent)"]
        FakeWrap["Fake Wrapper\nUnityEngine.Behaviour.alloc\nm_CachedPtr = NativeComp*"]
        Resolve["il2cpp_resolve_icall"]
    end

    subgraph GuardLayer["Frida Gadget (mod.js)"]
        CMod["CModule NULL Guard\nInterceptor.replaceFast"]
        SyncCtrl["videoBga.ts\n100ms proportional sync control"]
    end

    subgraph Native["Native Engine Layer (Donor libunity.so - unstripped)"]
        Invoke["scripting_method_invoke\n(+0x5dc8c0)"]
        NavMesh["NavMeshManager::Update\n(invokes missing C# callback)"]
        Factory["FindTypeByName (+0x41a274)\nAddComponentUnchecked (+0x5039ec)"]
        VP["Native VideoPlayer\n(82 icalls restored)"]
        RT["RenderTexture\n(1920x1080)"]
    end

    NavMesh -->|"MethodInfo* == NULL"| CMod
    CMod -->|"Return 0 if NULL\n(blocks ~118/sec)"| NavMesh
    CMod -->|"Pass valid methods"| Invoke
    Invoke --> GameCS

    SyncCtrl -->|"1. Create native component"| Factory
    Factory -->|"NativeComp*"| FakeWrap
    SyncCtrl -->|"2. Resolve 23 icall addresses"| Resolve
    Resolve --> VP
    FakeWrap -->|"3. Pass self (m_CachedPtr)"| VP
    VP -->|"Decode frames into"| RT
```

### 2.1 Obtaining the Donor Engine and Verifying Compatibility

Extract the unstripped runtime from the same-version Android Target Support Installer on Unity's official distribution server:

- **Distribution URL:** `https://download.unity3d.com/download_unity/fb553f8fdd6c/TargetSupportInstaller/UnitySetup-Android-Support-for-Editor-2019.4.41f1.exe`
- **Integrity & Signature:** 351,922,256 B, Authenticode signature `'Unity Technologies SF'` verified valid
- **Extraction Method:** Unpack archive without installing (Bandizip)
- **Donor Engine:** `Variations/il2cpp/Release/Libs/arm64-v8a/libunity.so` (23,354,000 B, SHA-256 `50268324…`)
- **Debug Symbols:** `Variations/il2cpp/Release/Symbols/arm64-v8a/libunity.sym.so` (82,299 symbols)

ABI compatibility was cross-verified in three ways:
1. The version string and changeset inside the binary (`2019.4.41f1 (fb553f8fdd6c)`) match the original identically.
2. The bundled `libmain.so` in the same folder is **byte-for-byte identical** to `libmain.so` inside the game APK.
3. The bundled `libunity.sym.so` provides exact offsets and signatures for unstripped internal C++ symbols.

### 2.2 APK Repackaging (`swap_libunity_apk.py`)

`swap_libunity_apk.py` replaces only the `lib/arm64-v8a/libunity.so` entry in the existing Frida Gadget cloned APK with the donor file. It preserves existing `ZipInfo` metadata (especially uncompressed storage and alignment attributes for `resources.arsc`), strips only `META-INF/` signature files, and re-signs with `uber-apk-signer` using the same test key. Because the signature key is preserved, overwriting with `adb install -r` retains existing saves and download caches. Final APK size is 100,321,614 B (approx. +1.9 MB over the original clone).

---

## 3. Boot Stabilization: CModule NULL Guard and Dual Integrity Verification

### 3.1 Boot Crash Root Cause Analysis

Launching the app immediately after swapping in the unstripped `libunity.so` produced `SIGSEGV (fault addr 0x4a)` on the `UnityMain` thread right as the first frame began. Symbolicating the call stack with donor symbols (`libunity.sym.so`) yielded:

```text
nativeRender → UnityPlayerLoop → PlayerLoop → NavMeshManager::Update
  → ScriptingInvocation::Invoke → scripting_method_invoke → (libil2cpp) NULL + 0x4a
```

Because all built-in modules are active in the unstripped engine, it invokes C# callbacks for the AI (`NavMesh`) module every frame. However, the AI module's C# methods were stripped from the game's `libil2cpp.so`, so `ScriptingMethodPtr` (`MethodInfo*`) is passed as `NULL`. `0x4a` is the offset of the `parameters_count` field in IL2CPP v24's `MethodInfo` struct, causing an immediate NULL-pointer dereference crash.

### 3.2 Native CModule NULL Guard Implementation

This issue is resolved by intercepting `scripting_method_invoke` (`libunity+0x5dc8c0`), the single gateway through which the engine invokes managed code, and returning `0` immediately whenever `method == NULL`.

The key is **choosing the right implementation layer**. Measurements (`49_engine_swap_mod.log`) show this function is called several times every frame during normal execution, and calls blocked due to NULL alone reach **1,181–1,186 per 10 seconds (~118.2/s, 20,432 cumulative)**. Every single caller came from `libunity+0x5e0b74` (`ScriptingInvocation::Invoke`). Attaching a regular Frida JS `Interceptor.attach` would incur hundreds to thousands of QuickJS/V8 context switches and lock contentions per second; therefore, [engineSwap.ts](../mod/src/engineSwap.ts) uses **Frida `CModule` (compiled to ARM64 machine code) + `Interceptor.replaceFast`**, reducing overhead to the nanosecond level.

```c
typedef void * (*InvokeFn) (void * method, void * obj, void * args, void * exc, int convert);
extern void * orig_slot;            /* Trampoline returned by Interceptor.replaceFast */
extern int skipped;                 /* Writable memory allocated via JS Memory.alloc(4) */
extern void * last_skipped_caller;  /* Caller tracking slot allocated via JS Memory.alloc(8) */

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

> **Implementation Pitfall (TinyCC Memory Protection):** When `int skipped = 0;` was initially declared as an internal global variable inside `CModule`, `skipped++` triggered `SIGSEGV` (pc `<anonymous>+0x80`, fault on the same page `+0x110`). Frida's built-in TinyCC places static/global data in the same read-only executable (`r-x`) page as code. Writable state must always be allocated on the JS side with `Memory.alloc` and injected via the `extern` symbol map.

### 3.3 Dual Integrity Safety Invariant

Hardcoded offsets can corrupt or crash other builds or the unmodified APK. To eliminate that risk, `engineSwap.ts` and `videoBga.ts` activate only if **both file-size verification (`23,354,000 B`)** and **16-byte ARM64 prologue fingerprint matching at each target address** pass:

| Symbol Name | Offset (`libunity.so`) | Verification Prologue (16 bytes, ARM64) | Purpose |
| --- | --- | --- | --- |
| `scripting_method_invoke` | `0x5dc8c0` | `ff4301d1f80b00f9f75b02a9f55303a9` | NULL method invocation guard |
| `Unity::Type::FindTypeByName` | `0x41a274` | `c89000f0086d44f93f040071e2179f1a` | Native `"VideoPlayer"` type lookup |
| `AddComponentUnchecked` | `0x5039ec` | `f60f1df8f55301a9f37b02a9f30303aa` | Attach component to isolated GameObject |

When run on the original (stripped) APK, it safely logs `engine-swap {full: false}` and `vbga-off {reason: "stripped engine"}` and disables itself without touching existing features.

---

## 4. Wrapperless VideoPlayer Creation and Lifecycle

### 4.1 Direct Native Component Instantiation

Because `UnityEngine.Video.VideoPlayer` does not exist in managed code, `GameObject.AddComponent(typeof(VideoPlayer))` is impossible. Instead, [videoBga.ts](../mod/src/videoBga.ts#L143-L148) directly invokes two internal engine functions identified from donor symbols via `NativeFunction`:

1. Call `Unity::Type::FindTypeByName("VideoPlayer", 0)` (`+0x41a274`) to obtain the native `Unity::Type*` pointer.
2. Extract `m_CachedPtr` (native `GameObject&`) from a newly created C# `GameObject("hwa_bga")`.
3. Call `AddComponentUnchecked(nativeGo, type, NULL, NULL)` (`+0x5039ec`). Disassembly verification confirmed that both the 3rd argument (`ScriptingClassPtr`, `x2`) and 4th argument (`core::string* error`, `x20`) perform `cbz` NULL checks upon entry, so passing `NULL` for both safely returns the native `VideoPlayer` component pointer.

> **Isolation Principle:** Attach the created `VideoPlayer` to a dedicated `GameObject("hwa_bga")` that game code will never traverse with `GetComponents`. If a game script enumerates components on that object, the engine could attempt to reverse-instantiate the missing `VideoPlayer` C# wrapper and throw an exception or crash.

### 4.2 Fake Wrapper and Memory Lifecycle Protocol

Under IL2CPP, Unity internal calls (icalls) do not check the actual C# runtime type of the first argument `self` (`Il2CppObject*`); they only read the `m_CachedPtr` field from the `UnityEngine.Object` base class to access the corresponding native C++ object.

Leveraging this, [videoBga.ts](../mod/src/videoBga.ts#L150-L152) manages the Fake Wrapper's lifetime in three steps:

1. **Allocation:** Allocate an uninitialized managed object via `UnityEngine.Behaviour.alloc()` without calling any constructor, and write the native `VideoPlayer` pointer into its `m_CachedPtr` field.
2. **GC Pinning:** Pin a strong GC handle via `wrapper.ref(true)` so the garbage collector neither collects nor moves the Fake Wrapper during battle.
3. **Two-Phase Safe Release (`release()`):** On battle end (`End`/`Exit`) or entering a new battle, call the `Stop` icall, then **zero out `m_CachedPtr = NULL` first before freeing the GC handle with `handle.free()`**. This prevents finalizers or dangling references from double-freeing or dereferencing an already-destroyed native component.

### 4.3 Direct `il2cpp_resolve_icall` Binding (23 Functions)

Using `il2cpp_resolve_icall` exported by `libil2cpp.so`, the following 23 icall addresses are resolved once and cached as `NativeFunction` instances:

| Category | Bound `UnityEngine.Video.VideoPlayer::*` icalls |
| --- | --- |
| **Source & Output Config (10)** | `set_source` (URL=1), `set_url`, `set_renderMode` (RenderTexture=2), `set_targetTexture`, `set_aspectRatio` (Stretch=5), `set_audioOutputMode` (None=0), `set_playOnAwake`, `set_isLooping`, `set_skipOnDrop`, `set_waitForFirstFrame` |
| **Playback Control (6)** | `Prepare`, `Play`, `Pause`, `Stop`, `set_time`, `set_playbackSpeed` |
| **State & Metadata Query (7)** | `get_isPrepared`, `get_isPlaying`, `get_time`, `get_length`, `get_frame`, `get_width`, `get_height` |

---

## 5. Rendering Pipeline, Aspect Ratio Correction, and Background/Fever Handling

### 5.1 Rendering Path Exploration Results

| Attempted Rendering Method | On-Device Result and Failure Cause |
| --- | --- |
| `renderMode = CameraFarPlane` + `targetCamera = Camera_2D` | Video displays, but covers notes, score, and HP bar. Game 2D sprites do not Z-Write, so the far plane passes depth testing (only characters rendered by `Camera_3D` remain on top). |
| Dedicated video camera (`depth = -2`) + `Camera_2D` (`clearFlags = Depth`) | `get_frame` advances normally, but the screen shows only a solid color (same with both `cullingMask` layer 0 and layer 31). |
| **`renderMode = RenderTexture` → `RawImage` on bottom-most `Camera_2D` canvas** | **Works flawlessly.** Positioned in the background layer behind all 2D sprites, notes, bosses, UI, and 3D characters. |

### 5.2 Final Rendering Z-Order Hierarchy

```mermaid
flowchart TD
    subgraph Cam2D["Camera_2D (depth = -1, Orthographic, Clear: SolidColor)"]
        L1["1. hwa_bga_canvas (ScreenSpaceCamera, sortingOrder = -100, planeDistance = 90)\nFullscreen RawImage <- RenderTexture (1920x1080)"]
        L2["2. Original background scene_XX (sortingOrder -70 to -27, 332 renderers)\nHidden via localScale = (0,0,0) during Ready-Go"]
        L3["3. Fever background FeverEffectManager.m_Background (bg_S)\nSetActive(false) in Fever-entry Postfix"]
        L4["4. Notes, obstacles, judgment line (sortingOrder -15 to -14)"]
        L5["5. Boss Spine mesh (sortingOrder -5)"]
        L6["6. Fever particles, score, combo, HP bar UI"]
        L1 --> L2 --> L3 --> L4 --> L5 --> L6
    end

    subgraph Cam3D["Camera_3D (depth = 0, Clear: DepthOnly, Layer 18)"]
        C1["7. Player character & Elfin"]
    end

    L6 --> C1
```

### 5.3 Fit-Outside Aspect Ratio Correction (UV Crop Formula)

To fill the aspect-ratio difference between a mobile device (2400×1080, $20:9$) and a standard BGA video (1920×1080, $16:9$) without letterboxing, the `RenderTexture` itself is created at the video's native resolution ($W_v \times H_v$) and the overflowing axis is center-cropped via `RawImage.uvRect` ([videoBga.ts](../mod/src/videoBga.ts#L202-L212)).

Given screen aspect ratio $r_s = W_s / H_s$ and video aspect ratio $r_v = W_v / H_v$, the UV rectangle $[u_0, v_0, u_w, v_h]$ is determined as follows:

$$[u_0, v_0, u_w, v_h] = \begin{cases} \left[0,\; \dfrac{1 - r_v/r_s}{2},\; 1,\; \dfrac{r_v}{r_s}\right] & \text{if } r_s > r_v \text{ (wide screen: crop top/bottom)} \\[10pt] \left[\dfrac{1 - r_s/r_v}{2},\; 0,\; \dfrac{r_s}{r_v},\; 1\right] & \text{if } r_s \le r_v \text{ (tall screen: crop left/right)} \end{cases}$$

On Galaxy S21 ($r_s = 20/9$) playing a 16:9 video ($r_v = 16/9$), $r_v/r_s = 0.8$, cropping 10% evenly from top and bottom as $[0, 0.1, 1, 0.8]$, which was confirmed in runtime logs as `uv: [0, 0.1, 1, 0.8]`.

### 5.4 Optimizing Background-Hide Timing and Resolving Fever Background Conflict

1. **Background-Hiding Cost and Timing Optimization:** At `Prepare` completion (1.2–1.9 s after battle entry, during the **Ready–Go phase ~4.6 s before music starts**), attaching `RenderTexture` (5–9 ms) and hiding the original `scene_XX` background are executed ahead of time.
   - Initially, `SetActive(false)` cascaded `OnDisable` callbacks across 332 child renderers under `scene_04`, taking **614 ms** and causing a hitch on the first beat when run after music started.
   - Switching to setting root transform `localScale = (0, 0, 0)` before music begins (`musicStarted: false`) reduced cost to **295–582 ms** (4 measured runs: 295 / 568 / 571 / 582 ms) with 0 hitches in the judgment window.
2. **Fever Background Conflict Resolution:** Upon Fever activation, `FeverEffectManager` activates its own background object `m_Background` (`bg_S`, field offset `0x28`), covering the video. In `onLeave` of the three methods `ActivateFever`, `InvokeNormalFever`, and `InvokeBadAppleFever`, `m_Background.SetActive(false)` is executed only when video is actively shown (`st.shown`). Measurements confirmed immediate suppression (`wasActive: true → false` in `InvokeNormalFever`), while Fever particles, text, color inversion effects, and the default Fever background for non-video tracks remained intact.

---

## 6. A/V Synchronization Control Model and State Machine

Following the same master-clock principle as the PC mod (`HwaSyncManager`), because the video is authored on the same timeline as the song audio, the reference clock is `AudioManager.get_bgm().get_time()` rather than the game frame timer.

### 6.1 Lifecycle State Machine

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Preparing : "SceneObjectController detected\ncreate() + Prepare()"
    Preparing --> Ready : "get_isPrepared() == true\nAttach RenderTexture + hide scene_XX"
    Ready --> Playing : "Passed FixedOffset && bgm.isPlaying\nset_time(expected) + Play()"
    Playing --> Paused : "bgm.isPlaying == false\n(Pause / Fail / Background)\nPause()"
    Paused --> Playing : "bgm.isPlaying == true\nset_time(expected) + Play()\nCooldown 2s"
    Playing --> Playing : "100ms periodic drift correction\n(Deadband / Proportional speed / Hard Seek)"
    Preparing --> Released : "End / Exit / NewBattle"
    Ready --> Released : "End / Exit / NewBattle"
    Playing --> Released : "End / Exit / NewBattle"
    Paused --> Released : "End / Exit / NewBattle"
    Released --> [*] : "Stop() -> m_CachedPtr=NULL -> handle.free()"
```

### 6.2 Proportional Rate Control Law

Inside the battle frame hook (`UnityGameManager.LoopUpdate`), BGM playback time $t_{\text{bgm}}$ and video time $t_{\text{video}}$ are compared at period $T_s = 100\text{ ms}$. For video duration $L > 0.5\text{ s}$, to avoid discontinuity across loop boundaries, expected time and wrapped drift $\Delta t$ are defined as:

$$t_{\text{expected}} = t_{\text{bgm}} \bmod L, \qquad \Delta t = \mathrm{wrap}_L(t_{\text{video}} - t_{\text{expected}}) \in \left[-\frac{L}{2},\; \frac{L}{2}\right]$$

After a 2-second cooldown (`SEEK_COOLDOWN_MS = 2000`) following start or seek, the following 3-zone control law is applied ([videoBga.ts](../mod/src/videoBga.ts#L341-L357)):

$$\text{Action}(\Delta t) = \begin{cases} \text{Hard Seek: } t_{\text{video}} \leftarrow t_{\text{expected}},\; v \leftarrow 1.0,\; \text{cooldown} \leftarrow 2\text{ s} & \text{if } |\Delta t| > 0.5\text{ s} \\ \text{Rate Adjust: } v_{\text{target}} = 1.0 - \mathrm{clip}(\Delta t,\; -0.15,\; 0.15) & \text{if } 0.02\text{ s} < |\Delta t| \le 0.5\text{ s} \\ \text{Deadband: } v_{\text{target}} = 1.0 & \text{if } |\Delta t| \le 0.02\text{ s} \end{cases}$$

A speed-change hysteresis of $|v_{\text{target}} - v_{\text{curr}}| > 0.005$ suppresses unnecessary `set_playbackSpeed` calls caused by micro-jitter. BGM queries (`get_time`, `get_isPlaying`) are also cached once per battle as `NativeFunction` instances to eliminate IL2CPP bridge overhead.

---

## 7. On-Device Validation and Quantitative Evaluation

### 7.1 Experimental Setup

- **Test Track:** *il vento d'oro* (custom scene 4, audio 301.487 s)
- **Test Video:** `video.mp4` — 1920×1080, 60 fps, 10.16 Mbps (`10,159,235 bps`), 18,089 frames, 301.49 s (`durationMs = 301504`)
- **Measurement Logs:** `50_video_bga_mod.log` (full-clear time series), `52_video_bga_cases_mod.log` (edge cases)

### 7.2 Full 300-Second A/V Drift and Game-Thread Cost Time Series

All `vbga-drift` measurements recorded across ten 30-second windows (300 s total) from song start to end are as follows:

| Window | Elapsed Time | Avg Drift (`avgMs`) | Max Drift (`maxMs`) | Hard Seeks | Max Game-Thread Cost (`costMaxUs`) |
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
    title "A/V Sync Drift by Window Across 300s Full Clear (ms)"
    x-axis ["30s", "60s", "90s", "120s", "150s", "180s", "210s", "240s", "270s", "300s"]
    y-axis "Drift (ms)" 0 --> 180
    bar [171, 29, 34, 41, 35, 31, 37, 41, 31, 37]
    line [14, 8, 9, 8, 8, 8, 8, 9, 8, 8]
```

- **Initial Convergence:** The peak drift in the first 30 s window (143–177 ms) occurs right after the decoder outputs its first keyframe (`frame: -1` at 0.1 s → `frame: 125` at 2.1 s with 167 ms drift), and converges to ~6 ms (`4.250 s` vs `4.256 s`) within 4 seconds solely via proportional rate control without any Hard Seek.
- **Steady-State Stability:** Across all 9 windows after 30 s, average drift held at **8–9 ms**, max drift at **29–41 ms**, **0 seeks**, and game-thread cost mostly at **0.2–0.3 ms** (max 1.08 ms).

### 7.3 Lifecycle and Edge-Case Verification

| Test Scenario | Observed Log & Visual Evidence | Result |
| --- | --- | --- |
| **Fever activation** | `vbga-fever-bg {where: "InvokeNormalFever", wasActive: true, name: "bg_S"}`, `51_video_bga_fever.png` | Only Fever background disabled; video & particles coexist properly |
| **Fail with no input** | `vbga-paused {bgmTime: 28.416}` | Video pauses simultaneously with BGM stop |
| **Fail → Restart** | `vbga-stopped {why: "exit"}` → `vbga-created` → `vbga-started` (10 ms drift) | Clean teardown and fresh instance restart |
| **Background → Pause → Resume** | `vbga-paused {bgmTime: 99.936}` → `vbga-resumed {bgmTime: 100.057}`, `52_video_bga_pause/resumed.png` | Resumes immediately at exact timestamp upon return |
| **Pause → Exit** | `vbga-paused {bgmTime: 126.585}` → `vbga-stopped {why: "exit"}` | Leak-free cleanup and clean return to song select |
| **Custom song without video (*neon*)** | 0 `vbga-*` logs, `52_no_video_song_neon.png` | No VideoPlayer created; original background rendered normally |
| **Official song (*Replay*)** | 0 `vbga-*` logs, `52_official_song_replay.png` | No VideoPlayer created; original background & HP UI normal |
| **Victory banner phase** | `vbga-stopped {why: "end"}` 2.9 s after `record-skip` | Seamless playback through victory banner (black screen after 295 s is source video luminance: ffmpeg `signalstats` YAVG 145 → 15) |

Zero crashes occurred across all scenarios.

---

## 8. Comparison with Prior Techniques, Threats to Validity, and Generalization

### 8.1 Positioning Against Existing Modding Techniques

| Approach | Target | Advantages | Limitations for This Problem |
| --- | --- | --- | --- |
| **Mono BCL Transplant** | Unity Mono | Full class restoration by adding managed DLLs | Cannot inject managed DLLs into IL2CPP AOT binaries |
| **Android IL2CPP Loaders (e.g., LemonLoader)** | Unity IL2CPP | C# mod ecosystem compatibility | Fails to run on target device/APK combo and cannot restore stripped native engine modules |
| **Android Native Overlay** | Any Android app | No APK engine modification needed | Cannot sit behind opaque RGB565 game surface; high Binder IPC cost |
| **Two-Layer Engine Transplant (This Paper)** | Unity IL2CPP | Full native module restoration, zero Binder cost, exact Z-Order | Requires same-version donor engine; APK distribution constraints for modified engine |

### 8.2 Threats to Validity and Remaining Limitations

1. **Single-Device / SoC Bias:** On-device testing was conducted on a single Galaxy S21 (Mali-G78, Android 15, OpenGL ES 3.2). `Prepare` latency or `set_playbackSpeed` response characteristics may differ on Adreno GPUs, Vulkan backends, or older Android MediaCodec implementations.
2. **RGB565 Color Quantization:** Because the game window framebuffer is 16-bit RGB565, slight color banding occurs in dark video gradients. This is a hardware/surface constraint unless the EGL configuration itself is altered.
3. **Single-Frame Background-Hide Hitch During Ready–Go:** Even after switching to `localScale = 0`, hiding `scene_04` takes 295–582 ms (no judgment impact since it runs before music starts). Moving `scene_XX` to a dedicated hidden layer or toggling `Camera_2D.cullingMask` can be explored later for $O(1)$ hiding.
4. **Engine-Swap Prerequisite and Distribution Model:** When distributing the public script (`mod.js`) standalone, the stripped engine in the original APK is detected and the feature disables automatically. Because donor `libunity.so` is an official Unity runtime binary, it cannot be redistributed directly in a public repository. Public release requires a **Client-Side Patcher** model where an installer script downloads the installer from Unity's official URL on the user's PC, verifies its signature, and patches locally via `swap_libunity_apk.py`.
5. **Untested Path and Observed Warning:** Because the in-game pause button is hidden during AutoPlay, touching the pause button directly was not exercised (though it shares the same BGM pause flag). Also, one `GLSL link error: The number of vertex shader storage blocks (1) is greater than the maximum number allowed (0)` warning was observed in logcat during swapped-engine boot, with no rendering artifacts or crashes.

### 8.3 Generalization Checklist for Other Unity Versions and Stripped Modules

The framework established in this paper applies not only to the video module, but also to other stripped Unity native modules such as AI, physics extensions, or audio filters. Five components are required for transplantation:

1. **Same-Version, Same-Changeset Donor Engine:** Extract from the official TargetSupportInstaller and verify ABI alignment via byte-for-byte `libmain.so` match.
2. **Donor Debug Symbols (`libunity.sym.so`):** Obtain offsets and 16-byte prologue fingerprints for `scripting_method_invoke`, `Unity::Type::FindTypeByName`, and `AddComponentUnchecked`.
3. **Native NULL Method Guard:** Block missing C# callback invocations with `CModule` + `Interceptor.replaceFast` (writable state must always be injected externally via JS `Memory.alloc`).
4. **Isolated GameObject + Fake Wrapper:** Populate `m_CachedPtr` on `Behaviour.alloc()`, pin with `ref(true)`, and clear `m_CachedPtr = NULL` first upon teardown.
5. **Direct icall Binding:** Selectively resolve and invoke only the needed engine APIs via `il2cpp_resolve_icall`.

---

## 9. Conclusion

Stripped Unity modules in IL2CPP mobile games are not permanently unrecoverable features, but **features severed across two layers: the native engine layer and the managed code layer**. The engine layer can be revived using an official unstripped runtime of the same version and changeset, while the void in the managed layer can be bypassed with a native NULL-callback guard, a `m_CachedPtr`-backed Fake Wrapper, and direct icall invocations.

Applying this technique to *Muse Dash* Android v6.8.0 eliminated both the Z-Order inversion and Binder latency of the previous `MediaPlayer` overlay, achieving PC-equivalent background cinema (BGA) with stable synchronization of **8–9 ms average drift, 0 seeks, and 0.2–1.1 ms max game-thread cost**.

---

## Appendix A. Reproduction Steps

1. Download `UnitySetup-Android-Support-for-Editor-2019.4.41f1.exe` from Unity's official server, verify its Authenticode signature, and extract without installing.
2. Use `swap_libunity_apk.py` to replace `lib/arm64-v8a/libunity.so` in the cloned APK with the donor `Variations/il2cpp/Release/Libs/arm64-v8a/libunity.so`, and re-sign with the same test key.
3. Build `mod.js` including [engineSwap.ts](../mod/src/engineSwap.ts) (NULL guard) and [videoBga.ts](../mod/src/videoBga.ts) (VideoPlayer driver). The NULL guard must be installed before the first frame enters (immediately after `il2cpp-ready`).
4. Place `video.mp4` in a song folder and enter a battle with the cinema option enabled; `mod.log` will record `engine-swap {full: true}` → `vbga-created` → `vbga-prepared` → `vbga-display` → `vbga-started` in order.

## Appendix B. Log Event Schema

| Event | Key Fields | Meaning |
| --- | --- | --- |
| `engine-swap` | `full`, `size`, `guard`, `at` | Donor engine match status and NULL guard installation result |
| `engine-swap-skipped` | `total`, `since`, `lastCaller` | Cumulative engine→C# calls blocked due to NULL method (10 s interval) |
| `bga-probe-unity` / `-egl` / `-android` / `-scene` | Graphics API, EGL RGB565, shaders, camera/background | Runtime rendering environment diagnostic snapshot |
| `vbga-created` / `-prepared` / `-display` / `-started` | `ms`, `afterMs`, `rt`, `uv`, `hideMs`, `bgmTime` | VideoPlayer create → prepare → screen attach & bg hide → playback start |
| `vbga-drift` | `seconds`, `avgMs`, `maxMs`, `seeks`, `speed`, `costMaxUs` | Per-30 s window A/V drift and peak game-thread cost |
| `vbga-fever-bg` | `where`, `wasActive`, `name` | Records disabling of `bg_S` background on Fever entry |
| `vbga-paused` / `-resumed` / `-stopped` | `bgmTime`, `videoTime`, `why` (`end`/`exit`/`new-battle`) | Pause/resume and safe resource teardown |
