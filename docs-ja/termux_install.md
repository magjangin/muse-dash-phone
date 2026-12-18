[한국어](../docs/termux_install.md) · [English](../docs-en/termux_install.md) · [日本語](termux_install.md) · [简体中文](../docs-zh-CN/termux_install.md)

> このドキュメントは韓国語版の翻訳です。

# Termux 単体インストールガイドおよびアーキテクチャ

> **目標:** PC（Windows）に接続せず、Android 端末単体環境（Termux）上で正規 Muse Dash APK を抽出し、Frida Gadget クローン Mod パッケージ（`com.prpr.musedash.mod`）をビルド・インストール・構成する方法を案内します。

> **参考:** 自動化スクリプト（`install/install-termux.sh`）はまだリポジトリに含まれていません。Termux で進める際は、以下の必須ツールとワイヤレスデバッグ手順をもとに [手動クローンビルド手順 (BUILD_CLONE.md)](BUILD_CLONE.md) のステップを直接実行してください。

---

## 1. 概要

Termux は Android aarch64（ARM64）ネイティブ Linux 環境、Java ランタイム（OpenJDK）、プラットフォームツール（`android-tools`）をサポートしているため、PC 用 PowerShell インストールスクリプト（`install/install.ps1`）が行う抽出・パッチ・署名・OBB コピーの各工程を、ワイヤレスデバッグ経由でスマートフォン単体でも実行できます。

---

## 2. 必須ツールチェーンと Termux パッケージ対応表

| 機能ステップ | PC (PowerShell) 環境 | Termux (Android Bash) 環境 | インストール / 取得方法 |
| --- | --- | --- | --- |
| **Java ランタイム** | システム JDK (`java.exe`) | OpenJDK 17 / 21 | `pkg install openjdk-17` |
| **逆コンパイル / 再ビルド** | `apktool.jar` | `apktool.jar` (aarch64 内蔵) | GitHub Releases から `curl` ダウンロード + `java -jar` |
| **整列 & 署名** | `uber-apk-signer.jar` / `zipalign` | `uber-apk-signer.jar` | GitHub Releases から `curl` ダウンロード + `java -jar` |
| **展開 (xz)** | Java ソース (`Unxz.java`) をコンパイル実行 | `unxz` (ネイティブ) | `pkg install xz-utils`（1 行で `.xz` を展開） |
| **Gadget ダウンロード** | GitHub Releases `curl` | `curl -L` | `pkg install curl` |
| **正規 APK 抽出** | `adb shell pm path` + `adb pull` | `adb pull` | ワイヤレスデバッグ ADB で抽出 |
| **APK インストール** | `adb install -r` | `adb install -r` | ワイヤレスデバッグ ADB でインストール |

---

## 3. 主な技術課題と解決策（Gotchas & Solutions）

### ① Scoped Storage 制約（`/sdcard/Android/obb/` への書き込み）
- **問題:** Android 11 以降では、一般アプリ（Termux を含む）が `/sdcard/Android/obb/` や `/sdcard/Android/data/` に直接ファイルを作成・コピーすることがシステムレベルでブロックされます。
- **解決:** **ワイヤレスデバッグ（Wireless Debugging - 非ルート推奨）**
  - Android の「開発者向けオプション」で「ワイヤレスデバッグ」を有効にし、Termux から `adb pair`、`adb connect localhost:<port>` でセルフ ADB ループバック接続を行います。
  - PC 接続と 100% 同一の権限（`shell` UID）を取得できるため、OBB コピーおよびバックグラウンドの無人 `adb install -r` が即座に可能になります。

### ② Gadget 展開の簡素化
- Termux では Linux 標準の `xz-utils` がサポートされているため：
  ```bash
  curl -L -o libfrida-gadget.so.xz https://github.com/frida/frida/releases/download/17.24.3/frida-gadget-17.24.3-android-arm64.so.xz
  unxz libfrida-gadget.so.xz
  ```
  わずか 2 行で完全に解決できます。

---

## 4. Termux 手動インストールフロー

> 現在、ワンクリックの `install/install-termux.sh` ファイルは配布されていません。以下の順序で必須パッケージをインストールし、ワイヤレスデバッグを接続した上で [BUILD_CLONE.md](BUILD_CLONE.md) のコマンドを実行してください。

```bash
# 1. 必須パッケージのインストール
pkg update && pkg install openjdk-17 android-tools xz-utils curl git

# 2. リポジトリのクローンおよび mod.js ビルド（または GitHub Releases から mod.js をダウンロード）
git clone https://github.com/magjangin/muse-dash-phone.git
cd muse-dash-phone

# 3. ワイヤレスデバッグのペアリングおよび接続（開発者向けオプション -> ワイヤレスデバッグ）
adb pair localhost:<ペアリングポート>
adb connect localhost:<接続ポート>
```

接続後は [BUILD_CLONE.md](BUILD_CLONE.md) のステップ 1〜7（`adb shell pm path`, `apktool`, `AndroidManifest.xml`/`smali` 修正, `uber-apk-signer`, `adb install`, OBB コピー）をそのまま実行し、`mod.js` を `/sdcard/Android/data/com.prpr.musedash.mod/files/mod.js` に配置すれば完了です。
