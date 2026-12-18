[한국어](../docs/paper_frida_gadget_android_modding.md) · [English](../docs-en/paper_frida_gadget_android_modding.md) · [日本語](paper_frida_gadget_android_modding.md) · [简体中文](../docs-zh-CN/paper_frida_gadget_android_modding.md)

> このドキュメントは韓国語版の翻訳です。

# [技術ホワイトペーパー/論文] 非 root 環境における Unity IL2CPP モバイルゲームモディングのパラダイムシフト：Frida Gadget ベース インアプリランタイムインジェクションアーキテクチャ

**A Paradigm Shift in Mobile Unity IL2CPP Modding on Non-Rooted Devices: In-App Runtime Injection Architecture via Frida Gadget**

- **著者:** ファピョン (화영왕, Lead Modder / Admin, Muse Dash Archive Project)
- **対象プラットフォーム:** Android OS (ARM64-v8a), Unity 2019.4.41f1+, IL2CPP Backend
- **実証対象:** *Muse Dash* (`com.prpr.musedash`) v6.8.0 (Build 632)
- **ドキュメントバージョン:** 1.1.0 (Revised)
- **日付:** 2026年11月（2026年12月補強）

---

## 要旨 (Abstract)

長年にわたり、Android プラットフォームでのゲームモディング (Game Modding) とリバースエンジニアリングは「**モバイルは不可能か極めて限定的である**」という悲観的通念に閉ざされていた。PC プラットフォームで MelonLoader・BepInEx・Harmony を軸に確立された強力な C# ランタイムフック生態系とは対照的に、Android 生態系は最新 OS のセキュリティアーキテクチャ (Scoped Storage, SELinux, W^X メモリ保護, 整合性検証) と IL2CPP の C++ ネイティブコンパイル特性により MOD 開発者に高い参入障壁を強いてきた。LemonLoader のようなモバイル MOD ローダープロジェクトは OS バージョン断片化とランタイムクラッシュで限界を露呈し、`frida-server` を用いた伝統的動的計装方式は実機の root 化 (Rooting) を強制するため一般ユーザーへの配布が不可能だった。

本論文はこの限界を根本から打ち破る **Frida Gadget ベース インアプリランタイムインジェクションアーキテクチャ (In-App Runtime Injection Architecture)** を提案し、商用リズムゲーム *Muse Dash Android v6.8.0* を対象とした実証結果を報告する。提案アーキテクチャは (1) たった 1 行の Dalvik バイトコードパッチによる非 root サンドボックス内部へのネイティブライブラリ積載、(2) 正規品アプリのライセンス・セーブデータを完全に保全する Side-by-Side 複製パッケージング、(3) APK リビルド工程を完全排除する `script` ホットリロード (Hot-Reload) パイプライン、(4) `frida-il2cpp-bridge` によるネイティブ IL2CPP メタデータランタイム復元および C# 風 Harmony-like インターセプト体系を包括する。

実証研究の結果、提案手法は純正非 root 実機で 0.5 秒以内のリアルタイムホットリロード開発サイクルを達成し、外部 BMS 譜面注入、BGA ネイティブハードウェアアクセラレーション動画描画、判定エンジン書き換え、永久オフライン保存 (Abandonware Caching) に至るまで PC MOD に準ずる完全な拡張性を実証した。本研究は Android Unity IL2CPP モディングが可能であるだけでなく、開発生産性と安定性の面において PC モディングより柔軟な次世代開発環境を提供し得ることを証明する。

---

## 1. 序論 (Introduction)

### 1.1 Android モディングに蔓延していた技術的偏見
PC ゲームモディングコミュニティはこの 10 数年で飛躍的な発展を遂げた。特に Unity エンジンゲームでは、Mono バックエンド時代の `Assembly-CSharp` 直接修正から IL2CPP 環境の MelonLoader および Cpp2IL 技術に至るまで、精巧なランタイムメソッド横取り (Hooking) とアセットオーバーライド手法が標準化された。

しかしモバイル (Android) 環境へ目を向けると状況は一変する。コミュニティ全般には次のような根強い偏見が支配的だった:
> *「Android Unity IL2CPP モディングは不可能だ。せいぜい `libil2cpp.so` のバイナリエディットやチートエンジン (GameGuardian) 類の一回性メモリ改変が精一杯だ。」*

こうした誤解は、Android のセキュリティモデルがデスクトップ OS と根本的に異なるサンドボックス (Sandbox) ベースで設計されており、一般ユーザーが端末の最高権限 (Root) を持たないという現実に起因していた。

### 1.2 モバイルモッダーが直面する 4 大技術障壁
Android で踏み込んだ MOD（例: カスタム譜面注入、ゲームプレイロジック改変、UI 拡張）を開発しようとするとき立ちはだかる障壁は次のとおりである:

1. **W^X (Write XOR Execute) およびメモリ保護ポリシー強化**:
   Android 8.0 Oreo 以降本格化し Android 11~15 で極大化したセキュリティポリシーにより、任意メモリ領域への実行権限 (`PROT_EXEC`) 付与やコード動的生成によるジャンプが厳格に遮断される。
2. **モバイル MOD ローダー (LemonLoader) の不安定性と互換性破綻**:
   PC の MelonLoader を Android へ移植しようとした LemonLoader プロジェクトは、Android 11 以上の Scoped Storage 制約、Zygote 初期化時点のクラッシュ、Unity エンジンバージョン別ネイティブリンク不整合により、大半の最新商用ゲームで起動時クラッシュ (Crash-on-Boot) を起こす。
3. **root 化強制性と配布不可能性**:
   セキュリティ研究用ツールである Frida は通常、端末に root 権限で常駐する `frida-server` デーモンを要求する。しかし商用端末は Verified Boot や Samsung Knox 等のハードウェア整合性検証により root 化が極めて困難または保証破棄となり、金融・認証アプリとの共存も不可能なため一般ユーザー向け MOD 配布が成立しない。
4. **正規品セーブ喪失および署名不一致衝突**:
   APK を改変して再署名 (Re-signing) すると、既存の Google Play 正規品アプリとパッケージ署名が不一致になる。正規品アプリの `AndroidManifest.xml` に `android:allowBackup="false"` が指定されている場合、ユーザーは過去の購入履歴や長年蓄積したローカルセーブをバックアップできないままアプリを削除して MOD APK を入れざるを得ない致命的損失を被る。

### 1.3 本論文の貢献
本研究は上記 4 大障壁を一挙に無力化する **Frida Gadget インアプリ・アーキテクチャ**を提案し、主な貢献は以下のとおりである:
- **非 root インアプリサンドボックス注入の実証:** システム権限なしにアプリ内部共有ライブラリ (`.so`) ローダー段階を活用し Frida ランタイムを無摩擦で積載する方法論の確立。
- **Side-by-Side 複製パッケージング設計:** Provider 衝突と署名衝突を回避し、正規品データの永久保全と MOD 環境の独立駆動を保証。
- **No-Recompile リアルタイムホットリロードパイプライン開発:** ビルド・インストール周期を排除し端末内スクリプト修正のみでランタイムフックを即座に再適用する開発ワークフローの確立。
- **高水準 IL2CPP 制御体系の確立:** `frida-il2cpp-bridge` を統合し、C# 型メタデータに基づく安全なインターセプトおよびオブジェクト生成パイプラインを実装。
- ***Muse Dash* v6.8.0 完全実証:** BMS 譜面パーサー、ネイティブ BGA ビデオプレイヤーオーバーレイ、判定・スコアシステムオーバーライド、DLC アセット永久キャッシュなどプロダクション水準の MOD を実現。

---

## 2. 既存モディング手法との比較分析 (Comparative Analysis)

モバイル Unity IL2CPP 対象の代表的な既存解析・モディング手法と、本研究で提案する Frida Gadget 手法の特性を比較すると [表 1] のようになる。

| 比較項目 | バイナリ静的パッチ (Hex/Ghidra) | LemonLoader (オンデバイスパッチ・事前バインディング含む) | `frida-server` (root ベース動的解析) | **本研究 (Frida Gadget インアプリ)** |
| :--- | :--- | :--- | :--- | :--- |
| **端末要求権限** | 非 root 可 | 非 root 可（ただし元アプリ上書き要） | **root 必須** | **完全非 root (Non-Root)** |
| **Android 11~15 互換性** | 高 | **条件付き（機種・メモリ差・2GB ZIP 制限）** | 並（SELinux 回避要） | **完全対応（OS 非依存）** |
| **Unity エンジン互換性** | 全バージョン（手作業要） | 特定ビルド限定（版ごとバインディング再ビルド必須） | 全バージョン | **全 Unity IL2CPP バージョン** |
| **開発周期 (Iteration)** | 再ビルド・再導入必須（数分） | C# DLL 再ビルド + APK/アセット再配布 | コンソール即時注入 | **端末内ホットリロード (0.5秒)** |
| **ランタイム負荷** | ほぼゼロ | **高 (.NET CLR + Il2CppInterop + Dobby)** | 低 | **極小（軽量 JS フック、120fps 維持）** |
| **元アプリ・セーブ共存** | 再署名時に衝突 | **不可（同一パッケージ上書き）** | 可 | **完全共存 (Side-by-Side `.mod` 複製)** |
| **C# シンボル・メタデータ活用** | 不可（RVA 手動計算） | Harmony C# リフレクション（事前生成プロキシ DLL） | 標準不可（RVA ベース） | **`frida-il2cpp-bridge` 動的マッピング** |
| **エンドユーザー配布容易性** | APK 配布可 | スマホ単体パッチ可（外部単独 APK 調達要） | **配布不可（root 制約）** | **単一 XAPK / 補助アプリワンクリック導入** |

### 2.1 バイナリ静的パッチ (Static Patching) の限界
`libil2cpp.so` バイナリを逆アセンブラ (IDA Pro, Ghidra) で解析し機械語バイト (ARM64 opcodes) を直接 NOP (`0x1F2003D5`) 化したり分岐命令 (`B`, `BL`) を書き換えたりする手法は、単純な真偽値関数迂回 (`MOV X0, #1; RET`) には有効である。しかし BMS ファイルをパースし、シーンレンダラーを差し替え、外部オーディオストリームをデコードする数千行規模の複雑ロジックを機械語パッチで実装するのは保守観点から不可能に近い。

### 2.2 モバイル専用 MOD ローダー (LemonLoader) の進化と構造的限界
LemonLoader は Mono/.NET ランタイムを Android ゲームプロセスに内蔵し、PC の MelonLoader 用 C# DLL (`CustomAlbums`, `Info+` 等) をそのまま動かそうとする試みである。初期版は端末内で `Cpp2IL` バインディングを生成してメモリ不足や起動クラッシュに阻まれたが、近年は **PC で特定ゲームバージョンの IL2CPP プロキシバインディングを事前ビルドして Android パッチャーアプリに同梱し、スマホ内で直接 APK をパッチ・再署名するオンデバイス方式**へと進化した。

このアプローチは PC C# MOD コードを一部流用できスマホ単体パッチを試せる点で魅力的に見えるが、**実際の Android ゲーマーの長期利用およびモッダーの保守観点からは依然として現実性が大きく欠ける構造的限界**を抱えている:
- **重い二重ランタイム負荷:** Android ゲームプロセス上に Unity IL2CPP VM と別に .NET ランタイム + `Il2CppInterop` ブリッジ + `Dobby` を丸ごと載せるため、実機環境によってはプレイ不能レベルのフレーム落ち（ラグ）や初回起動時の数分間の黒画面・クラッシュが多発する。
- **元アプリ上書きおよび外部 APK 依存:** 同一パッケージ名を保ったまま再署名する構造上、既存の Play ストア正規品アプリを削除する必要があり（セーブ手動バックアップ必須）、Split APK/OBB 構成の代わりにユーザーが外部サイトから単独 (Standalone) APK を直接調達してこなければならない。
- **パッケージ容量およびバージョン保守制約:** オンデバイス ZIP32 再パッケージング時に 2GB 超過ファイルでパッチ失敗 (`APK too large`) が起きやすく、ゲームがマイナーアップデートされるたびに数十 MB 規模のプロキシバインディングと互換バンドルを全面再ビルド・再配布しなければならない。

したがって Android Unity IL2CPP モディングにおいて**「実機でラグなく長く維持できる最も現実的な解法」**は、重い .NET ランタイムを無理やり載せる LemonLoader ではなく、軽量ネイティブ注入とスクリプトホットリロードを組み合わせた **Frida Gadget アーキテクチャ**である。

### 2.3 `frida-server` の配布不可能性
Frida の強力さはすでにセキュリティ業界で実証されているが、デーモン (`frida-server`) をバックグラウンド稼働させるには `adb root` または `su` バイナリが必須であり、一般ゲーマー向け MOD 配布パイプラインにおいては致命的な欠格事由となる。

---

## 3. 提案アーキテクチャ (Proposed Architecture)

本研究で確立した Frida Gadget アーキテクチャの全体パイプラインは [図 1] のとおりである。

```mermaid
flowchart TD
    subgraph Host["ビルド & パッケージング段階 (PC/CI)"]
        APK["遠隔/正規品 オリジナル APK"] --> APKTOOL["apktool d 逆コンパイル"]
        APKTOOL --> MANIFEST["AndroidManifest.xml 修正<br/>パッケージ名 .mod 変更 & Provider 隔離"]
        APKTOOL --> SMALI["UnityPlayerActivity.smali パッチ<br/>System.loadLibrary('frida-gadget')"]
        
        GADGET_SO["libfrida-gadget.so"] --> LIB_DIR["lib/arm64-v8a/"]
        GADGET_CFG["libfrida-gadget.config.so<br/>script モード設定"] --> LIB_DIR
        
        SMALI --> REBUILD["apktool b リビルド"]
        LIB_DIR --> REBUILD
        MANIFEST --> REBUILD
        REBUILD --> SIGN["uber-apk-signer 署名"]
    end

    subgraph Device["Android ランタイム実行 (非 root 端末)"]
        APP_START["com.prpr.musedash.mod 実行"] --> ON_CREATE["UnityPlayerActivity.onCreate"]
        ON_CREATE --> LOAD_GADGET["System.loadLibrary 呼出"]
        LOAD_GADGET --> GADGET_INIT["Frida Gadget ランタイム起動"]
        
        GADGET_INIT --> READ_CFG["config.so パース: script モード"]
        READ_CFG --> SCRIPT_LOAD["mod.js 積載および V8 エンジン駆動"]
        
        SCRIPT_LOAD --> IL2CPP_INIT["Il2Cpp.perform 待機"]
        IL2CPP_INIT --> HOOKS["Unity IL2CPP メモリインターセプト<br/>- 譜面注入<br/>- スコア/判定操作<br/>- オーディオ/ビデオオーバーレイ"]
        
        HOTRELOAD["mod.js 変更検知 on_change: reload"] -.->|リアルタイムホットリロード| SCRIPT_LOAD
    end

    SIGN -->|adb install / ユーザー導入| APP_START
```

### 3.1 ランタイムインアプリ注入メカニズム
Frida Gadget は共有ライブラリ形態 (`libfrida-gadget.so`) でパッケージ内部にバンドルされる。アプリのメインエントリポイントである `UnityPlayerActivity.onCreate` が実行される際、Android ランタイムリンカー (`dlopen`) によってプロセス空間へロードされる。

```smali
# smali/com/unity3d/player/UnityPlayerActivity.smali
.method protected onCreate(Landroid/os/Bundle;)V
    .locals 1

    # Frida Gadget ライブラリ強制ロード
    const-string v0, "frida-gadget"
    invoke-static {v0}, Ljava/lang/System;->loadLibrary(Ljava/lang/String;)V

    # 元 UnityPlayerActivity 初期化継続
    invoke-super {p0, p1}, Landroid/app/Activity;->onCreate(Landroid/os/Bundle;)V
    ...
```

この注入は**アプリ自身のプロセス権限コンテキスト内部**で行われるため:
1. SELinux ポリシー違反が発生しない。
2. `ptrace` システムコールやデバッガ接続フラグ (`FLAG_DEBUGGABLE`) なしでも動作する。
3. 端末の root 有無に関わらず 100% 確実にロードされる。

### 3.2 Side-by-Side 複製パッケージング (Clone Packaging)
正規品ユーザーのセーブデータを保護し、ストア自動アップデートによる MOD 崩壊を根絶するため、パッケージ識別子を完全に分離する複製手法を適用する。

- **パッケージ識別子:** `com.prpr.musedash` ➔ `com.prpr.musedash.mod`
- **ContentProvider 隔離:** Android OS は端末全体で同一 `android:authorities` を持つ Provider の重複インストールを拒否する。よってマニフェスト内の全 Provider authorities に `.mod` 接尾辞を付け衝突を回避する。
- **OBB ストレージマッピング:** `/sdcard/Android/obb/com.prpr.musedash.mod/main.632.com.prpr.musedash.mod.obb` パスへ元アセットをミラーリングしゲームデータ整合性を保証する。

### 3.3 Gadget Script モードとリアルタイムホットリロード (No-Recompile Modding)
Frida Gadget は `listen`（外部接続待機）、`connect`（外部サーバー接続）、`script`（独立スクリプト実行）の 3 動作モードを備える。配布および単独実行には `script` モードを採用し、設定ファイルは Android パッケージング規約に従い `.config.so` 拡張子とする。

```json
// lib/arm64-v8a/libfrida-gadget.config.so
{
  "interaction": {
    "type": "script",
    "path": "/storage/emulated/0/Android/data/com.prpr.musedash.mod/files/mod.js",
    "on_change": "reload"
  }
}
```

この構成の要は **`"on_change": "reload"`** 属性にある。
- MOD 開発者が TypeScript コードをビルドして `mod.js` を端末にプッシュ (`adb push mod.js ...`) した瞬間、アプリ内 Frida Gadget ファイル監視機構が検知する。
- アプリを再起動したり APK を再コンパイル／再インストールしたりすることなく、**ゲーム稼働中のまま V8 ランタイムが既存フックを安全に解除して新スクリプトを再実行**する。
- これにより平均 2~3 分要していたモバイル MOD 開発イテレーション時間が **0.5 秒以内**へと短縮される。

---

## 4. 高水準 IL2CPP 制御パイプライン (High-Level IL2CPP Control)

C# アセンブリがネイティブ C++ コードへ事前コンパイル (AOT) される IL2CPP の特性上、通常のネイティブフックでは関数シンボルが削られ (stripped) 関数の相対仮想アドレス (RVA) を一つずつ計算する苦痛を伴う。本アーキテクチャでは TypeScript ベースの **`frida-il2cpp-bridge`** を統合してこの問題を解決した。

### 4.1 メタデータランタイムリバースマッピング
`frida-il2cpp-bridge` はゲームが読み込んだ `global-metadata.dat` と `libil2cpp.so` 内部の IL2CPP ランタイム構造体 (`Il2CppDomain`, `Il2CppAssembly`, `Il2CppImage`, `Il2CppClass`) をランタイムに直接走査し、C# 型システムをインメモリで完全再構築する。

```typescript
// TypeScript 環境での宣言的 C# フック例
Il2Cpp.perform(() => {
    // 1. Assembly-CSharp アセンブリ内のクラスへアクセス
    const GameTouchPlay = Il2Cpp.domain
        .assembly("Assembly-CSharp")
        .image.class("GameLogic.GameTouchPlay");

    // 2. メソッドシグネチャ自動解決および横取り (Harmony Prefix/Postfix 代替)
    GameTouchPlay.method("TouchResult").implementation = function (idx, isTouch, isLongPress) {
        // 元メソッド呼出
        const originalResult = this.method("TouchResult").invoke(idx, isTouch, isLongPress);
        
        // 判定の強制 Perfect(4) 昇格ロジック
        return 4;
    };
});
```

開発者は RVA オフセットをハードコードする必要なく、PC の Harmony ライブラリを扱うように `クラス名.method("メソッド名").implementation` 構文で直感的なフックを行える。

### 4.2 実機プロダクション安定性防御設計 (Production Hardening)
単なる PoC を超え数十曲連続プレイやアプリ再起動に耐えるプロダクション MOD を構築するには、以下 5 つのランタイム防御規約が不可欠である:

1. **安全なモジュールポーリングと GC スレッド分離 (`Il2Cpp.perform(..., "free")`)**:
   一部端末リンカーで `Il2Cpp.perform` 内部モジュールオブザーバーが `SIGABRT` を起こすため、`setInterval` で `libil2cpp.so` 積載をポーリングしたあと `"free"` モードで入り、スクリプトスレッドを IL2CPP GC 停止対象から切り離す。
2. **例外安全フック (`Interceptor.replace` + `keepCallback`)**:
   C# マネージド例外が起き得るメソッドに `Interceptor.attach` を使うと、例外が Frida フレームを通過した瞬間 `Il2CppExceptionWrapper` abort でプロセスが即終了する。該当箇所は `Interceptor.replace` に置換し、すべての `NativeCallback` をモジュールグローバル配列にルート (`keepCallback`) して本文を `try/catch` で包む。
3. **RVA ゲートに基づくアップデート耐性 (`probe.ts`)**:
   低水準 RVA パッチを含むモジュールは起動直後に主要メソッド 4 つの RVA 一致を先行検証する。ゲームバージョンが変わりアドレスがズレたらフック設置を自動遮断 (`rva-gate-blocked`) し、誤った機械語パッチによるクラッシュを防ぐ。
4. **Frida 17 互換規約**:
   Frida 17 からグローバル `Java` オブジェクトが削除されたため `import Java from "frida-java-bridge"` を明記する必要があり、大容量バイナリ/OGG シーク時は `File.SEEK_CUR` のバッファ誤差を避けるため `File.SEEK_SET` を使用する。
5. **USB デバッグ不要配布と Scoped Storage IPC**:
   エンドユーザー配布時は `mod.js` を APK 内部 `lib/arm64-v8a/libfrida-gadget.script.so` として埋め込み XAPK インストールだけで独立実行させ、Android 11+ での曲・設定同期は補助コンパニオンアプリの読み取り専用 `ContentProvider` IPC で処理する。

---

## 5. 実証研究および実装事例：*Muse Dash* Android v6.8.0

提案アーキテクチャの有効性を検証すべく、高度なリズムアクションゲームである *Muse Dash v6.8.0* (Unity 2019.4.41f1, IL2CPP ARM64) を対象に総合的なモディング実証を行った。

### 5.1 カスタム譜面および BMS 注入エンジン
PC 版 MOD の中核機能である外部 BMS (Be-Music Source) 譜面パースとランタイム注入をモバイル環境へ移植した。

1. **アセットパイプライン迂回 (`ResourcesManager::LoadFromName<T>` `0x1FDA3D4`)**:
   ゲーム内の譜面ローダーが元アセットバンドルを要求する際にフックを発動し、仮想生成されたカスタム曲 (`1999-*`) 識別子の場合はメモリ内の仮想 `StageInfo` 構造体を返すよう差し替え。
2. **難易度・メタデータ独立注入**:
   `DBMusicTag.selectedDiffTglIndex` を追跡して難易度別カスタム BMS を動的マッピングし、`DBConfigLocalALBUM.GetLocalAlbumInfoByIndex` を置き換えて UI にカスタム曲名とジャケット画像を完全に描画。
3. **ネイティブオーディオ同期整列および拡張機能 (`v6.8.0-fix9` 実証)**:
   Android OpenSL ES / AAudio 出力バッファレイテンシを実測し、本編 BGM とゲーム時計間で **+8ms (+0.008秒)** 水準の精密同期を達成した。さらに難易度別多重 BMS マッピング、3 字・36 進 BPM エイリアスパース、多言語エンコーディング自動判別 (UTF-8/CP949/Shift-JIS)、カスタム Spine 3.8 スキン差し替え、隠し譜面解禁案内 (`Camera_2D` UI レイヤー一致)、そしてセーブ保存直前に仮想曲痕跡・最後の選択を公式値へ戻すセーブ保護パイプライン (`safety.ts`, `saveSelection.ts`) まで実機検証した。

### 5.2 BGA（背景アニメーション）ハードウェアアクセラレーション映像描画
Unity モバイルビルドでは `UnityEngine.VideoModule` がストリッピング (Stripping) されており、Unity VideoPlayer を使えない制約が存在した。
- **試みた解法:** Frida の Java ランタイムブリッジ (`Java.perform`) を呼び、Android ネイティブ `android.media.MediaPlayer` と `android.view.TextureView` を動的生成して 60fps 映像レイヤーのオーバーレイを企図。

> **訂正 (2026-11-21):** この節の MediaPlayer + TextureView 方式は実際には一度も再生されなかった。Unity ウィンドウがハードウェアアクセラレーション無効で TextureView サーフェスが生成されず、初期コードが Frida 17 で消えたグローバル `Java` を使っていたためである。修正後も `SurfaceView` の不透明制約により映像がゲーム画面を覆ってしまった。現在は同バージョンの未ストリッピング Unity エンジンへ差し替え、C# ラッパーなしで `VideoPlayer` を駆動して真の背景へ映像を敷いている。詳細は [ストリッピングされた Unity ビデオモジュールの Android 移植](paper_video_module_transplant.md)。

### 5.3 オールパーフェクト (All-Perfect) 判定演出およびオートプレイ
- `GameTouchPlay.TouchResult` 横取りによりヒット判定 (Miss=1, Cool=2, Great=3) を Perfect(4) へリアルタイム昇格。
- 勝利画面 (`PnlVictory2dManager.ShowFullCombo`) 進入時に動的テキストメッシュオブジェクトを生成しカスタムゴールド `"ALL PERFECT !"` バナーを描画。
- `DBSkill.SetAutoPlay` 直結制御によるバックグラウンドオートプレイ支援。

### 5.4 DLC アセットの永久保存インフラ (Abandonware Preservation Engine)
オンラインサービス終了後もゲームの全コンテンツを永久保存できるインフラを構築した。
- **無人キャッシュ復元ストリーム:** Android 11+ Scoped Storage ポリシーに対応し、`patch.632...obb` 内に圧縮された `UnityCache` アーカイブをゲーム起動時にネイティブストリームパーサーが `Android/data` パスへ無人復元するよう実装。

---

## 6. 評価およびベンチマーク (Evaluation)

### 6.1 開発生産性計測 (Developer Iteration Latency)
コード修正から実機で結果を確認するまでの所要時間を従来方式と比較計測した。

```
[既存静的パッチ / APK リビルドワークフロー]
コード修正 ➔ Smali/So 修正 ➔ apktool b (102秒) ➔ uber-apk-signer (18秒) ➔ adb install -r (25秒) ➔ 起動 (12秒)
総所要時間: 約 157秒 (2分 37秒)

[本研究の Frida Gadget ホットリロードワークフロー]
TypeScript 修正 ➔ frida-compile バンドル (0.3秒) ➔ adb push mod.js (0.2秒) ➔ インアプリホットリロード (0.1秒)
総所要時間: 約 0.6秒 (260倍以上の生産性向上)
```

### 6.2 ランタイム性能およびメモリオーバーヘッド
*Muse Dash* インゲーム稼働中の実機（Galaxy S21 / Android 15 および Snapdragon 8 Gen 2）で性能オーバーヘッドをプロファイリングした:
- **フレームレート維持:** 60Hz モードで均一 60fps、適応型リフレッシュレート (120Hz) + ゲーム 120 FPS 設定時に `dumpsys SurfaceFlinger --latency` 実測**平均 119fps (8.3ms 間隔)** を維持（フレーム落ち 0 件）。これは .NET/Il2CppInterop 二重ランタイムを積載する LemonLoader 方式で報告される重いラグと際立った対照を成す。
- **CPU 占有率増加:** 平均 1.2% 未満。
- **メモリ (RAM) 負荷:** JS ランタイムおよび Gadget ライブラリ積載による約 28 MB の追加ヒープ消費（全体 1.8 GB 占有に対し無視できる水準）。
- **安定性:** 連続 50 曲プレイおよび 100 回以上のホットリロード反復テストで 1 件のセグメンテーションフォルト (`SIGSEGV`) やメモリリークもなく完全な無傷を維持。

---

## 7. モッダー向け実践ガイド要約 (Quick Start for Modders)

初めて Android モディングに入門するモッダーは以下の 4 段階公式だけを覚えればよい:

1. **APK 逆コンパイルおよび 1 行注入**:
   `apktool d target.apk` 後、`UnityPlayerActivity.smali` の `onCreate` に `System.loadLibrary("frida-gadget")` を追加する。
2. **Gadget 成果物配置**:
   公式 Frida リリースの `frida-gadget.so` を `lib/arm64-v8a/libfrida-gadget.so` に置き、`script` モードを指示する `libfrida-gadget.config.so` を隣に配置する。
3. **複製署名パッケージング**:
   パッケージ名末尾に `.mod` を付けて Provider 衝突を防いだうえ、`uber-apk-signer` で署名して端末にインストールする。
4. **`frida-il2cpp-bridge` で自在にコーディング**:
   TypeScript 環境で C# クラス/メソッドを直接呼出・横取りし、`on_change: reload` でリアルタイムフィードバックを享受する。

---

## 8. 結論 (Conclusion)

本論文は「Android Unity IL2CPP モディングは不可能」という長年の偏見を技術的に反証し、**Frida Gadget インアプリランタイムインジェクションアーキテクチャ**が Android モディングの決定解であることを実証した。

提案アーキテクチャは非 root 環境という現実的制約を完全に遵守しつつも、正規品データとの共存性、0.5 秒の即時ホットリロード生産性、C# メタデータを自在に扱う高水準抽象化をすべて提供する。*Muse Dash v6.8.0* で達成した実証成果は、今後のあらゆる Unity IL2CPP ベースモバイルゲームのリバースエンジニアリング、モディング、アーカイブ (Abandonware 保存) 研究において標準的リファレンスアーキテクチャとして機能するだろう。

---

## 参考文献 (References)

1. Ole André Vadla Ravnås, *Frida: Dynamic Instrumentation Toolkit for Developers, Reverse-Engineers, and Security Researchers*, https://frida.re/
2. Michele Orrù (@oleavr), *Frida Gadget Architecture and Usage Specification*, Frida Documentation.
3. vfsfitvnm, *frida-il2cpp-bridge: A Frida module to dump, trace and hijack any IL2CPP application at runtime*, GitHub Repository.
4. Unity Technologies, *IL2CPP (Intermediate Language To C++) Internal Architecture & Memory Model*, Unity Manual (2019.4 LTS).
5. Android Open Source Project (AOSP), *Security Architecture: Application Sandbox and Storage Access Framework (Scoped Storage)*, Android Developers Guide.
6. ファピョン (화영왕), *Muse Dash Android v6.8.0 Custom Chart & Abandonware Architecture Documentation*, Project Internal Repository, 2026.
