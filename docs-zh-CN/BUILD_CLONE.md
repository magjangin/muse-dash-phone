[한국어](../docs/BUILD_CLONE.md) · [English](../docs-en/BUILD_CLONE.md) · [日本語](../docs-ja/BUILD_CLONE.md) · [简体中文](BUILD_CLONE.md)

> 本文档为韩语原版的翻译。

# 制作克隆包 (`com.prpr.musedash.mod`)

不改动原版游戏，**将自己设备上已安装的 Muse Dash 仅修改包名后额外安装一份副本**。往副本中放入 Frida Gadget 来运行 `mod.js`。无需 Root。

> **通常 [install/install.bat](../install/install.bat) 会自动完成以下全部步骤。** 本文档供手动复现脚本步骤或排查问题时查看。

> 本仓库不包含游戏 APK、OBB 或原生库。请全部**直接从自己设备中提取**。切勿将制作的克隆 APK 分发给他人。

## 准备工作

| 工具 | 已验证版本 |
|---|---|
| Muse Dash Android | **6.8.0 (`versionCode 632`), `arm64-v8a`** — 其他版本 RVA 不同无法运行 |
| Java | 17 及以上 |
| [apktool](https://apktool.org/) | 3.0.3 |
| [uber-apk-signer](https://github.com/patrickfav/uber-apk-signer) | 1.3.0 |
| [Frida Gadget](https://github.com/frida/frida/releases) | 17.24.3 (`frida-gadget-17.24.3-android-arm64.so.xz`) |
| adb | Android platform-tools |

## 1. 从设备导出 APK 与 OBB

```bash
adb shell pm path com.prpr.musedash
```

```bash
adb pull /data/app/<上面输出的路径>/base.apk musedash.apk
```

OBB（约 2 GB）只需在设备内部复制一份（第 7 步）。

## 2. 反编译

```bash
java -jar apktool_3.0.3.jar d -f -o decoded musedash.apk
```

## 3. 修改包名 (`decoded/AndroidManifest.xml`)

为了与原版并存安装，将以下字段中的 `com.prpr.musedash` 改为 `com.prpr.musedash.mod`：

- `<manifest package="...">`
- 所有 `android:authorities="com.prpr.musedash.…"`（防止 Provider 冲突）
- 如 `com.prpr.musedash.permission.…` 等应用专用 permission 名称
- 包含包名的 `android:taskAffinity`、深链 `android:host`

不要修改 `com.prpr.musedash.wxapi.*` 这类**类名**（必须与 smali 路径对应）。

## 4. 插入 Gadget 加载代码

在 `decoded/smali_classes2/com/unity3d/player/UnityPlayerActivity.smali` 的 `onCreate` 最前面（`.annotation` 块紧接着后面）添加：

```smali
    const-string v0, "frida-gadget"

    invoke-static {v0}, Ljava/lang/System;->loadLibrary(Ljava/lang/String;)V
```

（`onCreate` 本身就是 `.locals 2` 及以上，可直接使用 `v0`。）

## 5. 放入 Gadget 库与配置

```
decoded/lib/arm64-v8a/libfrida-gadget.so          ← 解压出的 frida-gadget-17.24.3-android-arm64.so
decoded/lib/arm64-v8a/libfrida-gadget.config.so   ← 本仓库的 gadget/libfrida-gadget.config.json
```

配置采用 **script 模式**。应用启动时会执行 `files/mod.js`，文件改动时会自动重载 (`on_change: reload`)。无需连接 PC。

## 6. 重打包、签名、安装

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

## 7. 复制 OBB

```bash
adb shell "mkdir -p /sdcard/Android/obb/com.prpr.musedash.mod && cp /sdcard/Android/obb/com.prpr.musedash/main.632.com.prpr.musedash.obb /sdcard/Android/obb/com.prpr.musedash.mod/main.632.com.prpr.musedash.mod.obb"
```

后续步骤（放入模组脚本与曲目）请看 [README](../README.zh-CN.md#-安装方法)。

## 踩过的坑

- **混用两个 adb 会导致设备 offline。** 模拟器（Nox 等）自带的 adb 会与 platform-tools 的 adb 发生服务端版本冲突。只使用其中一个。
- **在 Git Bash 中执行 `adb shell ls /sdcard/...`** 会把路径转换成 `C:/Program Files/Git/sdcard`。请加上前缀 `MSYS_NO_PATHCONV=1`。
- 如果把 Gadget 设为 listen 模式 (`on_load: wait`)，PC 会话一断 Hook 就会消失。常驻模组适合用 script 模式。
- 由于签名与原版不同，不要指望在克隆版上登录 Google Play 游戏或同步云存档。克隆版仅供离线实验。
