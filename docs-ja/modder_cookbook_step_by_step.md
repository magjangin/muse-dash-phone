[한국어](../docs/modder_cookbook_step_by_step.md) · [English](../docs-en/modder_cookbook_step_by_step.md) · [日本語](modder_cookbook_step_by_step.md) · [简体中文](../docs-zh-CN/modder_cookbook_step_by_step.md)

> このドキュメントは韓国語版の翻訳です。

# [実践クックブック] Android Unity IL2CPP モディングマスターガイド：端末接続から PC 版 MOD 移植までの全工程 & コードスニペット

**Android Unity IL2CPP Modding Step-by-Step Practical Cookbook: From Device Setup to PC Mod Porting with Concrete Code Snippets**

- **執筆者:** ファピョン (화영왕)
- **対象読者:** 「Android モディングに初めて挑戦する、または PC 版 MOD (MelonLoader/BepInEx) をモバイルへ移植したいモッダー」
- **準備物:** Android スマートフォン、USB ケーブル、PC (Windows/Linux/macOS)、Node.js、Java (JDK)

---

## 📌 一目でわかる全体ワークフロー (TL;DR)

```
[第1段階: 端末設定]   ➔ 開発者向けオプション & USB デバッグを有効化 (PC と adb 接続)
       ▼
[第2段階: アプリ抽出] ➔ adb pull でスマホから正規品 APK と OBB を PC へコピー
       ▼
[第3段階: 静的解析]   ➔ Il2CppDumper で C# 構造 (dump.cs/DummyDll) を復元し PC MOD と照合
       ▼
[第4段階: Gadget 注入]➔ UnityPlayerActivity.smali に 1 行追加 + libfrida-gadget.so 配置 + .mod 複製パッケージング
       ▼
[第5段階: MOD 移植]   ➔ PC の Harmony (C#) コードを frida-il2cpp-bridge (TS) スニペットへ 1:1 変換
       ▼
[第6段階: ホットリロード]➔ adb push mod.js たった 1 行でゲーム再起動なしに 0.5 秒でリアルタイム反映！
```

---

## STEP 1. スマートフォンの準備および USB デバッグ接続

PC とスマートフォンが通信できるよう USB デバッグを有効にします。

1. **開発者向けオプションの有効化**:
   * スマホの `設定` ➔ `端末情報` ➔ `ソフトウェア情報` ➔ **`ビルド番号` を 7 回連続タップ**。
   * 「開発者モードが有効になりました」通知を確認。
2. **USB デバッグをオンにする**:
   * `設定` ➔ `開発者向けオプション` ➔ **`USB デバッグ` をオン (ON)**。
3. **PC 接続と認証**:
   * USB ケーブルでスマホを PC に接続。
   * スマホ画面に「USB デバッグを許可しますか？」ポップアップが出たら **「このパソコンからの USB デバッグを常に許可する」にチェックして [許可]**。
4. **接続確認（PC ターミナル）**:
   ```bash
   adb devices
   ```
   * 出力例:
     ```text
     List of devices attached
     R3CN10XXXXX    device
     ```
   * `unauthorized` が出たらスマホ画面の許可ポップアップを再確認し、`offline` ならケーブルを挿し直します。

---

## STEP 2. 端末から正規品 APK および OBB ファイルを抜き取る (Pull)

端末から改変対象アプリの APK と大容量アセット (OBB) を PC 作業ディレクトリへコピーします。

```bash
# 1. 対象アプリのパッケージ名検索（例: musedash）
adb shell pm list packages | grep musedash
# 結果: package:com.prpr.musedash

# 2. APK がインストールされている内部パス確認
adb shell pm path com.prpr.musedash
# 結果: package:/data/app/~~.../com.prpr.musedash-.../base.apk

# 3. APK を PC へダウンロード
adb pull /data/app/~~.../com.prpr.musedash-.../base.apk ./com.prpr.musedash_v6.8.0.apk

# 4. OBB ファイルがある場合は OBB もダウンロード
adb pull /sdcard/Android/obb/com.prpr.musedash/ ./obb_backup/
```

---

## STEP 3. 静的解析および IL2CPP シンボルダンプ（C# 構造復元）

IL2CPP は C# コードを C++ ネイティブマシンコードにコンパイルするため、内部構造を見るにはメタデータをダンプする必要があります。

### 3.1 APK 展開および主要ファイル抽出
```bash
# apktool を使って APK を逆コンパイル
apktool d com.prpr.musedash_v6.8.0.apk -o apk_decoded
```
逆コンパイルされたフォルダから次の 2 ファイルを探します:
1. ネイティブエンジンバイナリ: `apk_decoded/lib/arm64-v8a/libil2cpp.so`
2. メタデータファイル: `apk_decoded/assets/bin/Data/Managed/Metadata/global-metadata.dat`

### 3.2 Il2CppDumper 実行
`Il2CppDumper.exe` を実行し上記 2 ファイルのパスを入力します。
* **生成される主な成果物**:
  * `dump.cs`: ゲーム内すべてのクラス、構造体、メソッドシグネチャ、フィールドオフセット、メモリアドレス (RVA) が入った C# スケルトンファイル。
  * `DummyDll/`: ILSpy や dnSpy で開けるダミー C# DLL 群 (`Assembly-CSharp.dll` 等)。

> **💡 解析ヒント:**  
> PC MOD ソースコードで使っていたクラス名（例: `GameLogic.GameTouchPlay`）とメソッド名 (`TouchResult`) を `dump.cs` で検索します。モバイルビルドでもクラスとメソッド構造は 95% 以上同一です！

---

## STEP 4. Frida Gadget 注入および Side-by-Side 複製パッケージング

アプリ自身が Frida ランタイムを起動するようライブラリを注入し、正規品セーブデータを保全するためパッケージ名を複製します。

### 4.1 smali エントリポイントへのローダー注入
テキストエディタで `apk_decoded/smali/com/unity3d/player/UnityPlayerActivity.smali` を開きます。  
`.method protected onCreate(Landroid/os/Bundle;)V` の開始地点（アノテーション直後）に下の **2 行**を挿入します:

```smali
# UnityPlayerActivity.smali -> onCreate メソッド内部
.method protected onCreate(Landroid/os/Bundle;)V
    .locals 2

    # [注入コード開始] Frida Gadget 強制ロード
    const-string v0, "frida-gadget"
    invoke-static {v0}, Ljava/lang/System;->loadLibrary(Ljava/lang/String;)V
    # [注入コード終了]

    invoke-super {p0, p1}, Landroid/app/Activity;->onCreate(Landroid/os/Bundle;)V
    ...
```

### 4.2 Frida Gadget バイナリおよび設定の配置
1. [Frida 公式リリース](https://github.com/frida/frida/releases) から `frida-gadget-<バージョン>-android-arm64.so.xz` をダウンロードし展開。
2. ファイル名を `libfrida-gadget.so` に変えて `apk_decoded/lib/arm64-v8a/` にコピー。
3. 同フォルダに `libfrida-gadget.config.so` ファイルを作り次の JSON を入力:

```json
{
  "interaction": {
    "type": "script",
    "path": "/storage/emulated/0/Android/data/com.prpr.musedash.mod/files/mod.js",
    "on_change": "reload"
  }
}
```
> **⚠️ 注意:** Android パッケージング時、`.so` 拡張子でないとライブラリディレクトリから漏れるため、設定ファイル名は必ず `.config.so` で作成してください。

### 4.3 Side-by-Side 複製パッケージ設定 (`AndroidManifest.xml`)
正規品アプリ (`com.prpr.musedash`) と衝突せず共存インストールできるよう修正します:
1. `package="com.prpr.musedash"` ➔ `package="com.prpr.musedash.mod"`
2. すべての `<provider>` タグ内の `android:authorities="...特定の値..."` 末尾に `.mod` を付加（重複防止）。
3. プッシュサービスや権限タグのうちパッケージ名が明記された箇所をすべて `.mod` に変更。

### 4.4 リビルド、署名および端末インストール
```bash
# 1. APK リビルド
apktool b apk_decoded -o modded_unsigned.apk

# 2. 署名 (uber-apk-signer または apksigner)
uber-apk-signer -a modded_unsigned.apk --allowResign -o ./dist

# 3. 正規品 OBB を複製パッケージフォルダへコピー
adb shell mkdir -p /sdcard/Android/obb/com.prpr.musedash.mod/
adb push ./obb_backup/main.632.com.prpr.musedash.obb /sdcard/Android/obb/com.prpr.musedash.mod/main.632.com.prpr.musedash.mod.obb

# 4. 複製 MOD アプリインストール
adb install -r ./dist/modded_unsigned-aligned-debugSigned.apk
```

---

## STEP 5. PC MOD (C#) を Frida (TS) へ移植する核となるコードスニペット

PC の MelonLoader/Harmony MOD コードを `frida-il2cpp-bridge` ベースの TypeScript コードへ 1:1 変換するパターン集です。

### プロジェクト初期設定（PC 作業フォルダ）
```bash
mkdir my-mod && cd my-mod
npm init -y
npm install frida-il2cpp-bridge frida-java-bridge
npm install --save-dev frida-compile @types/frida-gum
```

---

### [パターン 1] Harmony Postfix（関数戻り値改変 / 常に真を返す）
* **状況:** オートプレイ有無のように真偽値を返す関数を常に true で通したいとき。

**PC C# (Harmony):**
```csharp
[HarmonyPatch(typeof(DBSkill), "get_isAutoPlay")]
public class AutoPlayPatch {
    public static void Postfix(ref bool __result) {
        __result = true; // 常にオートプレイ
    }
}
```

**Android TypeScript (Frida Gadget):**
```typescript
import "frida-il2cpp-bridge";

Il2Cpp.perform(() => {
    const DBSkill = Il2Cpp.domain.assembly("Assembly-CSharp").image.class("Assets.Scripts.Database.DBSkill");
    
    // get_isAutoPlay メソッドフック
    DBSkill.method("get_isAutoPlay").implementation = function () {
        // 元の関数を呼ばず戻り値を常に true に
        return true;
    };
});
```

---

### [パターン 2] Harmony Prefix（入力引数操作および判定強制昇格）
* **状況:** ノーツ打撃判定結果 (`Miss`/`Cool`/`Great`) を `Perfect` へリアルタイム昇格させたいとき。

**PC C# (Harmony):**
```csharp
[HarmonyPatch(typeof(GameTouchPlay), "TouchResult")]
public class PerfectPatch {
    public static void Prefix(ref int idx, ref bool isTouch, ref bool isLongPress) {
        // 引数改変または事前処理
    }
    public static void Postfix(ref int __result) {
        __result = 4; // Perfect 判定強制
    }
}
```

**Android TypeScript (Frida Gadget):**
```typescript
Il2Cpp.perform(() => {
    const GameTouchPlay = Il2Cpp.domain.assembly("Assembly-CSharp").image.class("GameLogic.GameTouchPlay");
    
    GameTouchPlay.method("TouchResult").implementation = function (idx: number, isTouch: boolean, isLongPress: boolean) {
        // 必要なら元を実行: const original = this.method("TouchResult").invoke(idx, isTouch, isLongPress);
        
        // 4 = Perfect 判定を返す
        return 4;
    };
});
```

---

### [パターン 3] Struct / Class 内部フィールド読み取りおよび書き換え (Memory Offset)
* **状況:** クラスや構造体インスタンスの内部変数値を強制上書きしたいとき。

**PC C# (Direct Access / Reflection):**
```csharp
// MusicInfo インスタンスの unlockLevel を 0 に強制
musicInfo.unlockLevel = 0;
```

**Android TypeScript (Frida Gadget):**
```typescript
Il2Cpp.perform(() => {
    const MusicInfo = Il2Cpp.domain.assembly("Assembly-CSharp").image.class("MusicInfo");
    
    MusicInfo.method("Init").implementation = function (id: number) {
        // 1. 元の初期化を先に実行
        this.method("Init").invoke(id);
        
        // 2. 高水準フィールドアクセスで修正
        this.field("unlockLevel").value = 0;
        
        // または低水準メモリオフセット直接書込 (dump.cs のオフセット 0xDC 参照)
        // this.handle.add(0xDC).writeS32(0);
    };
});
```

---

### [パターン 4] アセットローダー横取りおよび外部ファイル注入 (Custom Asset/Chart)
* **状況:** ゲームが内蔵アセットバンドルを読み込む際に横取りしてローカル BMS や外部 OGG 音源を提供したいとき。

**Android TypeScript (Frida Gadget):**
```typescript
Il2Cpp.perform(() => {
    const ResourcesManager = Il2Cpp.domain.assembly("Assembly-CSharp").image.class("ResourcesManager");
    
    // ジェネリックまたはオーバーロードメソッド指定
    const loadMethod = ResourcesManager.method("LoadFromName");
    
    loadMethod.implementation = function (assetName: Il2Cpp.String) {
        const name = assetName.content;
        
        // 自ら定義したカスタム曲アセット要求なら？
        if (name && name.startsWith("custom_chart_")) {
            console.log(`[Mod] カスタム譜面を横取り: ${name}`);
            // カスタム生成したオブジェクトポインタ返却またはメモリオブジェクト返却
            return getCustomStageInfo(name);
        }
        
        // そうでなければゲーム元のローダー呼出
        return this.method("LoadFromName").invoke(assetName);
    };
});
```

---

### [パターン 5] Android ネイティブ Java 機能呼出（UI トースト / ハードウェアビデオ）
* **状況:** Unity エンジンが提供しない Android ネイティブのトーストメッセージ表示や動画再生を行いたいとき。

**Android TypeScript (Frida Gadget):**
```typescript
import Java from "frida-java-bridge";

// Java ランタイム進入 (Frida 17+ では frida-java-bridge から Java を import)
Java.perform(() => {
    const Toast = Java.use("android.widget.Toast");
    const ActivityThread = Java.use("android.app.ActivityThread");
    
    const context = ActivityThread.currentApplication().getApplicationContext();
    
    // UI スレッドでトーストメッセージ出力
    Java.scheduleOnMainThread(() => {
        Toast.makeText(context, Java.use("java.lang.String").$new("Muse Dash MOD が正常にロードされました！"), 1).show();
    });
});
```

---

## STEP 6. 超高速 0.5 秒ホットリロード開発ループ (The Holy Grail)

このアーキテクチャ最大の魔法は **「コンパイル — 再インストール」過程が完全に消えること**です。

### 1. スクリプトビルドおよび端末転送スクリプト設定
`package.json` の scripts に次の短縮コマンドを登録します:

```json
{
  "scripts": {
    "build": "frida-compile src/index.ts -o dist/mod.js -c",
    "push": "npm run build && adb push dist/mod.js /sdcard/Android/data/com.prpr.musedash.mod/files/mod.js",
    "watch": "frida-compile src/index.ts -o dist/mod.js -w"
  }
}
```

### 2. 実践開発フロー
1. スマホでゲーム起動（複製アプリ起動）。
2. PC で TypeScript コードを編集して保存。
3. ターミナルで `npm run push` 実行（所要時間: **0.5 秒**）。
4. **結果:** スマホの Frida Gadget がファイル変更を検知し、**ゲームが起動したまま新ロジックが即座に反映！**

---

## STEP 7. PC 不要な最終配布用 APK パッケージング

開発が完了し他ユーザーへ配布する際は、ユーザーが PC や `adb` を使わずに済むよう `mod.js` を APK 内部へ完全に内蔵させます。

1. ビルドした `mod.js` を `apk_decoded/lib/arm64-v8a/libfrida-gadget.script.so` へ改名コピー。
2. `libfrida-gadget.config.so` を相対パスへ修正:
   ```json
   {
     "interaction": {
       "type": "script",
       "path": "libfrida-gadget.script.so",
       "on_change": "ignore"
     }
   }
   ```
3. `apktool b apk_decoded` でパッケージング後に署名して配布 ➔ **インストールするだけで即 MOD が動く完成品の出来上がり！**

---

## 💡 まとめ：モッダーが覚えておくべき 3 点

1. **インアプリ進入:** `UnityPlayerActivity.onCreate` に `System.loadLibrary("frida-gadget")` さえ入れれば非 root の壁は終わる。
2. **複製パッケージ:** パッケージ名を `.mod` にして正規品セーブと共存させる。
3. **ホットリロード開発:** `on_change: reload` 設定で `adb push mod.js` 1 行打てば 0.5 秒で MOD が更新される。
