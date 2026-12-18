[한국어](../docs/modder_cookbook_step_by_step.md) · [English](modder_cookbook_step_by_step.md) · [日本語](../docs-ja/modder_cookbook_step_by_step.md) · [简体中文](../docs-zh-CN/modder_cookbook_step_by_step.md)

> This is a translation of the Korean document.

# [Practical Cookbook] Android Unity IL2CPP Modding Master Guide: End-to-End from Device Setup to PC Mod Porting & Code Snippets

**Android Unity IL2CPP Modding Step-by-Step Practical Cookbook: From Device Setup to PC Mod Porting with Concrete Code Snippets**

- **Author:** Hwapyeong (화영왕)
- **Target Audience:** "Modders trying Android modding for the first time, or porting a PC mod (MelonLoader/BepInEx) to mobile"
- **Prerequisites:** Android smartphone, USB cable, PC (Windows/Linux/macOS), Node.js, Java (JDK)

---

## 📌 Entire Workflow at a Glance (TL;DR)

```
[Step 1: Phone Setup]       ➔ Enable Developer Options & USB Debugging (connect PC via adb)
       ▼
[Step 2: Pull App]          ➔ Copy official APK and OBB from phone to PC with adb pull
       ▼
[Step 3: Static Analysis]   ➔ Recover C# layout (dump.cs/DummyDll) via Il2CppDumper & match PC mod
       ▼
[Step 4: Inject Gadget]     ➔ Add 1 line in UnityPlayerActivity.smali + place libfrida-gadget.so + package .mod clone
       ▼
[Step 5: Port Mod]          ➔ Translate PC Harmony (C#) 1:1 into frida-il2cpp-bridge (TS) snippets
       ▼
[Step 6: Hot Reload]        ➔ Apply live in 0.5s without restarting the game via one line: adb push mod.js!
```

---

## STEP 1. Prepare Smartphone & Connect USB Debugging

Enable USB debugging so your PC and smartphone can communicate.

1. **Enable Developer Options**:
   * On your phone, go to `Settings` ➔ `About phone` ➔ `Software information` ➔ **tap `Build number` 7 times in a row**.
   * Confirm the `"Developer mode has been turned on"` notification.
2. **Enable USB Debugging**:
   * Go to `Settings` ➔ `Developer options` ➔ **turn `USB debugging` ON**.
3. **Connect to PC & Authorize**:
   * Connect the smartphone to your PC via USB cable.
   * When `"Allow USB debugging?"` pops up on your phone, **check `"Always allow from this computer"` and tap [Allow]**.
4. **Verify Connection (PC Terminal)**:
   ```bash
   adb devices
   ```
   * Example output:
     ```text
     List of devices attached
     R3CN10XXXXX    device
     ```
   * If `unauthorized` shows, re-check the prompt on the phone screen; if `offline`, reconnect the cable.

---

## STEP 2. Pull Official APK & OBB Files from Device

Copy the target app's APK and large assets (OBB) from the device to your PC workspace.

```bash
# 1. Search the target app's package name (e.g., musedash)
adb shell pm list packages | grep musedash
# Output: package:com.prpr.musedash

# 2. Check the internal path where the APK is installed
adb shell pm path com.prpr.musedash
# Output: package:/data/app/~~.../com.prpr.musedash-.../base.apk

# 3. Download the APK to PC
adb pull /data/app/~~.../com.prpr.musedash-.../base.apk ./com.prpr.musedash_v6.8.0.apk

# 4. If OBB files exist, pull OBB too
adb pull /sdcard/Android/obb/com.prpr.musedash/ ./obb_backup/
```

---

## STEP 3. Static Analysis & IL2CPP Symbol Dump (Recovering C# Structure)

Because IL2CPP compiles C# code into C++ native machine code, you must dump metadata to inspect internal structure.

### 3.1 Unpack APK & Extract Key Files
```bash
# Decompile APK using apktool
apktool d com.prpr.musedash_v6.8.0.apk -o apk_decoded
```
Locate these two files in the decompiled folder:
1. Native engine binary: `apk_decoded/lib/arm64-v8a/libil2cpp.so`
2. Metadata file: `apk_decoded/assets/bin/Data/Managed/Metadata/global-metadata.dat`

### 3.2 Run Il2CppDumper
Launch `Il2CppDumper.exe` and supply paths to the two files above.
* **Key generated outputs**:
  * `dump.cs`: C# skeleton containing every class, struct, method signature, field offset, and memory address (RVA) in the game.
  * `DummyDll/`: Fake C# DLLs (`Assembly-CSharp.dll`, etc.) you can inspect in ILSpy or dnSpy.

> **💡 Analysis Tip:**  
> Search `dump.cs` for class names (e.g., `GameLogic.GameTouchPlay`) and method names (`TouchResult`) used in the PC mod source code. Over 95% of class and method structures are identical in the mobile build!

---

## STEP 4. Inject Frida Gadget & Side-by-Side Clone Packaging

Now inject the library so the app starts the Frida runtime itself, and clone the package name to preserve official save data.

### 4.1 Inject Loader into Smali Entry Point
Open `apk_decoded/smali/com/unity3d/player/UnityPlayerActivity.smali` in a text editor.  
Insert these **2 lines** at the start of `.method protected onCreate(Landroid/os/Bundle;)V` (right after annotations):

```smali
# Inside UnityPlayerActivity.smali -> onCreate method
.method protected onCreate(Landroid/os/Bundle;)V
    .locals 2

    # [Injected start] Force-load Frida Gadget
    const-string v0, "frida-gadget"
    invoke-static {v0}, Ljava/lang/System;->loadLibrary(Ljava/lang/String;)V
    # [Injected end]

    invoke-super {p0, p1}, Landroid/app/Activity;->onCreate(Landroid/os/Bundle;)V
    ...
```

### 4.2 Place Frida Gadget Binary & Config
1. Download `frida-gadget-<version>-android-arm64.so.xz` from [official Frida Releases](https://github.com/frida/frida/releases) and extract it.
2. Rename it to `libfrida-gadget.so` and copy into `apk_decoded/lib/arm64-v8a/`.
3. Create `libfrida-gadget.config.so` in the same folder with this JSON:

```json
{
  "interaction": {
    "type": "script",
    "path": "/storage/emulated/0/Android/data/com.prpr.musedash.mod/files/mod.js",
    "on_change": "reload"
  }
}
```
> **⚠️ Note:** During Android packaging, files without a `.so` extension are dropped from the native lib directory, so the config filename MUST end with `.config.so`.

### 4.3 Configure Side-by-Side Cloned Package (`AndroidManifest.xml`)
Modify so it can be installed alongside the official app (`com.prpr.musedash`) without conflict:
1. `package="com.prpr.musedash"` ➔ `package="com.prpr.musedash.mod"`
2. Append `.mod` to `android:authorities="...value..."` inside every `<provider>` tag (prevents duplicate provider error).
3. Update any push services or permission tags naming the package to `.mod`.

### 4.4 Rebuild, Sign & Install on Device
```bash
# 1. Rebuild APK
apktool b apk_decoded -o modded_unsigned.apk

# 2. Sign (uber-apk-signer or apksigner)
uber-apk-signer -a modded_unsigned.apk --allowResign -o ./dist

# 3. Copy official OBB to cloned package folder
adb shell mkdir -p /sdcard/Android/obb/com.prpr.musedash.mod/
adb push ./obb_backup/main.632.com.prpr.musedash.obb /sdcard/Android/obb/com.prpr.musedash.mod/main.632.com.prpr.musedash.mod.obb

# 4. Install cloned mod app
adb install -r ./dist/modded_unsigned-aligned-debugSigned.apk
```

---

## STEP 5. Core Snippets for Porting PC Mod (C#) to Frida (TS)

Patterns for translating MelonLoader/Harmony C# code 1:1 into `frida-il2cpp-bridge` TypeScript.

### Initial Project Setup (PC Workspace)
```bash
mkdir my-mod && cd my-mod
npm init -y
npm install frida-il2cpp-bridge frida-java-bridge
npm install --save-dev frida-compile @types/frida-gum
```

---

### [Pattern 1] Harmony Postfix (Override Return Value / Always Return True)
* **Use case:** When you want a boolean getter (like autoplay status) to always pass as `true`.

**PC C# (Harmony):**
```csharp
[HarmonyPatch(typeof(DBSkill), "get_isAutoPlay")]
public class AutoPlayPatch {
    public static void Postfix(ref bool __result) {
        __result = true; // always autoplay
    }
}
```

**Android TypeScript (Frida Gadget):**
```typescript
import "frida-il2cpp-bridge";

Il2Cpp.perform(() => {
    const DBSkill = Il2Cpp.domain.assembly("Assembly-CSharp").image.class("Assets.Scripts.Database.DBSkill");
    
    // Hook get_isAutoPlay method
    DBSkill.method("get_isAutoPlay").implementation = function () {
        // Always return true without calling original
        return true;
    };
});
```

---

### [Pattern 2] Harmony Prefix (Modify Input Arguments & Force Top Judgment)
* **Use case:** When promoting note hit judgment (`Miss`/`Cool`/`Great`) to `Perfect` in real time.

**PC C# (Harmony):**
```csharp
[HarmonyPatch(typeof(GameTouchPlay), "TouchResult")]
public class PerfectPatch {
    public static void Prefix(ref int idx, ref bool isTouch, ref bool isLongPress) {
        // Modify args or preprocess
    }
    public static void Postfix(ref int __result) {
        __result = 4; // Force Perfect judgment
    }
}
```

**Android TypeScript (Frida Gadget):**
```typescript
Il2Cpp.perform(() => {
    const GameTouchPlay = Il2Cpp.domain.assembly("Assembly-CSharp").image.class("GameLogic.GameTouchPlay");
    
    GameTouchPlay.method("TouchResult").implementation = function (idx: number, isTouch: boolean, isLongPress: boolean) {
        // Call original if needed: const original = this.method("TouchResult").invoke(idx, isTouch, isLongPress);
        
        // 4 = return Perfect judgment
        return 4;
    };
});
```

---

### [Pattern 3] Read & Write Struct / Class Internal Fields (Memory Offset)
* **Use case:** When you need to force-overwrite an internal field on a class or struct instance.

**PC C# (Direct Access / Reflection):**
```csharp
// Force unlockLevel on MusicInfo instance to 0
musicInfo.unlockLevel = 0;
```

**Android TypeScript (Frida Gadget):**
```typescript
Il2Cpp.perform(() => {
    const MusicInfo = Il2Cpp.domain.assembly("Assembly-CSharp").image.class("MusicInfo");
    
    MusicInfo.method("Init").implementation = function (id: number) {
        // 1. Run original initialization first
        this.method("Init").invoke(id);
        
        // 2. Modify via high-level field accessor
        this.field("unlockLevel").value = 0;
        
        // Or write directly via low-level memory offset (check offset 0xDC in dump.cs)
        // this.handle.add(0xDC).writeS32(0);
    };
});
```

---

### [Pattern 4] Intercept Asset Loader & Inject External Files (Custom Asset/Chart)
* **Use case:** Intercepting built-in AssetBundle loads to supply a local BMS or external OGG audio.

**Android TypeScript (Frida Gadget):**
```typescript
Il2Cpp.perform(() => {
    const ResourcesManager = Il2Cpp.domain.assembly("Assembly-CSharp").image.class("ResourcesManager");
    
    // Specify generic or overloaded method
    const loadMethod = ResourcesManager.method("LoadFromName");
    
    loadMethod.implementation = function (assetName: Il2Cpp.String) {
        const name = assetName.content;
        
        // Is this a request for our custom song asset?
        if (name && name.startsWith("custom_chart_")) {
            console.log(`[Mod] Intercepting custom chart: ${name}`);
            // Return custom-created object pointer or memory object
            return getCustomStageInfo(name);
        }
        
        // Otherwise call original game loader
        return this.method("LoadFromName").invoke(assetName);
    };
});
```

---

### [Pattern 5] Invoke Android Native Java APIs (UI Toast / Hardware Video)
* **Use case:** Showing a native Android Toast message or using features outside Unity.

**Android TypeScript (Frida Gadget):**
```typescript
import Java from "frida-java-bridge";

// Enter Java runtime (in Frida 17+, import Java from frida-java-bridge)
Java.perform(() => {
    const Toast = Java.use("android.widget.Toast");
    const ActivityThread = Java.use("android.app.ActivityThread");
    
    const context = ActivityThread.currentApplication().getApplicationContext();
    
    // Show Toast message on UI thread
    Java.scheduleOnMainThread(() => {
        Toast.makeText(context, Java.use("java.lang.String").$new("Muse Dash mod loaded successfully!"), 1).show();
    });
});
```

---

## STEP 6. Blazing-Fast 0.5s Hot-Reload Dev Loop (The Holy Grail)

The biggest magic of this architecture is that **"compile → reinstall" disappears completely.**

### 1. Configure Build & Push Scripts
Add these shortcut scripts in `package.json`:

```json
{
  "scripts": {
    "build": "frida-compile src/index.ts -o dist/mod.js -c",
    "push": "npm run build && adb push dist/mod.js /sdcard/Android/data/com.prpr.musedash.mod/files/mod.js",
    "watch": "frida-compile src/index.ts -o dist/mod.js -w"
  }
}
```

### 2. Real Dev Workflow
1. Launch the game on your smartphone (the cloned app).
2. Edit and save TypeScript code on PC.
3. Run `npm run push` in terminal (elapsed time: **0.5 seconds**).
4. **Result:** Frida Gadget on the phone detects the file change and **immediately applies the new logic while the game stays running!**

---

## STEP 7. Final Distributable APK Packaging Without PC

Once development is complete and you distribute to other users, embed `mod.js` inside the APK itself so users don't need a PC or `adb`.

1. Rename and copy built `mod.js` to `apk_decoded/lib/arm64-v8a/libfrida-gadget.script.so`.
2. Update `libfrida-gadget.config.so` to use a relative path:
   ```json
   {
     "interaction": {
       "type": "script",
       "path": "libfrida-gadget.script.so",
       "on_change": "ignore"
     }
   }
   ```
3. Repackage with `apktool b apk_decoded` and sign for release ➔ **Complete standalone APK that runs the mod upon installation!**

---

## 💡 Summary: Just 3 Things Every Modder Should Remember

1. **In-App Entry:** One `System.loadLibrary("frida-gadget")` in `UnityPlayerActivity.onCreate` eliminates the non-root barrier.
2. **Cloned Package:** Add `.mod` to package name to coexist safely alongside official saves.
3. **Hot-Reload Dev:** With `on_change: reload`, one `adb push mod.js` updates the mod in 0.5 seconds.
