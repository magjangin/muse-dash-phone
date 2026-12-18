[한국어](../docs/termux_install.md) · [English](termux_install.md) · [日本語](../docs-ja/termux_install.md) · [简体中文](../docs-zh-CN/termux_install.md)

> This is a translation of the Korean document.

# Termux Standalone Installation Guide and Architecture

> **Goal:** Explain how to extract the official Muse Dash APK and build, install, and configure the Frida Gadget clone mod package (`com.prpr.musedash.mod`) directly on an Android device using Termux, without a Windows PC.

> **Note:** An automation script (`install/install-termux.sh`) is not yet included in the repository. When setting up on Termux, follow the manual steps in [Manual Clone Build Procedure (BUILD_CLONE.md)](BUILD_CLONE.md) using the required tools and Wireless Debugging workflow below.

---

## 1. Overview

Because Termux provides a native Android aarch64 (ARM64) Linux environment, Java runtime (OpenJDK), and platform tools (`android-tools`), the same extraction, patching, signing, and OBB copy workflow performed by the PC PowerShell script (`install/install.ps1`) can be carried out directly on the phone over Wireless Debugging.

---

## 2. Required Toolchain and Termux Package Mapping

| Stage | PC (PowerShell) Environment | Termux (Android Bash) Environment | Installation / Acquisition |
| --- | --- | --- | --- |
| **Java Runtime** | System JDK (`java.exe`) | OpenJDK 17 / 21 | `pkg install openjdk-17` |
| **Decompile / Rebuild** | `apktool.jar` | `apktool.jar` (built-in aarch64 support) | Download from GitHub Releases via `curl` + `java -jar` |
| **Align & Sign** | `uber-apk-signer.jar` / `zipalign` | `uber-apk-signer.jar` | Download from GitHub Releases via `curl` + `java -jar` |
| **Decompress (xz)** | Compile & run Java source (`Unxz.java`) | `unxz` (native) | `pkg install xz-utils` (decompress `.xz` in one line) |
| **Gadget Download** | GitHub Releases `curl` | `curl -L` | `pkg install curl` |
| **Official APK Pull** | `adb shell pm path` + `adb pull` | `adb pull` | Pull via Wireless Debugging ADB |
| **APK Install** | `adb install -r` | `adb install -r` | Install via Wireless Debugging ADB |

---

## 3. Key Technical Challenges and Solutions (Gotchas & Solutions)

### 1. Scoped Storage Restrictions (Writing to `/sdcard/Android/obb/`)
- **Problem:** On Android 11+, regular apps (including Termux) are blocked at the system level from directly creating or copying files into `/sdcard/Android/obb/` or `/sdcard/Android/data/`.
- **Solution:** **Wireless Debugging (Recommended, No Root Required)**
  - Enable "Wireless debugging" in Android Developer Options and establish a loopback self-ADB connection from Termux via `adb pair` and `adb connect localhost:<port>`.
  - This grants the exact same privileges (`shell` UID) as a PC USB connection, enabling immediate OBB copying and background unattended `adb install -r`.

### 2. Simplifying Gadget Decompression
- Since Termux supports standard Linux `xz-utils`:
  ```bash
  curl -L -o libfrida-gadget.so.xz https://github.com/frida/frida/releases/download/17.24.3/frida-gadget-17.24.3-android-arm64.so.xz
  unxz libfrida-gadget.so.xz
  ```
  Two lines solve it cleanly.

---

## 4. Termux Manual Installation Flow

> No one-click `install/install-termux.sh` file is currently distributed. Install the required packages and connect Wireless Debugging in the order below, then run the commands in [BUILD_CLONE.md](BUILD_CLONE.md).

```bash
# 1. Install required packages
pkg update && pkg install openjdk-17 android-tools xz-utils curl git

# 2. Clone repository and build mod.js (or download mod.js from GitHub Releases)
git clone https://github.com/magjangin/muse-dash-phone.git
cd muse-dash-phone

# 3. Pair and connect Wireless Debugging (Developer Options -> Wireless debugging)
adb pair localhost:<pairing_port>
adb connect localhost:<connect_port>
```

Once connected, follow Steps 1–7 of [BUILD_CLONE.md](BUILD_CLONE.md) (`adb shell pm path`, `apktool`, `AndroidManifest.xml`/`smali` edits, `uber-apk-signer`, `adb install`, OBB copy) verbatim, and place `mod.js` into `/sdcard/Android/data/com.prpr.musedash.mod/files/mod.js`.
