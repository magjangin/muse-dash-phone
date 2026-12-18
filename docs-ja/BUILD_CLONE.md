[한국어](../docs/BUILD_CLONE.md) · [English](../docs-en/BUILD_CLONE.md) · [日本語](BUILD_CLONE.md) · [简体中文](../docs-zh-CN/BUILD_CLONE.md)

> このドキュメントは韓国語版の翻訳です。

# 複製パッケージ (`com.prpr.musedash.mod`) の作成

元のゲームには触れず、**自分の端末にインストールされた Muse Dash をパッケージ名だけ変えてもう 1 つ別途インストール**します。複製版に Frida Gadget を入れて `mod.js` を実行します。root 化は不要です。

> **通常は [install/install.bat](../install/install.bat) が以下の手順をすべて自動で行います。** このドキュメントはスクリプトの処理を手作業で辿るときやトラブルシュート時に参照してください。

> このリポジトリにはゲーム APK・OBB・ライブラリは含まれていません。すべて**ご自身の端末から直接**取り出して使ってください。作成した複製 APK を他人に配布しないでください。

## 準備物

| ツール | 確認済みバージョン |
|---|---|
| Muse Dash Android | **6.8.0 (`versionCode 632`), `arm64-v8a`** — 他バージョンでは RVA が異なり動作しない |
| Java | 17 以上 |
| [apktool](https://apktool.org/) | 3.0.3 |
| [uber-apk-signer](https://github.com/patrickfav/uber-apk-signer) | 1.3.0 |
| [Frida Gadget](https://github.com/frida/frida/releases) | 17.24.3 (`frida-gadget-17.24.3-android-arm64.so.xz`) |
| adb | Android platform-tools |

## 1. 端末から APK・OBB を取り出す

```bash
adb shell pm path com.prpr.musedash
```

```bash
adb pull /data/app/<上記で出たパス>/base.apk musedash.apk
```

OBB（約 2 GB）は端末内でコピーするだけで足ります（ステップ 7）。

## 2. デコード

```bash
java -jar apktool_3.0.3.jar d -f -o decoded musedash.apk
```

## 3. パッケージ名の変更 (`decoded/AndroidManifest.xml`)

オリジナルと並べてインストールするため、以下の値に含まれる `com.prpr.musedash` を `com.prpr.musedash.mod` に変更します。

- `<manifest package="...">`
- すべての `android:authorities="com.prpr.musedash.…"`（provider 衝突防止）
- `com.prpr.musedash.permission.…` のようなアプリ固有 permission 名
- `android:taskAffinity`、ディープリンク `android:host` のうちパッケージ名が入ったもの

`com.prpr.musedash.wxapi.*` のような**クラス名**は変えません（smali パスと一致する必要があるため）。

## 4. Gadget ロードコードの挿入

`decoded/smali_classes2/com/unity3d/player/UnityPlayerActivity.smali` の `onCreate` 先頭（`.annotation` ブロック直後）に追加:

```smali
    const-string v0, "frida-gadget"

    invoke-static {v0}, Ljava/lang/System;->loadLibrary(Ljava/lang/String;)V
```

（`onCreate` が `.locals 2` 以上なので `v0` をそのまま使えます。）

## 5. Gadget ライブラリ・設定の配置

```
decoded/lib/arm64-v8a/libfrida-gadget.so          ← 展開した frida-gadget-17.24.3-android-arm64.so
decoded/lib/arm64-v8a/libfrida-gadget.config.so   ← このリポジトリの gadget/libfrida-gadget.config.json
```

設定は **script モード**です。アプリ起動時に `files/mod.js` を実行し、ファイルが変わると再読み込みします (`on_change: reload`)。PC に繋ぎっぱなしにする必要はありません。

## 6. リビルド・署名・インストール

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

## 7. OBB コピー

```bash
adb shell "mkdir -p /sdcard/Android/obb/com.prpr.musedash.mod && cp /sdcard/Android/obb/com.prpr.musedash/main.632.com.prpr.musedash.obb /sdcard/Android/obb/com.prpr.musedash.mod/main.632.com.prpr.musedash.mod.obb"
```

以降の手順（MOD スクリプト・曲の配置）は [README](../README.ja.md#-インストール方法) をご覧ください。

## 詰まった点

- **2 つの adb を混ぜると端末が offline になります。** エミュレータ（Nox 等）が独自の adb を起動していると platform-tools の adb とサーバーバージョンが衝突します。1 つだけ使ってください。
- **Git Bash で `adb shell ls /sdcard/...`** を実行するとパスが `C:/Program Files/Git/sdcard` に変換されます。`MSYS_NO_PATHCONV=1` を付けてください。
- Gadget を listen モード (`on_load: wait`) で使うと PC セッションが切れた際にフックも消えます。常時 MOD には script モードが適しています。
- 署名がオリジナルと異なるため、複製版での Google Play ゲームログイン・クラウドセーブは期待しないでください。複製版はオフライン実験用です。
