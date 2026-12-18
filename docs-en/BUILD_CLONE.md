[한국어](../docs/BUILD_CLONE.md) · [English](BUILD_CLONE.md) · [日本語](../docs-ja/BUILD_CLONE.md) · [简体中文](../docs-zh-CN/BUILD_CLONE.md)

> This is a translation of the Korean document.

# Building a Cloned Package (`com.prpr.musedash.mod`)

Leaving the original game untouched, **install a second copy of Muse Dash from your own device with only its package name changed.** Inject Frida Gadget into the clone to run `mod.js`. Root is not required.

> **Normally [install/install.bat](../install/install.bat) automates every step below.** Read this document to follow what the script does by hand or to troubleshoot.

> This repository contains no game APKs, OBBs, or libraries. Pull everything **directly from your own device.** Never distribute cloned APKs you create.

## Prerequisites

| Tool | Verified Version |
|---|---|
| Muse Dash Android | **6.8.0 (`versionCode 632`), `arm64-v8a`** — other versions have different RVAs and will not work |
| Java | 17 or later |
| [apktool](https://apktool.org/) | 3.0.3 |
| [uber-apk-signer](https://github.com/patrickfav/uber-apk-signer) | 1.3.0 |
| [Frida Gadget](https://github.com/frida/frida/releases) | 17.24.3 (`frida-gadget-17.24.3-android-arm64.so.xz`) |
| adb | Android platform-tools |

## 1. Pull APK & OBB from Device

```bash
adb shell pm path com.prpr.musedash
```

```bash
adb pull /data/app/<path printed above>/base.apk musedash.apk
```

The OBB (~2 GB) only needs to be copied on-device (Step 7).

## 2. Decode

```bash
java -jar apktool_3.0.3.jar d -f -o decoded musedash.apk
```

## 3. Change Package Name (`decoded/AndroidManifest.xml`)

To install side-by-side with the original, change `com.prpr.musedash` to `com.prpr.musedash.mod` in:

- `<manifest package="...">`
- Every `android:authorities="com.prpr.musedash.…"` (avoids provider conflicts)
- App-specific permission names such as `com.prpr.musedash.permission.…`
- Any `android:taskAffinity` or deep-link `android:host` containing the package name

Do NOT change **class names** such as `com.prpr.musedash.wxapi.*` (must match smali paths).

## 4. Insert Gadget Loader Code

Add at the very top of `onCreate` (right after the `.annotation` block) in `decoded/smali_classes2/com/unity3d/player/UnityPlayerActivity.smali`:

```smali
    const-string v0, "frida-gadget"

    invoke-static {v0}, Ljava/lang/System;->loadLibrary(Ljava/lang/String;)V
```

(`onCreate` already has `.locals 2` or higher, so `v0` can be used directly.)

## 5. Add Gadget Library & Config

```
decoded/lib/arm64-v8a/libfrida-gadget.so          ← extracted frida-gadget-17.24.3-android-arm64.so
decoded/lib/arm64-v8a/libfrida-gadget.config.so   ← gadget/libfrida-gadget.config.json from this repo
```

The config uses **script mode**. On app launch it executes `files/mod.js`, and reloads automatically whenever the file changes (`on_change: reload`). No PC tethering needed.

## 6. Rebuild, Sign, Install

```bash
java -jar apktool_3.0.3.jar b -o musedash_mod_unsigned.apk decoded
```

```bash
keytool -genkeypair -keystore modtest.keystore -alias modtest -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=modtest"
```

```bash
java -jar uber-apk-signer-1.3.0.jar -a musedash_mod_unsigned.apk --ks modtest.keystore --ksAlias modtest -o out
```

```bash
adb install out/musedash_mod_unsigned-aligned-signed.apk
```

## 7. Copy OBB

```bash
adb shell "mkdir -p /sdcard/Android/obb/com.prpr.musedash.mod && cp /sdcard/Android/obb/com.prpr.musedash/main.632.com.prpr.musedash.obb /sdcard/Android/obb/com.prpr.musedash.mod/main.632.com.prpr.musedash.mod.obb"
```

For subsequent steps (pushing mod script and songs), see [README](../README.en.md#-installation).

## Pitfalls Encountered

- **Mixing two `adb` binaries turns devices `offline`.** If an emulator (Nox, etc.) runs its own `adb`, its server version conflicts with platform-tools `adb`. Use only one.
- **In Git Bash, `adb shell ls /sdcard/...`** rewrites paths to `C:/Program Files/Git/sdcard`. Prefix with `MSYS_NO_PATHCONV=1`.
- Using Gadget in `listen` mode (`on_load: wait`) drops hooks when the PC session closes. `script` mode fits a standing mod.
- Because the signature differs from the original, do not expect Google Play Games sign-in or cloud saves on the clone. The clone is for offline experimentation.
