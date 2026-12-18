[한국어](../docs/modder_guide_frida_gadget.md) · [English](../docs-en/modder_guide_frida_gadget.md) · [日本語](modder_guide_frida_gadget.md) · [简体中文](../docs-zh-CN/modder_guide_frida_gadget.md)

> このドキュメントは韓国語版の翻訳です。

# モッダー向け技術ガイド：なぜ Frida Gadget が要なのか？
## (Modder's Guide: Why Frida Gadget is the Silver Bullet for Unity Android IL2CPP)

このドキュメントは **Muse Dash Android (Unity 2019.4.41f1, IL2CPP, arm64-v8a)** および類似の Unity モバイルゲームを解析・モディングしようとするモッダーおよびリバーサーのためのコアアーキテクチャガイドです。

---

## 1. Android モディングで直面する 3 大障壁 (The Dead Ends)

PC 環境では MelonLoader、BepInEx、Harmony 等で C# DLL を注入する標準化されたワークフローが確立されています。しかし **Android 環境**へ移るとモッダーは即座に 3 つの巨大な壁にぶつかります:

1. **モバイル MOD ローダー (LemonLoader 等) の限界**:
   - LemonLoader / MelonLoader-Android は最新 Android OS (Android 11~15) の強化されたメモリ保護ポリシー (W^X, Scoped Storage) や Unity 2019+ 特定 IL2CPP ビルドで深刻なクラッシュを起こしたり、起動すらしないケースが多発します。
   - 最近は PC で事前に IL2CPP プロキシバインディングを焼いて APK に同梱する**オンデバイスパッチャー方式**も登場しましたが、.NET ランタイム + `Il2CppInterop` 二重ロードによる**実機ラグ・長いローディング・元アプリ上書き・2GB ZIP 制限エラー**の問題は依然として構造的限界のまま残っています。
2. **非 root 環境と `frida-server` の不可能性**:
   - 大半の実機は root 化されていない純正状態（Verified Boot、Knox 保護等）です。そのため伝統的なリバース手法である `frida-server` デーモンを端末に立てることが不可能です。
3. **正規品セーブ消滅および署名不一致リスク**:
   - 正規品 Google Play 版 (`com.prpr.musedash`) は `allowBackup=false` に設定されているため、APK を改変して再署名 (Re-signing) すると署名不一致により**既存正規品アプリを削除してからインストール**せざるを得ず、全セーブと購入データが永久に失われる恐れがあります。

### 1.1 なぜ LemonLoader より Frida Gadget の方がはるかに現実的なのか？
PC で MelonLoader を使っていたモッダーは Android でも習慣的に LemonLoader を真っ先に思い浮かべますが、実機での実運用まで見据えると **Frida Gadget の方がはるかに現実的で持続可能な選択**です。

| 基準 | LemonLoader + 事前バインディング (C# DLL) | **Frida Gadget + TypeScript (`mod.js`)** |
| :--- | :--- | :--- |
| **強み** | 既存 PC C# コードの一部を再利用可能 | **圧倒的な軽量性 (120fps 維持)、元アプリ共存 (`.mod`)、0.5 秒ホットリロード** |
| **現実的制約** | 重い二重ランタイム（実機ラグ・長い起動）、元アプリ削除・外部 APK 必須、2GB 制限、バージョンごとのバインディング全面再ビルド | TypeScript でフックを書き直す必要あり（ただし C# 文法と 80% 類似） |
| **実戦結論** | 実験・短期移植には使えるが実使用・保守コストが過大 | **Android Unity IL2CPP モディングで最も現実的な主力解法** |

---

## 2. 核心的突破口: Frida Gadget (`libfrida-gadget.so`)

これらすべての難関を乗り越えた鍵が **Frida Gadget を用いたアプリ内ライブラリ内蔵 (In-App Injection) 手法**です。

### 💡 動作原理
* Frida Gadget は外部デバッガプロセスではなく、**アプリ自身のネイティブ共有ライブラリ (`.so`)** として動作します。
* アプリ起動時に自ら Frida ランタイムをメモリへロードするため **root 権限が一切不要**であり、Android セキュリティサンドボックス内部で合法的に Unity および IL2CPP エンジンメモリへ直接アクセスします。

---

## 3. 実践構築レシピ (Implementation Blueprint)

### (1) smali バイトコードエントリポイント注入
アプリの最初のエントリポイントである `UnityPlayerActivity.onCreate()` 先頭（アノテーション直後）に Frida Gadget ロード命令を 1 行注入します:

```smali
# com/unity3d/player/UnityPlayerActivity.smali -> onCreate() 内部
const-string v0, "frida-gadget"
invoke-static {v0}, Ljava/lang/System;->loadLibrary(Ljava/lang/String;)V
```

### (2) Gadget バイナリおよびアーキテクチャ配置
* `lib/arm64-v8a/libfrida-gadget.so`（公式 Frida Release の `frida-gadget-<version>-android-arm64.so`）
* `lib/arm64-v8a/libfrida-gadget.config.so`（設定ファイル、下記 4 節参照）
  * *ヒント: Android パッケージング時は `.config.so` 拡張子にしておくことで `extractNativeLibs` 過程でライブラリとして認識され、漏れなく配置されます。*

### (3) 正規品保護のための複製パッケージング (Side-by-Side Clone)
正規品アプリと平和に共存するため、`AndroidManifest.xml` の主要識別子を複製版専用に変えます:
* パッケージ名: `com.prpr.musedash` ➔ `com.prpr.musedash.mod`
* すべての Provider の `android:authorities`: 接尾辞 `.mod` 追加（インストール時の provider 衝突防止）
* プッシュ/SDK パーミッション、`taskAffinity`: 衝突防止処理
* OBB パス: `/sdcard/Android/obb/com.prpr.musedash.mod/` へコピー

---

## 4. 「神の一手」: Gadget Script モード & リアルタイムホットリロード

Frida Gadget の初期モードは PC が接続してデバッグを始めるまでアプリを止めておく `listen` モードです。しかし配布および実機プレイには **`script` モード**が絶対条件です。

### `libfrida-gadget.config.so` 設定値:
```json
{
  "interaction": {
    "type": "script",
    "path": "/storage/emulated/0/Android/data/com.prpr.musedash.mod/files/mod.js",
    "on_change": "reload"
  }
}
```

### この設定がもたらす革新的メリット:
1. **PC / ターミナル依存度 0%**: USB ケーブルや PC がなくても、スマホ単体でゲーム起動時に MOD が即座に動きます。
2. **リアルタイムホットリロード (No-Recompile Modding)**:
   - コードを直すたびに APK を再ビルド (`apktool b`)・署名・再インストール (`adb install`) する必要がありません。
   - `mod.js` ファイル 1 つだけを端末パスに上書きすれば、Gadget がファイル変更 (`on_change: "reload"`) を検知し **ゲームを起動したままスクリプトを即座に再実行**します！
   - 譜面パーサー・演出・判定数値調整などのフィードバックループを数秒単位へ短縮できます。

---

## 5. C# モッダーの翼: `frida-il2cpp-bridge` 連携

バイナリバイトコードフック（Dobby、Substrate 等）をネイティブ C++ で書くと構造体オフセットが変わるたびに再ビルドが必要です。しかし TypeScript 環境で **`frida-il2cpp-bridge`** を使えば、PC の Harmony パッチや C# Reflection を使うように高水準 API で IL2CPP コードを制御できます:

```typescript
// C# メソッド横取り（例: 打撃判定の強制 Perfect 昇格）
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

* **RVA 固定依存からの脱却**: Il2Cpp メタデータテーブルを動的に参照するため、マイナーパッチやオフセット変動にもはるかに柔軟に対応できます。
* **構造体/値型の処理**: ValueType (Color, Vector2 等) は `alloc().unbox()` を通じてメモリ上に安全に生成・注入可能です。

### 5.1 実機クラッシュを防ぐ Frida 17 + IL2CPP 5 大生存則
1. **モジュールポーリング + `"free"` スレッド分離**: `Il2Cpp.perform` 標準モジュールオブザーバーが一部端末で `SIGABRT` を出すため、`setInterval` で `libil2cpp.so` をポーリングしたあと `Il2Cpp.perform(..., "free")` に入ります。
2. **例外発生メソッドは `Interceptor.replace` + `keepCallback()`**: C# 例外が `Interceptor.attach` フレームを通ると即 `abort` されます。`replace` で置換しコールバック参照をグローバル配列へ固定（GC 回収防止）して `try/catch` で包みます。
3. **Frida 17 ブリッジおよびファイルシーク規約**: グローバル `Java` の代わりに `import Java from "frida-java-bridge"` を使い、`File.seek` は `File.SEEK_CUR` ではなく `File.SEEK_SET` を使います。
4. **RVA ゲート (`probe.ts`)**: RVA を直接使うフックは起動時に主要メソッドアドレスを照合し、バージョンが変わったら自動遮断します。
5. **UI レイヤーとセーブ整理**: 新 Unity UI オブジェクトは `Camera_2D` に映るよう `UI(5)` レイヤーを指定し、`DataManager.Save` 直前に仮想曲キー・最後の選択を公式値へ整理してセーブ汚染を防ぎます。

---

## 6. Scoped Storage (Android 11~15) 限界突破: ネイティブスクリプト埋め込み

Android 11+ 端末ではモバイル XAPK インストーラー (SAI 等) が `Android/data` に直接ファイルを書き込めません。これを克服するため **APK 内部ライブラリ埋め込み手法** を適用します:
* `mod.js` を APK の `lib/arm64-v8a/libfrida-gadget.script.so` として挿入。
* `libfrida-gadget.config.so` のパスを相対パス `"libfrida-gadget.script.so"` に設定 (`on_change: "ignore"`)。
* タグアイコンも `lib/arm64-v8a/libhwa_tag_icon.so` として同梱配布。
* 結果: 別途外部ファイルを置かなくても XAPK インストールだけで 100% 独立実行可能。**USB デバッグや PC 接続なしでも**配布 XAPK を受け取って補助アプリ（Muse Dash MOD アシスタント）の XAPK インストーラーで入れるだけで即実行できます。

---

## 7. DLC アセットキャッシュの永久保存 (The Abandonware Engine)

Unity IL2CPP ゲームが公式 CDN からアセットを動的ダウンロードする構造の場合、サービス終了時に全 DLC アセットが失われます。
* **解法**: 端末で落とした `files/UnityCache` と `files/com.unity.addressables` を `patch.632...obb` tar アーカイブにまとめてパッケージング。
* **無人復元 (`cacheRestore.ts`)**: スクリプト読込時点 (`onCreate`) に JS 低水準 tar ストリームパーサーが自動で `files/` パスへアセットを復元。
* **期限切れ防止**: Unity Cache の 150 日未使用自動削除を防ぐため、毎起動時に `__info` タイムスタンプを自動更新。

---

## 8. プロセス間曲同期ブリッジ (Assistant App IPC)

モバイル環境で PC なしに新しいカスタム曲を追加できるよう、補助アプリ（Muse Dash MOD アシスタント）との `ContentProvider` ブリッジを構築します:
* 補助アプリの `SongProvider` 経由でダウンロードされた BMS/音楽/ジャケットファイルを、ゲーム起動時に Java IPC 経由で `files/hwa/` へ安全かつ高速にコピー同期。
* Scoped Storage セキュリティポリシーに違反せず完全なモバイル単独カスタム曲注入エコシステムを確立。

---

## 9. 要約および結論

> **「Android IL2CPP モディングで MelonLoader に詰まったなら、答えは Frida Gadget 複製パッケージ (`com.prpr.musedash.mod`) + `script` ホットリロードモード + `frida-il2cpp-bridge` です。」**

このアーキテクチャは非 root 純正端末上で:
1. 正規品セーブを 100% 保全しつつ、
2. 単独実行可能なカスタム譜面エンジン、
3. リアルタイムホットリロード開発環境、
4. C# Harmony 並みの高水準フックパイプライン、
5. 公式サーバー終了後も永久動作するオフライン保存 (Abandonware) インフラ

を提供する現存最高の Android Unity モディング戦略です。
