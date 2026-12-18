[한국어](termux_install.md) · [English](termux_install.en.md) · [日本語](termux_install.ja.md) · [简体中文](termux_install.zh-CN.md)

> 本文档为韩语原版的翻译。

# Termux 独立安装指南与架构说明

> **目标：** 介绍如何在不连接 PC（Windows）的情况下，直接在 Android 设备本地（Termux）提取正版 Muse Dash APK，并构建、安装和配置 Frida Gadget 克隆版 Mod 包（`com.prpr.musedash.mod`）。

> **说明：** 自动化脚本（`install/install-termux.sh`）暂未包含在仓库中。在 Termux 中操作时，请依据下述必备工具和无线调试流程，直接按 [手动克隆构建流程 (BUILD_CLONE.zh-CN.md)](BUILD_CLONE.zh-CN.md) 中的步骤执行。

---

## 1. 概述

由于 Termux 支持 Android aarch64 (ARM64) 原生 Linux 环境、Java 运行时（OpenJDK）及平台工具（`android-tools`），PC 端 PowerShell 安装脚本（`install/install.ps1`）所执行的提取、修补、签名、OBB 复制流程同样可以通过无线调试直接在手机本地完成。

---

## 2. 必备工具链与 Termux 软件包映射

| 功能阶段 | PC (PowerShell) 环境 | Termux (Android Bash) 环境 | 安装 / 获取方式 |
| --- | --- | --- | --- |
| **Java 运行时** | 系统 JDK (`java.exe`) | OpenJDK 17 / 21 | `pkg install openjdk-17` |
| **反编译 / 重打包** | `apktool.jar` | `apktool.jar` (内置 aarch64 支持) | 通过 `curl` 从 GitHub Releases 下载 + `java -jar` |
| **对齐与签名** | `uber-apk-signer.jar` / `zipalign` | `uber-apk-signer.jar` | 通过 `curl` 从 GitHub Releases 下载 + `java -jar` |
| **解压 (xz)** | 编译运行 Java 源码 (`Unxz.java`) | `unxz` (原生) | `pkg install xz-utils`（一行解压 `.xz`） |
| **Gadget 下载** | GitHub Releases `curl` | `curl -L` | `pkg install curl` |
| **正版 APK 提取** | `adb shell pm path` + `adb pull` | `adb pull` | 通过无线调试 ADB 提取 |
| **APK 安装** | `adb install -r` | `adb install -r` | 通过无线调试 ADB 安装 |

---

## 3. 核心技术难点与解决方案 (Gotchas & Solutions)

### ① 分区存储（Scoped Storage）限制（写入 `/sdcard/Android/obb/`）
- **问题：** 在 Android 11+ 上，普通应用（包括 Termux）在系统层面被禁止直接向 `/sdcard/Android/obb/` 或 `/sdcard/Android/data/` 创建或复制文件。
- **解决：** **无线调试（Wireless Debugging - 推荐，免 Root）**
  - 在 Android 开发者选项中开启“无线调试”，并在 Termux 中使用 `adb pair`、`adb connect localhost:<port>` 建立本机 ADB 回环连接。
  - 由此可获得与 PC 连接 100% 相同的权限（`shell` UID），从而立即进行 OBB 复制与后台无人值守 `adb install -r`。

### ② 简化 Gadget 解压
- Termux 原生支持 Linux 标准的 `xz-utils`：
  ```bash
  curl -L -o libfrida-gadget.so.xz https://github.com/frida/frida/releases/download/17.24.3/frida-gadget-17.24.3-android-arm64.so.xz
  unxz libfrida-gadget.so.xz
  ```
  仅需两行即可完美解决。

---

## 4. Termux 手动安装流程

> 当前暂未提供一键式 `install/install-termux.sh` 文件。请按以下顺序安装必备软件包并连接无线调试，然后执行 [BUILD_CLONE.zh-CN.md](BUILD_CLONE.zh-CN.md) 中的命令。

```bash
# 1. 安装必备软件包
pkg update && pkg install openjdk-17 android-tools xz-utils curl git

# 2. 克隆仓库并构建 mod.js（或从 GitHub Releases 下载 mod.js）
git clone https://github.com/magjangin/muse-dash-phone.git
cd muse-dash-phone

# 3. 无线调试配对与连接（开发者选项 -> 无线调试）
adb pair localhost:<配对端口>
adb connect localhost:<连接端口>
```

连接后，按 [BUILD_CLONE.zh-CN.md](BUILD_CLONE.zh-CN.md) 的第 1–7 步（`adb shell pm path`、`apktool`、修改 `AndroidManifest.xml`/`smali`、`uber-apk-signer`、`adb install`、复制 OBB）原样执行，最后将 `mod.js` 放入 `/sdcard/Android/data/com.prpr.musedash.mod/files/mod.js` 即可。
