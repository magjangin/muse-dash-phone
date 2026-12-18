[한국어](../docs/modder_guide_frida_gadget.md) · [English](modder_guide_frida_gadget.md) · [日本語](../docs-ja/modder_guide_frida_gadget.md) · [简体中文](../docs-zh-CN/modder_guide_frida_gadget.md)

> This is a translation of the Korean document.

# Technical Guide for Modders: Why Frida Gadget Is Key
## (Modder's Guide: Why Frida Gadget is the Silver Bullet for Unity Android IL2CPP)

This document is the core architectural guide for modders and reverse engineers analyzing and modding **Muse Dash Android (Unity 2019.4.41f1, IL2CPP, arm64-v8a)** and similar Unity mobile games.

---

## 1. The 3 Major Barriers in Android Modding (The Dead Ends)

On PC, standardized workflows using MelonLoader, BepInEx, and Harmony to inject C# DLLs are well established. On **Android**, however, modders immediately hit three massive walls:

1. **Limitations of mobile mod loaders (LemonLoader, etc.)**:
   - LemonLoader / MelonLoader-Android frequently suffer severe crashes or fail to boot on newer Android OS releases (Android 11–15) due to stricter memory policies (W^X, Scoped Storage) and specific Unity 2019+ IL2CPP builds.
   - Recently an **on-device patcher approach** pre-bakes IL2CPP proxy bindings on PC and bundles them into the APK, yet double-loading the .NET runtime + `Il2CppInterop` still causes **on-device lag, long load times, overwriting the original app, and 2GB ZIP limit errors** as structural limitations.
2. **Non-root environments & impossibility of `frida-server`**:
   - Most real devices run unrooted stock firmware (Verified Boot, Knox protection, etc.), making it impossible to run a traditional `frida-server` daemon on device.
3. **Official save wipe & signature mismatch risk**:
   - The official Google Play version (`com.prpr.musedash`) sets `allowBackup=false`, so re-signing a modified APK mismatches the signature and forces **uninstalling the existing official app**, risking permanent loss of all saves and purchase data.

### 1.1 Why Frida Gadget Is Far More Practical Than LemonLoader
Modders coming from MelonLoader on PC instinctively reach for LemonLoader on Android first, yet for real-device daily use **Frida Gadget is a far more practical and sustainable choice.**

| Criterion | LemonLoader + Pre-built Bindings (C# DLL) | **Frida Gadget + TypeScript (`mod.js`)** |
| :--- | :--- | :--- |
| **Strengths** | Can reuse parts of existing PC C# code | **Overwhelmingly lightweight (holds 120fps), coexists with official app (`.mod`), 0.5s hot reload** |
| **Practical Limits** | Heavy dual runtime (in-game lag, slow boot), wipes original / needs standalone APK, 2GB cap, full binding rebuild per update | Hooks must be rewritten in TypeScript (though 80% similar to C# syntax) |
| **Bottom Line** | Usable for experiments / short-term ports, but maintenance & UX cost is excessive | **Most practical mainline solution for Android Unity IL2CPP modding** |

---

## 2. Core Breakthrough: Frida Gadget (`libfrida-gadget.so`)

The key that overcomes all these hurdles is **in-app library embedding via Frida Gadget (In-App Injection)**.

### 💡 How It Works
* Frida Gadget runs not as an external debugger process, but as **a native shared library (`.so`) inside the app itself**.
* When the app launches, it loads the Frida runtime into memory on its own, **requiring zero root privileges** and accessing Unity and IL2CPP engine memory legitimately inside Android's security sandbox.

---

## 3. Practical Implementation Recipe (Implementation Blueprint)

### (1) Smali Bytecode Entry-Point Injection
Insert a single Frida Gadget load instruction at the top of `UnityPlayerActivity.onCreate()` (right after annotations), the app's very first entry point:

```smali
# Inside com/unity3d/player/UnityPlayerActivity.smali -> onCreate()
const-string v0, "frida-gadget"
invoke-static {v0}, Ljava/lang/System;->loadLibrary(Ljava/lang/String;)V
```

### (2) Placing Gadget Binary & Architecture Libs
* `lib/arm64-v8a/libfrida-gadget.so` (`frida-gadget-<version>-android-arm64.so` from official Frida Releases)
* `lib/arm64-v8a/libfrida-gadget.config.so` (config file; see Section 4 below)
  * *Tip: Naming it with `.config.so` ensures Android's packaging / `extractNativeLibs` treats it as a native library and bundles it without omission.*

### (3) Side-by-Side Clone Packaging to Protect the Official App
Change key identifiers in `AndroidManifest.xml` for the clone so it coexists peacefully with the official app:
* Package name: `com.prpr.musedash` ➔ `com.prpr.musedash.mod`
* All Provider `android:authorities`: append `.mod` suffix (prevents install-time provider conflicts)
* Push/SDK permissions, `taskAffinity`: adjust to avoid collisions
* OBB path: copy to `/sdcard/Android/obb/com.prpr.musedash.mod/`

---

## 4. The Game-Changer: Gadget `script` Mode & Live Hot Reload

Frida Gadget defaults to `listen` mode, pausing the app until a PC connects to start debugging. For distribution and real gameplay, **`script` mode** is essential.

### `libfrida-gadget.config.so` settings:
```json
{
  "interaction": {
    "type": "script",
    "path": "/storage/emulated/0/Android/data/com.prpr.musedash.mod/files/mod.js",
    "on_change": "reload"
  }
}
```

### Breakthrough Benefits of This Setup:
1. **0% PC / terminal dependency**: Even without a USB cable or PC, the mod starts automatically whenever launching the game standalone on the phone.
2. **Real-time hot reload (No-Recompile Modding)**:
   - No need to rebuild the APK (`apktool b`), re-sign, or reinstall (`adb install`) on every code change.
   - Simply overwriting `mod.js` on the device makes Gadget detect the change (`on_change: "reload"`) and **immediately re-execute the script while the game stays running!**
   - Shortens iteration loops for tuning chart parsers, visuals, and judgment windows down to a few seconds.

---

## 5. Wings for C# Modders: Integrating `frida-il2cpp-bridge`

Writing binary bytecode hooks (Dobby, Substrate, etc.) in native C++ forces rebuilds whenever struct offsets shift. Using **`frida-il2cpp-bridge`** in TypeScript lets you control IL2CPP code with a high-level API much like Harmony patches or C# Reflection on PC:

```typescript
// Intercept C# method (e.g., force hit judgment to Perfect)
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

* **Escape hardcoded RVA lock-in**: Queries IL2CPP metadata tables dynamically, handling minor patches and offset shifts far more gracefully.
* **Struct / value-type handling**: `ValueType`s (`Color`, `Vector2`, etc.) can be safely allocated and populated in memory via `alloc().unbox()`.

### 5.1 Five Frida 17 + IL2CPP Survival Rules to Prevent In-Game Crashes
1. **Module polling + `"free"` thread detachment**: Because `Il2Cpp.perform`'s default module observer triggers `SIGABRT` on some devices, poll `libil2cpp.so` with `setInterval` and then enter `Il2Cpp.perform(..., "free")`.
2. **`Interceptor.replace` + `keepCallback()` on throwing methods**: If a C# exception unwinds through an `Interceptor.attach` frame, the process aborts immediately. Use `replace`, root callback references in a module-global array (preventing GC collection), and wrap bodies in `try/catch`.
3. **Frida 17 bridge & file seek rules**: Use `import Java from "frida-java-bridge"` instead of global `Java`, and use `File.SEEK_SET` rather than `File.SEEK_CUR` for `File.seek`.
4. **RVA Gate (`probe.ts`)**: Modules relying directly on RVAs verify key method addresses at startup and automatically block installation if the game version changes.
5. **UI layer & save cleanup**: Assign `UI(5)` layer to new Unity UI objects so `Camera_2D` renders them, and clean virtual song keys and last selection back to official values right before `DataManager.Save` to avoid save corruption.

---

## 6. Overcoming Scoped Storage (Android 11–15): Native Script Embedding

On Android 11+ devices, mobile XAPK installers (SAI, etc.) cannot write directly into `Android/data`. To solve this, we **embed inside the APK native lib folder**:
* Bundle `mod.js` inside the APK as `lib/arm64-v8a/libfrida-gadget.script.so`.
* Point `libfrida-gadget.config.so` to the relative path `"libfrida-gadget.script.so"` (`on_change: "ignore"`).
* Also bundle the tag icon as `lib/arm64-v8a/libhwa_tag_icon.so`.
* Result: 100% self-contained execution solely from installing the XAPK, with no extra files needed. **Even without USB debugging or a PC**, installing the distributed XAPK via the companion app (Muse Dash Mod Assistant)'s XAPK installer makes it work right away.

---

## 7. Permanent Preservation of DLC Assets (The Abandonware Engine)

When a Unity IL2CPP game dynamically downloads assets from an official CDN, shutting down service loses all DLC assets.
* **Solution**: Package `files/UnityCache` and `files/com.unity.addressables` downloaded on device into a `patch.632...obb` tar archive.
* **Unattended restore (`cacheRestore.ts`)**: At script load (`onCreate`), a low-level JS tar stream parser automatically restores assets into `files/`.
* **Prevent expiration**: Automatically refresh `__info` timestamps on every launch to defeat Unity Cache's 150-day unused eviction.

---

## 8. Inter-Process Song Sync Bridge (Assistant App IPC)

Builds a `ContentProvider` bridge with the companion app (Muse Dash Mod Assistant) so users can add new custom songs on mobile without a PC:
* At game launch, BMS/audio/jacket files downloaded through the assistant app's `SongProvider` are quickly and safely synced into `files/hwa/` over Java IPC.
* Establishes a complete mobile-standalone custom song ecosystem without violating Scoped Storage security policies.

---

## 9. Summary & Conclusion

> **"When MelonLoader hits a dead end in Android IL2CPP modding, the answer is a Frida Gadget cloned package (`com.prpr.musedash.mod`) + `script` hot-reload mode + `frida-il2cpp-bridge`."**

On unrooted stock devices, this architecture delivers:
1. 100% preservation of official saves,
2. A standalone custom chart engine,
3. A real-time hot-reload dev environment,
4. A high-level hooking pipeline on par with C# Harmony, and
5. Permanent offline preservation (Abandonware) infrastructure surviving official server shutdowns,

making it the strongest existing strategy for Android Unity modding.
