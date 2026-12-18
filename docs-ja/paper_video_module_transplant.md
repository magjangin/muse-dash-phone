[한국어](../docs/paper_video_module_transplant.md) · [English](../docs-en/paper_video_module_transplant.md) · [日本語](paper_video_module_transplant.md) · [简体中文](../docs-zh-CN/paper_video_module_transplant.md)

> このドキュメントは韓国語版の翻訳です。

# [技術論文] ストリッピングされた Unity ビデオモジュールの Android 移植：同一バージョンエンジン置換と C# ラッパーなし VideoPlayer 駆動

- **著者:** 火平 (화영왕 / HwaYeongWang, Muse Dash Archive Project)
- **対象:** *Muse Dash* Android v6.8.0 (versionCode 632), Unity 2019.4.41f1 (changeset `fb553f8fdd6c`), IL2CPP, `arm64-v8a`
- **実験端末:** Galaxy S21 (SM-G991N), Android 15, Mali-G78, OpenGL ES 3.2 (`maxTextureSize = 16383`)
- **先行ドキュメント:** [非ルート環境における Unity IL2CPP モバイルゲーム Modding のパラダイムシフト](paper_frida_gadget_android_modding.md) (Frida Gadget 注入アーキテクチャ)
- **日付:** 2026年11月21日 (改訂: 2026年11月29日)

---

## 要旨 (Abstract)

PC 版カスタム譜面 Mod は、楽曲フォルダ内の `video.mp4` を Unity の `VideoPlayer` で背景（BGA、シネマモード）にレンダリングする。一方、Android 版はビルド時に Strip Engine Code が適用されており、ビデオモジュールが**マネージドコード層（`UnityEngine.VideoModule`）とネイティブエンジン層（`libunity.so`）の双方**から除去されていた。Android `MediaPlayer` で迂回した初期実装はハードウェアアクセラレーション無効化とブリッジ互換性問題により一度も再生されず、`SurfaceView` に修正した後もゲーム画面の不透明 RGB565 バッファ制約により映像がノーツの**上**に半透明で重なり、視認性を損ねていた。

本論文では、Mono ゲームの BCL 移植（他ゲームやランタイムのライブラリを移植する手法）の発想を IL2CPP モバイル環境へ拡張した **2 層エンジン移植（Two-Layer Engine Transplant）** 手法を提案し実証する。IL2CPP は AOT コンパイル構造であるため新しい C# クラスを注入することはできないが、エンジンバイナリ（`libunity.so`）は**同一 Unity バージョン・同一 changeset の非ストリッピング公式ランタイム**に差し替えることができる。置換後のエンジンが毎フレーム欠落した C# コールバックを呼び出して発生するクラッシュは、エンジンのマネージドコード呼び出し入口（`scripting_method_invoke`）に Frida `CModule`（ネイティブ C）ベースの NULL ガードを挿入して根本から遮断した。その後、`VideoPlayer` C# クラスなしでもドナーのデバッグシンボルから特定したエンジン内部関数でネイティブコンポーネントを生成し、`m_CachedPtr` のみを埋めたフェイクラッパー（Fake Wrapper）を介して `il2cpp_resolve_icall` で 23 個のビデオ内部関数（icall）を直接駆動した。映像出力は `RenderTexture` と `Camera_2D` 最下位キャンバス（`sortingOrder = -100`）に接続し、すべてのスプライトおよびノーツ背後の真の背景レイヤーに配置した。

実機検証の結果、301.49 秒（1920×1080, 60fps, 10.16 Mbps）の楽曲全区間において BGM 比**平均 8〜9 ms、最大 29〜41 ms の A/V 誤差とシーク 0 回**を達成した。ゲームスレッド同期コストは 0.1 秒周期基準で最大 0.2〜1.1 ms となり、`MediaPlayer` ゲームスレッド方式（平均 2.6 ms、最大 20 ms）と比較して大幅に削減された。フィーバー、一時停止・再開、失敗・リスタート、退出、映像なしカスタム曲、公式曲など全ライフサイクルでクラッシュなく正常動作することを確認した。

---

## 1. 問題定義とランタイム診断

### 1.1 二重ストリッピング（Two-Layer Stripping）の実態

Unity Android IL2CPP ビルドで `Strip Engine Code` が有効化されると、未使用エンジンサブシステムがマネージドコード層とネイティブエンジン層の双方から同時に除去される。*Muse Dash* v6.8.0 のオリジナル `libunity.so` と同一バージョン公式非ストリッピングランタイムを比較した結果は以下の通りである。

| 確認項目 | ゲーム原本 `libunity.so` | 同一バージョン公式ランタイム（ドナー） | 備考 |
| --- | --- | --- | --- |
| ディスクファイルサイズ | 17,971,040 B | 23,354,000 B | +5,382,960 B（メモリマップ 24,465,408 B） |
| バージョン・changeset 文字列 | `2019.4.41f1 (fb553f8fdd6c)` | `2019.4.41f1 (fb553f8fdd6c)` | 完全一致 |
| 登録済み icall 名数 | 4,733 個 | 6,092 個 | +1,359 個復元 |
| `UnityEngine.Video.VideoPlayer::…` | **0 個** | **82 個** | ビデオサブシステム完全復元 |
| デバッグシンボル (`libunity.sym.so`) | なし (stripped) | **82,299 個** | 内部 C++ 関数オフセット特定可能 |

マネージドコード（IL2CPP メタデータ）側でも `UnityEngine.VideoModule` アセンブリが丸ごと欠落している。残存しているのは `VideoPlayerProxy` などの一部シンボルと低レベルデコーダ（`AMediaExtractor`）の一部のみであり、C# API レベルから `VideoPlayer` を呼び出す経路は完全に塞がれている。

### 1.2 Android ネイティブ迂回（`MediaPlayer`）の失敗と限界

エンジンに触れず Android `MediaPlayer` で迂回した 2 度の試みは、それぞれ致命的な限界に直面した。

1. **1 次試行（`MediaPlayer` + `TextureView`）：** 実測まで動作していると誤認されていたが、実際には**一度も再生されていなかった**。
   - Unity `Activity` ウィンドウはハードウェアアクセラレーションが無効化されており（`hwAccelerated = false`）、`TextureView` アタッチ時に `A TextureView or a subclass can only be used with hardware acceleration enabled` エラーとともに `SurfaceTexture` が生成されず、`prepareAsync` 自体が呼ばれていなかった。
   - Frida 17 でグローバル `Java` オブジェクトが削除されたため、`frida-java-bridge` を明示的に import する必要があった。
2. **2 次試行（`MediaPlayer` + `SurfaceView` + `SurfaceControl.Transaction.setAlpha`）：** 再生自体は成功したが、2 つの構造的問題が残った。
   - **視認性崩壊（Z-Order 逆転）：** Unity 画面が不透明な `SurfaceView` であるため映像をその背後に置けず、`setZOrderMediaOverlay(true)` で上に重ねるしかなかった。ハードウェアアクセラレーション無効のウィンドウでは `View.setAlpha` も無効化されるため、`SurfaceControl.Transaction.setAlpha(0.5)` でコンポジタレイヤーのアルファを強制する必要があった。その結果、映像がノーツや判定線の上を半透明で覆い、PC 版（背景クワッド）とは全く異なるプレイ体験になってしまった。
   - **Binder IPC コスト：** `getCurrentPosition` と `setPlaybackParams` が Android メディアサーバーへの Binder IPC であるため、ゲームスレッドから 0.1 秒ごとに呼び出すと**平均 2.6 ms、最大 20 ms** のフレームスパイクが発生した。これをスクリプトスレッドの `setInterval` に分離しても、ゲームスレッド側 0.3〜1.7 ms に加えてスクリプトスレッド側 4〜6 ms（最大 28〜85 ms）の遅延と映像開始直後の 129 ms ヒッチが残った。

### 1.3 ランタイムグラフィックス環境診断（`bgaProbe.ts`）

「Unity 背景を透明にくり抜いてその下に Android 映像を敷く」という代替案が可能か確認するため、バトル進入初フレームでレンダースレッドの `eglSwapBuffers` と Unity/Android 状態を直接計測した（`48_bga_probe_mod.log`, `50_video_bga_mod.log`）。

| 診断領域 | 実測項目 | 実測値 | 設計上の示唆 |
| --- | --- | --- | --- |
| **EGL / 画面バッファ** | `configId = 7` | **RGB565 (R5 G6 B5, Alpha 0 bit)**, Depth 24, Stencil 8, MSAA 0, `nativeVisualId = 4` | フレームバッファにアルファチャンネルがなく透明くり抜きが原理的に不可 |
| **Android ウィンドウ** | `UnityPlayer` / `SurfaceView` | `hwAccelerated = false`, `isWindowTranslucent = false`, `requestedFormat = 4 (RGB_565)`, 2400×1080 | `TextureView` 不可、`View.setAlpha` 無効 |
| **グラフィックス / テクスチャ** | OpenGL ES / `Texture2D` | OpenGL ES 3.2、マルチスレッド描画、`CreateExternalTexture = true`, `GetNativeTexturePtr = false` | 外部 GL テクスチャポインタ抽出経路が制限される |
| **シェーダー残存有無** | ビルトインシェーダー照会 | 存在：`Sprites/Default`, `UI/Default`, `Hidden/BlitCopy`, `Spine/Skeleton` / 欠落：`Unlit/Texture`, `Unlit/Transparent` | `Unlit/Texture` クワッドの代わりに `UI/Default` ベースの `RawImage` 活用が適切 |
| **シーンカメラ・並び順** | `Camera_2D` / `Camera_3D` | `Camera_2D` (depth -1, 正射影, SolidColor), `Camera_3D` (depth 0, DepthOnly, Layer 18) | `Camera_2D` 内で `sortingOrder < -70` に配置すれば全 2D/3D 要素の背後へ移動 |
| **背景・オブジェクト整列** | `SceneObjectController` | 背景 `scene_XX`：-70〜-27（レンダラー 332 個） / ノーツ：-15〜-14 / ボス：-5 | キャンバス `sortingOrder = -100` で完全な最下位背景を確保 |

### 1.4 3 つのアプローチの総合比較

| 比較項目 | ① MediaPlayer + TextureView | ② MediaPlayer + SurfaceView（オーバーレイ） | ③ エンジン置換 + Wrapperless VideoPlayer（本論文） |
| --- | --- | --- | --- |
| 再生可否 | 不可（HW アクセラレーション無効 + Frida 17） | 可 | **可** |
| 画面レイヤー（Z-Order） | — | ゲーム**上**に半透明重畳（ノーツを隠す） | ゲーム**背後**の完全な背景レイヤー（`sortingOrder -100`） |
| 同期ゲームスレッドコスト | — | 平均 2.6 ms、最大 20 ms（スレッド分離時 0.3〜1.7 ms） | **最大 0.2〜1.1 ms**（純粋ネイティブ icall、Binder なし） |
| 平均 / 最大 A/V 誤差 | — | 7〜11 ms / 15〜25 ms（初期 303 ms） | **8〜9 ms / 29〜41 ms**（初期 143〜177 ms、シーク 0 回） |
| APK バイナリ改変 | 不要 | 不要 | `libunity.so` 1 ファイル置換（+1.9 MB） |

---

## 2. 核心原理：IL2CPP における 2 層エンジン移植

Mono ゲームの BCL 移植は JIT/インタプリタがランタイム時に新しい `.dll` をロードできるために成立する。一方、IL2CPP ゲームはすべての C# ロジックが `libil2cpp.so` に静的コンパイルされているため、新しいマネージドクラスを追加できない。しかし、Unity ランタイムの境界を 2 層に分解することで解法が開ける。

1. **ネイティブエンジン層（`libunity.so`）：** Unity がエンジンバージョン・changeset ごとに事前ビルドしておく共通バイナリであり、ストリッピングはこのバイナリから未使用モジュールを除いて再リンクする処理に過ぎない。したがって**同一バージョン・同一 changeset の非ストリッピング公式 `libunity.so`** はゲームの `libil2cpp.so` ABI とそのまま噛み合う。
2. **マネージドコード層（`libil2cpp.so`）：** `VideoPlayer` C# クラスは永久に存在しない。よって C# クラスの復元は試みず、**エンジンの C++ 内部関数でネイティブコンポーネントを直接生成した後、`m_CachedPtr` のみを注入したフェイクラッパーで icall を直接呼び出す**。

```mermaid
flowchart LR
    subgraph Managed["マネージドコード層 (libil2cpp.so - 原版維持)"]
        GameCS["ゲーム C# ロジック\n(VideoModule 欠落)"]
        FakeWrap["フェイクラッパー\nUnityEngine.Behaviour.alloc\nm_CachedPtr = NativeComp*"]
        Resolve["il2cpp_resolve_icall"]
    end

    subgraph GuardLayer["Frida Gadget (mod.js)"]
        CMod["CModule NULL ガード\nInterceptor.replaceFast"]
        SyncCtrl["videoBga.ts\n100ms 比例同期制御"]
    end

    subgraph Native["ネイティブエンジン層 (ドナー libunity.so - 非ストリッピング)"]
        Invoke["scripting_method_invoke\n(+0x5dc8c0)"]
        NavMesh["NavMeshManager::Update\n(欠落 C# コールバック呼出)"]
        Factory["FindTypeByName (+0x41a274)\nAddComponentUnchecked (+0x5039ec)"]
        VP["ネイティブ VideoPlayer\n(82 個の icall 復元)"]
        RT["RenderTexture\n(1920x1080)"]
    end

    NavMesh -->|"MethodInfo* == NULL"| CMod
    CMod -->|"NULL なら 0 を返却\n(毎秒 ~118 回遮断)"| NavMesh
    CMod -->|"正常メソッドは通過"| Invoke
    Invoke --> GameCS

    SyncCtrl -->|"1. ネイティブコンポーネント生成"| Factory
    Factory -->|"NativeComp*"| FakeWrap
    SyncCtrl -->|"2. 23 個の icall アドレス解決"| Resolve
    Resolve --> VP
    FakeWrap -->|"3. self(m_CachedPtr) を渡す"| VP
    VP -->|"フレームデコード出力"| RT
```

### 2.1 ドナー（Donor）エンジンの確保と互換性検証

Unity 公式配信サーバーの同一バージョン Android Target Support インストーラから非ストリッピングランタイムを抽出する。

- **配信 URL：** `https://download.unity3d.com/download_unity/fb553f8fdd6c/TargetSupportInstaller/UnitySetup-Android-Support-for-Editor-2019.4.41f1.exe`
- **整合性・署名：** 351,922,256 B、Authenticode 署名 `'Unity Technologies SF'` 有効確認
- **抽出方法：** インストールせずアーカイブ展開（Bandizip）
- **ドナーエンジン：** `Variations/il2cpp/Release/Libs/arm64-v8a/libunity.so`（23,354,000 B、SHA-256 `50268324…`）
- **デバッグシンボル：** `Variations/il2cpp/Release/Symbols/arm64-v8a/libunity.sym.so`（シンボル 82,299 個）

ABI 互換性は次の 3 点で交差検証した。
1. バイナリ内のバージョン文字列と changeset（`2019.4.41f1 (fb553f8fdd6c)`）が原本と完全一致する。
2. 同一フォルダに同梱された `libmain.so` がゲーム APK 内部の `libmain.so` と**バイト単位で同一**である。
3. 同梱された `libunity.sym.so` により、非ストリッピング C++ 内部シンボルの正確なオフセットとシグネチャを確認できる。

### 2.2 APK リパッケージ（`swap_libunity_apk.py`）

`swap_libunity_apk.py` は既存の Frida Gadget クローン APK から `lib/arm64-v8a/libunity.so` エントリのみをドナーファイルへ差し替える。この際、既存の `ZipInfo` メタデータ（特に `resources.arsc` の無圧縮格納およびアライメント属性）をそのまま保持し、`META-INF/` 署名ファイルのみを除去した後、同一のテストキーで `uber-apk-signer` 再署名を行う。署名が維持されるため、`adb install -r` による上書きインストール時も既存のセーブデータとダウンロードキャッシュがそのまま保持される。最終 APK サイズは 100,321,614 B（原本クローン比約 +1.9 MB）である。

---

## 3. 起動安定化：CModule NULL ガードと二重整合性検証

### 3.1 起動クラッシュの原因分析

非ストリッピング `libunity.so` へ差し替えた直後にアプリを起動すると、`UnityMain` スレッドで初フレーム進入直後に `SIGSEGV (fault addr 0x4a)` が発生した。ドナーシンボル（`libunity.sym.so`）でコールスタックを復元した結果は以下の通りである。

```text
nativeRender → UnityPlayerLoop → PlayerLoop → NavMeshManager::Update
  → ScriptingInvocation::Invoke → scripting_method_invoke → (libil2cpp) NULL + 0x4a
```

非ストリッピングエンジンでは全ビルトインモジュールが有効化されているため、毎フレーム AI（`NavMesh`）モジュールの C# コールバックを呼び出す。しかしゲームの `libil2cpp.so` からは AI モジュールの C# メソッドがストリッピングされているため、`ScriptingMethodPtr`（`MethodInfo*`）が `NULL` で渡される。`0x4a` は IL2CPP v24 `MethodInfo` 構造体の `parameters_count` フィールドオフセットであり、`NULL` ポインタを逆参照して即座にクラッシュしていた。

### 3.2 ネイティブ CModule NULL ガードの実装

この問題は、エンジンがマネージドコードを呼び出す単一ゲートウェイ `scripting_method_invoke`（`libunity+0x5dc8c0`）において `method == NULL` のとき即座に `0` を返すよう遮断すれば解決する。

重要なのは**実装レイヤーの選択**である。実測結果（`49_engine_swap_mod.log`）によると、この関数は通常実行中にも毎フレーム数回呼び出されており、NULL によって遮断される呼び出しだけで **10 秒あたり 1,181〜1,186 回（毎秒約 118.2 回、累計 20,432 回）** に達する。呼び出し元は例外なく単一地点 `libunity+0x5e0b74`（`ScriptingInvocation::Invoke`）であった。通常の Frida JS `Interceptor.attach` を掛けると毎秒数百〜数千回の QuickJS/V8 コンテキストスイッチとロック競合が発生するため、[engineSwap.ts](../mod/src/engineSwap.ts) では **Frida `CModule`（ARM64 機械語コンパイル）+ `Interceptor.replaceFast`** によってオーバーヘッドをナノ秒レベルへ抑えた。

```c
typedef void * (*InvokeFn) (void * method, void * obj, void * args, void * exc, int convert);
extern void * orig_slot;            /* Interceptor.replaceFast が返したトランポリン */
extern int skipped;                 /* JS Memory.alloc(4) で確保した書き込み可能メモリ */
extern void * last_skipped_caller;  /* JS Memory.alloc(8) で確保した呼び出し元記録スロット */

void * guard (void * method, void * obj, void * args, void * exc, int convert)
{
  if (method == 0 || orig_slot == 0)
  {
    skipped++;
    last_skipped_caller = __builtin_return_address (0);
    return 0;
  }
  return ((InvokeFn) orig_slot) (method, obj, args, exc, convert);
}
```

> **実装上の罠（TinyCC メモリ保護）：** 初期実装で `int skipped = 0;` を `CModule` 内部のグローバル変数として宣言したところ、`skipped++` 時点で `SIGSEGV`（pc `<anonymous>+0x80`、fault 同一ページ `+0x110`）が発生した。Frida 内蔵の TinyCC が静的・グローバルデータをコードと同一の読み取り専用実行可能（`r-x`）ページに配置するためである。書き込み対象の状態は必ず JS 側で `Memory.alloc` により確保し、`extern` シンボルマップ経由で注入しなければならない。

### 3.3 二重整合性安全装置（Safety Invariant）

オフセットのハードコーディングは別ビルドや原本 APK において誤パッチ・クラッシュを引き起こし得る。これを根本から防ぐため、`engineSwap.ts` と `videoBga.ts` は**ファイルサイズ検証（`23,354,000 B`）**と**対象アドレス先頭 16 バイト ARM64 プロローグ指紋照合**の両方を通過した場合にのみ有効化される。

| シンボル名 | オフセット (`libunity.so`) | 検証プロローグ（16 バイト、ARM64） | 用途 |
| --- | --- | --- | --- |
| `scripting_method_invoke` | `0x5dc8c0` | `ff4301d1f80b00f9f75b02a9f55303a9` | NULL メソッド呼び出しガード |
| `Unity::Type::FindTypeByName` | `0x41a274` | `c89000f0086d44f93f040071e2179f1a` | `"VideoPlayer"` ネイティブ型照会 |
| `AddComponentUnchecked` | `0x5039ec` | `f60f1df8f55301a9f37b02a9f30303aa` | 隔離 GameObject へのコンポーネント付与 |

原本（ストリッピング済み）APK で実行された場合は `engine-swap {full: false}` および `vbga-off {reason: "stripped engine"}` のみを記録し、既存機能に一切触れず安全に無効化される。

---

## 4. C# ラッパーなしの VideoPlayer 生成とライフサイクル

### 4.1 ネイティブコンポーネント直接生成

マネージドコードに `UnityEngine.Video.VideoPlayer` 型が存在しないため、`GameObject.AddComponent(typeof(VideoPlayer))` は実行できない。代わりに、ドナーシンボルで特定した 2 つのエンジン内部関数を [videoBga.ts](../mod/src/videoBga.ts#L143-L148) から `NativeFunction` として直接呼び出す。

1. `Unity::Type::FindTypeByName("VideoPlayer", 0)`（`+0x41a274`）によりネイティブ `Unity::Type*` ポインタを取得する。
2. C# 側で生成した新規 `GameObject("hwa_bga")` から `m_CachedPtr`（ネイティブ `GameObject&`）を抽出する。
3. `AddComponentUnchecked(nativeGo, type, NULL, NULL)`（`+0x5039ec`）を呼び出す。逆アセンブリ検証の結果、第 3 引数（`ScriptingClassPtr`, `x2`）と第 4 引数（`core::string* error`, `x20`）のいずれも入口で `cbz` による NULL チェックを行うため、双方に `NULL` を渡しても安全にネイティブ `VideoPlayer` コンポーネントポインタが返される。

> **隔離原則：** 生成した `VideoPlayer` は、ゲームコードが絶対に `GetComponents` で走査しない専用の `GameObject("hwa_bga")` に取り付ける。もしゲームスクリプトがこのオブジェクトのコンポーネントを列挙すると、エンジンが欠落している `VideoPlayer` C# ラッパーを逆生成しようとして例外やクラッシュを起こす可能性があるためである。

### 4.2 フェイクラッパー（Fake Wrapper）とメモリ寿命プロトコル

IL2CPP 環境において Unity 内部関数（icall）は、第 1 引数 `self`（`Il2CppObject*`）の実際の C# 型を実行時に検査せず、`UnityEngine.Object` 基底クラスの `m_CachedPtr` フィールドのみを読み取って対応するネイティブ C++ オブジェクトへアクセスする。

これを利用し、[videoBga.ts](../mod/src/videoBga.ts#L150-L152) では次の 3 段階でフェイクラッパーの寿命を管理する。

1. **割り当て：** `UnityEngine.Behaviour.alloc()` でコンストラクタを呼び出さない空のマネージドオブジェクトを割り当て、`m_CachedPtr` フィールドにネイティブ `VideoPlayer` ポインタを書き込む。
2. **GC 固定：** `wrapper.ref(true)` で強い GC ハンドルを保持し、バトル中にガベージコレクタがフェイクラッパーを回収または移動しないよう固定する。
3. **2 段階安全解放（`release()`）：** バトル終了（`End`/`Exit`）または新規バトル進入時に `Stop` icall を呼び出した後、**先に `m_CachedPtr = NULL` でクリアしてから `handle.free()` で GC ハンドルを解放する**。これにより Finalizer や残存参照が既に破棄されたネイティブコンポーネントを二重解放したり、ダングリングポインタへアクセスする危険を遮断する。

### 4.3 `il2cpp_resolve_icall` 直接バインディング（23 関数）

`libil2cpp.so` が export する `il2cpp_resolve_icall` を用いて、次の 23 個の icall アドレスを一度だけ解決し `NativeFunction` としてキャッシュする。

| 分類 | バインドされた `UnityEngine.Video.VideoPlayer::*` icall |
| --- | --- |
| **ソース・出力設定（10 個）** | `set_source` (URL=1), `set_url`, `set_renderMode` (RenderTexture=2), `set_targetTexture`, `set_aspectRatio` (Stretch=5), `set_audioOutputMode` (None=0), `set_playOnAwake`, `set_isLooping`, `set_skipOnDrop`, `set_waitForFirstFrame` |
| **再生制御（6 個）** | `Prepare`, `Play`, `Pause`, `Stop`, `set_time`, `set_playbackSpeed` |
| **状態・メタ照会（7 個）** | `get_isPrepared`, `get_isPlaying`, `get_time`, `get_length`, `get_frame`, `get_width`, `get_height` |

---

## 5. レンダリングパイプライン、アスペクト比補正および背景・フィーバー処理

### 5.1 レンダリング経路の探索結果

| 試行したレンダリング方式 | 実機結果および失敗原因 |
| --- | --- |
| `renderMode = CameraFarPlane` + `targetCamera = Camera_2D` | 映像は出力されるがノーツ・スコア・HP バーを覆う。ゲーム内の 2D スプライトが Z-Write を行わないため、遠方平面が深度テストを通過する（`Camera_3D` が描くキャラクターのみ上に残る）。 |
| 映像専用カメラ（`depth = -2`）+ `Camera_2D`（`clearFlags = Depth`） | `get_frame` は正常に増加するが画面は単色でしか表示されない（`cullingMask` 0 番および 31 番レイヤーいずれも同様）。 |
| **`renderMode = RenderTexture` → `Camera_2D` 最下位キャンバス `RawImage`** | **完全動作。** 全 2D スプライト・ノーツ・ボス・UI・3D キャラクターの背後の背景レイヤーに配置される。 |

### 5.2 最終レンダリング Z-Order 階層構造

```mermaid
flowchart TD
    subgraph Cam2D["Camera_2D (depth = -1, Orthographic, Clear: SolidColor)"]
        L1["1. hwa_bga_canvas (ScreenSpaceCamera, sortingOrder = -100, planeDistance = 90)\n全画面 RawImage <- RenderTexture (1920x1080)"]
        L2["2. 元背景 scene_XX (sortingOrder -70 ~ -27, レンダラー 332 個)\nReady-Go 区間で localScale = (0,0,0) により非表示"]
        L3["3. フィーバー背景 FeverEffectManager.m_Background (bg_S)\nフィーバー進入 Postfix にて SetActive(false)"]
        L4["4. ノーツ・障害物・判定線 (sortingOrder -15 ~ -14)"]
        L5["5. ボス Spine メッシュ (sortingOrder -5)"]
        L6["6. フィーバーパーティクル・スコア・コンボ・HP バー UI"]
        L1 --> L2 --> L3 --> L4 --> L5 --> L6
    end

    subgraph Cam3D["Camera_3D (depth = 0, Clear: DepthOnly, Layer 18)"]
        C1["7. プレイヤーキャラクター・エルフイン"]
    end

    L6 --> C1
```

### 5.3 Fit-Outside アスペクト比補正（UV クロップ数式）

モバイル端末（2400×1080, $20:9$）と標準 BGA 映像（1920×1080, $16:9$）の画面比率の差をレターボックスなしで埋め尽くすため、`RenderTexture` 自体は映像の元解像度（$W_v \times H_v$）で生成し、`RawImage.uvRect` で余剰軸を中央基準で切り抜く（[videoBga.ts](../mod/src/videoBga.ts#L202-L212)）。

画面比 $r_s = W_s / H_s$、映像比 $r_v = W_v / H_v$ に対し、UV 矩形 $[u_0, v_0, u_w, v_h]$ は以下のように決定される。

$$[u_0, v_0, u_w, v_h] = \begin{cases} \left[0,\; \dfrac{1 - r_v/r_s}{2},\; 1,\; \dfrac{r_v}{r_s}\right] & \text{if } r_s > r_v \text{ (ワイド画面：上下クロップ)} \\[10pt] \left[\dfrac{1 - r_s/r_v}{2},\; 0,\; \dfrac{r_s}{r_v},\; 1\right] & \text{if } r_s \le r_v \text{ (縦長画面：左右クロップ)} \end{cases}$$

Galaxy S21（$r_s = 20/9$）で 16:9 映像（$r_v = 16/9$）を再生すると $r_v/r_s = 0.8$ となり、$[0, 0.1, 1, 0.8]$ として上下 10% ずつ均等クロップされ、実機ログ `uv: [0, 0.1, 1, 0.8]` にて確認された。

### 5.4 背景非表示タイミングの最適化とフィーバー背景競合の解消

1. **背景非表示コストとタイミングの最適化：** `Prepare` 完了時点（バトル進入後 1.2〜1.9 秒、**楽曲開始約 4.6 秒前の Ready–Go 区間**）に `RenderTexture` 接続（5〜9 ms）および元背景 `scene_XX` の非表示化を先行実行する。
   - 初期の `SetActive(false)` では `scene_04` 配下のレンダラー 332 個の `OnDisable` コールバックが連鎖実行されて **614 ms** を要し、楽曲開始後に実行した際に初拍が止まるヒッチを引き起こした。
   - ルート Transform の `localScale = (0, 0, 0)` へ切り替え、楽曲開始前（`musicStarted: false`）に処理したところ、コストは **295〜582 ms**（実測 4 回：295 / 568 / 571 / 582 ms）に減少し、判定区間のヒッチは 0 件となった。
2. **フィーバー背景競合の解消：** フィーバー発動時、`FeverEffectManager` が独自の背景オブジェクト `m_Background`（`bg_S`、フィールドオフセット `0x28`）を有効化して映像を覆う。`ActivateFever`, `InvokeNormalFever`, `InvokeBadAppleFever` の 3 メソッドの `onLeave` において、映像表示中（`st.shown`）である場合にのみ `m_Background.SetActive(false)` を実行する。実測の結果、`InvokeNormalFever` で `wasActive: true → false` として即座に遮断され、フィーバーパーティクル・文字・色反転演出および映像なし曲の標準フィーバー背景はそのまま維持された。

---

## 6. A/V 同期制御モデルとステートマシン

PC Mod（`HwaSyncManager`）と同一のマスタークロック原則に従う。映像が楽曲オーディオと同一タイムラインで制作されているため、基準時計はゲームフレームタイマーではなく `AudioManager.get_bgm().get_time()` を用いる。

### 6.1 ライフサイクルステートマシン

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Preparing : "SceneObjectController 検出\ncreate() + Prepare()"
    Preparing --> Ready : "get_isPrepared() == true\nRenderTexture 接続 + scene_XX 非表示"
    Ready --> Playing : "FixedOffset 通過 && bgm.isPlaying\nset_time(expected) + Play()"
    Playing --> Paused : "bgm.isPlaying == false\n(一時停止 / 失敗 / バックグラウンド)\nPause()"
    Paused --> Playing : "bgm.isPlaying == true\nset_time(expected) + Play()\nクールダウン 2s"
    Playing --> Playing : "100ms 周期誤差補正\n(Deadband / 比例速度 / Hard Seek)"
    Preparing --> Released : "End / Exit / NewBattle"
    Ready --> Released : "End / Exit / NewBattle"
    Playing --> Released : "End / Exit / NewBattle"
    Paused --> Released : "End / Exit / NewBattle"
    Released --> [*] : "Stop() -> m_CachedPtr=NULL -> handle.free()"
```

### 6.2 比例速度制御則（Proportional Rate Control）

バトルフレームフック（`UnityGameManager.LoopUpdate`）内で $T_s = 100\text{ ms}$ 周期ごとに BGM 再生時刻 $t_{\text{bgm}}$ と映像時刻 $t_{\text{video}}$ を比較する。映像長 $L > 0.5\text{ s}$ の場合、ループ境界の不連続を防ぐため期待時刻とラップ誤差 $\Delta t$ を次のように定義する。

$$t_{\text{expected}} = t_{\text{bgm}} \bmod L, \qquad \Delta t = \mathrm{wrap}_L(t_{\text{video}} - t_{\text{expected}}) \in \left[-\frac{L}{2},\; \frac{L}{2}\right]$$

開始またはシーク直後の 2 秒クールダウン（`SEEK_COOLDOWN_MS = 2000`）経過後、次の 3 区間制御則を適用する（[videoBga.ts](../mod/src/videoBga.ts#L341-L357)）。

$$\text{Action}(\Delta t) = \begin{cases} \text{Hard Seek: } t_{\text{video}} \leftarrow t_{\text{expected}},\; v \leftarrow 1.0,\; \text{cooldown} \leftarrow 2\text{ s} & \text{if } |\Delta t| > 0.5\text{ s} \\ \text{Rate Adjust: } v_{\text{target}} = 1.0 - \mathrm{clip}(\Delta t,\; -0.15,\; 0.15) & \text{if } 0.02\text{ s} < |\Delta t| \le 0.5\text{ s} \\ \text{Deadband: } v_{\text{target}} = 1.0 & \text{if } |\Delta t| \le 0.02\text{ s} \end{cases}$$

ここに速度変更ヒステリシス $|v_{\text{target}} - v_{\text{curr}}| > 0.005$ を設けることで、微小振動に伴う不要な `set_playbackSpeed` 呼び出しを抑制する。BGM 照会（`get_time`, `get_isPlaying`）もバトルごとに 1 回 `NativeFunction` としてキャッシュし、IL2CPP ブリッジのオーバーヘッドを除去した。

---

## 7. 実機検証と定量評価

### 7.1 実験条件

- **テスト楽曲：** *il vento d'oro*（カスタムシーン 4、オーディオ 301.487 秒）
- **テスト映像：** `video.mp4` — 1920×1080, 60fps, 10.16 Mbps（`10,159,235 bps`）、18,089 フレーム、301.49 秒（`durationMs = 301504`）
- **計測ログ：** `50_video_bga_mod.log`（完走時系列）、`52_video_bga_cases_mod.log`（エッジケース）

### 7.2 300 秒全区間 A/V 誤差およびゲームスレッドコスト時系列

楽曲開始から終了まで 30 秒単位の 10 ウィンドウ（計 300 秒）で記録された `vbga-drift` の全実測値は以下の通りである。

| 区間 | 経過時間 | 平均誤差 (`avgMs`) | 最大誤差 (`maxMs`) | Hard Seek 回数 | ゲームスレッド最大コスト (`costMaxUs`) |
| --- | --- | --- | --- | --- | --- |
| 1 | 0〜30 s | 14 ms | 171 ms | 0 | 304 µs (0.30 ms) |
| 2 | 30〜60 s | 8 ms | 29 ms | 0 | 208 µs (0.21 ms) |
| 3 | 60〜90 s | 9 ms | 34 ms | 0 | 277 µs (0.28 ms) |
| 4 | 90〜120 s | 8 ms | 41 ms | 0 | 661 µs (0.66 ms) |
| 5 | 120〜150 s | 8 ms | 35 ms | 0 | 205 µs (0.21 ms) |
| 6 | 150〜180 s | 8 ms | 31 ms | 0 | 214 µs (0.21 ms) |
| 7 | 180〜210 s | 8 ms | 37 ms | 0 | 307 µs (0.31 ms) |
| 8 | 210〜240 s | 9 ms | 41 ms | 0 | 1,082 µs (1.08 ms) |
| 9 | 240〜270 s | 8 ms | 31 ms | 0 | 243 µs (0.24 ms) |
| 10 | 270〜300 s | 8 ms | 37 ms | 0 | 261 µs (0.26 ms) |

```mermaid
xychart-beta
    title "300秒完走 区間別 A/V 同期誤差 (ms)"
    x-axis ["30s", "60s", "90s", "120s", "150s", "180s", "210s", "240s", "270s", "300s"]
    y-axis "誤差 (ms)" 0 --> 180
    bar [171, 29, 34, 41, 35, 31, 37, 41, 31, 37]
    line [14, 8, 9, 8, 8, 8, 8, 9, 8, 8]
```

- **初期収束特性：** 最初の 30 秒区間の最大誤差（143〜177 ms）はデコーダが最初のキーフレームを出力した直後（開始 0.1 秒時点 `frame: -1` → 2.1 秒時点 `frame: 125` で誤差 167 ms）に発生し、Hard Seek なしに比例速度補正のみで 4 秒以内に 6 ms 水準（`4.250 s` vs `4.256 s`）へ収束した。
- **定常状態安定性：** 30 秒以降の 9 区間すべてで平均誤差 **8〜9 ms**、最大誤差 **29〜41 ms**、シーク **0 回**、ゲームスレッドコストは概ね **0.2〜0.3 ms**（最大 1.08 ms）を維持した。

### 7.3 ライフサイクルおよびエッジケース検証

| 検証シナリオ | 観測ログ・画面証拠 | 結果 |
| --- | --- | --- |
| **フィーバー発動** | `vbga-fever-bg {where: "InvokeNormalFever", wasActive: true, name: "bg_S"}`, `51_video_bga_fever.png` | フィーバー背景のみ無効化、映像・パーティクル正常共存 |
| **無操作で失敗** | `vbga-paused {bgmTime: 28.416}` | BGM 停止と同時に映像も一時停止 |
| **失敗 → リスタート** | `vbga-stopped {why: "exit"}` → `vbga-created` → `vbga-started` (誤差 10 ms) | 完全クリーンアップ後に新規インスタンスで綺麗に再始動 |
| **バックグラウンド → 一時停止 → 再開** | `vbga-paused {bgmTime: 99.936}` → `vbga-resumed {bgmTime: 100.057}`, `52_video_bga_pause/resumed.png` | 復帰後に同一タイムスタンプから即時再開 |
| **一時停止 → 退出** | `vbga-paused {bgmTime: 126.585}` → `vbga-stopped {why: "exit"}` | リークなく解放し選曲画面へ復帰 |
| **映像なしカスタム曲（*neon*）** | `vbga-*` ログ 0 件、`52_no_video_song_neon.png` | VideoPlayer 未生成、元背景を正常表示 |
| **公式曲（*Replay*）** | `vbga-*` ログ 0 件、`52_official_song_replay.png` | VideoPlayer 未生成、元背景・HP UI 正常 |
| **勝利バナー区間** | `record-skip` 2.9 秒後 `vbga-stopped {why: "end"}` | 勝利バナーまで途切れなく維持（295 秒以降の黒画面は元映像自体の輝度：ffmpeg `signalstats` YAVG 145 → 15） |

全シナリオでクラッシュ 0 件を記録した。

---

## 8. 先行手法との比較、妥当性への脅威、および一般化

### 8.1 既存 Modding 手法との位置付け比較

| アプローチ | 適用対象 | 利点 | 本課題における限界 |
| --- | --- | --- | --- |
| **Mono BCL 移植** | Unity Mono | マネージド DLL 追加によるクラス完全復元 | IL2CPP AOT バイナリにはマネージド DLL 注入不可 |
| **Android IL2CPP ローダー（LemonLoader 等）** | Unity IL2CPP | C# Mod エコシステム互換 | 対象端末・APK の組み合わせで動作失敗し、ストリッピングされたエンジンモジュール自体は復元不可 |
| **Android ネイティブオーバーレイ** | 全 Android アプリ | APK エンジン改変不要 | 不透明 RGB565 ゲーム画面の背後に配置不可、Binder IPC コストが大きい |
| **2 層エンジン移植（本論文）** | Unity IL2CPP | ネイティブモジュール完全復元、Binder コストゼロ、正確な Z-Order | 同一バージョンのドナーエンジンが必要、エンジン置換 APK の配布制約 |

### 8.2 妥当性への脅威（Threats to Validity）と残存限界

1. **単一端末・SoC バイアス：** 実機検証は Galaxy S21（Mali-G78, Android 15, OpenGL ES 3.2）単一端末で実施された。Adreno GPU や Vulkan バックエンド、旧世代 Android MediaCodec 実装では `Prepare` 遅延や `set_playbackSpeed` 応答特性が異なる可能性がある。
2. **RGB565 色量子化：** ゲームウィンドウのフレームバッファが 16 bit RGB565 であるため、映像出力時に暗いグラデーションでわずかなカラーバンディングが生じる。これは EGL 設定自体を変更しない限り残るハードウェア制約である。
3. **Ready–Go 区間の 1 フレーム背景非表示ヒッチ：** `localScale = 0` への切り替え後も `scene_04` の非表示化に 295〜582 ms を要する（楽曲開始前のため判定への影響はない）。今後、`scene_XX` のレイヤーを別の非表示レイヤーへ移すか `Camera_2D.cullingMask` を制御する方式による $O(1)$ 短縮が検討できる。
4. **エンジン置換の前提と配布モデル：** 公開スクリプト（`mod.js`）単独配布では、原本 APK のストリッピング済みエンジンが検出されて機能が自動無効化される。ドナー `libunity.so` は Unity 公式ランタイムバイナリであるため公開リポジトリに直接再配布できない。公開配布時には、インストールスクリプトがユーザー PC 上で Unity 公式 URL からインストーラを直接ダウンロード・署名検証した上で `swap_libunity_apk.py` によりローカルパッチする**クライアントサイドパッチャー（Client-Side Patcher）**モデルが必要となる。
5. **未検証経路および観測された警告：** オートプレイ中はゲーム内一時停止ボタンが非表示になるため、タッチによる一時停止経路は直接押下していない（同一の BGM 停止フラグで動作する）。また、置換エンジンの起動時に logcat 上で `GLSL link error: The number of vertex shader storage blocks (1) is greater than the maximum number allowed (0)` 警告が 1 回観測されたが、描画異常やクラッシュは発生しなかった。

### 8.3 他 Unity バージョン・他ストリッピングモジュールへの一般化チェックリスト

本論文で確立したフレームワークはビデオモジュールのみならず、ストリッピングされた AI・物理拡張・オーディオフィルタ等の他 Unity ネイティブモジュールにも同様に適用可能である。移植に必要な 5 大構成要素は以下の通りである。

1. **同一バージョン・changeset のドナーエンジン：** 公式 TargetSupportInstaller から抽出し、`libmain.so` のバイト一致で ABI 整合性を確認。
2. **ドナーデバッグシンボル（`libunity.sym.so`）：** `scripting_method_invoke`, `Unity::Type::FindTypeByName`, `AddComponentUnchecked` のオフセットと 16 バイトプロローグ指紋を確保。
3. **ネイティブ NULL メソッドガード：** `CModule` + `Interceptor.replaceFast` で非存在 C# コールバック呼び出しを遮断（書き込み状態は必ず JS `Memory.alloc` で外部注入）。
4. **隔離 GameObject + フェイクラッパー：** `Behaviour.alloc()` に `m_CachedPtr` を注入、`ref(true)` で固定、終了時は `m_CachedPtr = NULL` を先行解放。
5. **icall 直接バインディング：** `il2cpp_resolve_icall` で必要なエンジン API のみを選択的に呼び出す。

---

## 9. 結論

IL2CPP モバイルゲームにおいてストリッピングされた Unity モジュールは永久に復元不可能な機能ではなく、**ネイティブエンジン層とマネージドコード層に分断されて切り落とされた機能**である。エンジン層は同一バージョン・changeset の公式非ストリッピングランタイムで蘇生でき、マネージドコード層の空白はネイティブ NULL コールバックガードと `m_CachedPtr` ベースのフェイクラッパー・icall 直接呼び出しで迂回できる。

本手法を *Muse Dash* Android v6.8.0 に適用した結果、従来の `MediaPlayer` オーバーレイにおける Z-Order 逆転と Binder 遅延問題をすべて解消し、PC 版と同等の背景シネマ（BGA）および**平均 8〜9 ms 誤差、シーク 0 回、ゲームスレッド最大 0.2〜1.1 ms** の安定した同期を達成した。

---

## 付録 A. 再現手順

1. Unity 公式サーバーから `UnitySetup-Android-Support-for-Editor-2019.4.41f1.exe` をダウンロードして Authenticode 署名を確認し、インストールせず展開のみ行う。
2. `swap_libunity_apk.py` でクローン APK の `lib/arm64-v8a/libunity.so` をドナー `Variations/il2cpp/Release/Libs/arm64-v8a/libunity.so` に差し替え、同一テストキーで再署名する。
3. `mod.js` に [engineSwap.ts](../mod/src/engineSwap.ts)（NULL ガード）と [videoBga.ts](../mod/src/videoBga.ts)（VideoPlayer 駆動）を含めてビルドする。NULL ガードは初フレーム進入前（`il2cpp-ready` 直後）にインストールされなければならない。
4. 楽曲フォルダに `video.mp4` を配置し、シネマオプションを有効にした状態でバトルへ進入すると、`mod.log` に `engine-swap {full: true}` → `vbga-created` → `vbga-prepared` → `vbga-display` → `vbga-started` の順で記録される。

## 付録 B. ログイベントスキーマ

| イベント | 主要フィールド | 意味 |
| --- | --- | --- |
| `engine-swap` | `full`, `size`, `guard`, `at` | ドナーエンジン一致有無および NULL ガード設置結果 |
| `engine-swap-skipped` | `total`, `since`, `lastCaller` | NULL メソッドにより遮断されたエンジン→C# 呼び出し累計数（10 秒周期） |
| `bga-probe-unity` / `-egl` / `-android` / `-scene` | グラフィックス API, EGL RGB565, シェーダー, カメラ・背景 | ランタイム描画環境診断スナップショット |
| `vbga-created` / `-prepared` / `-display` / `-started` | `ms`, `afterMs`, `rt`, `uv`, `hideMs`, `bgmTime` | VideoPlayer 生成 → 準備 → 画面接続・背景非表示 → 再生開始 |
| `vbga-drift` | `seconds`, `avgMs`, `maxMs`, `seeks`, `speed`, `costMaxUs` | 30 秒ウィンドウ単位の A/V 誤差およびゲームスレッド最大コスト |
| `vbga-fever-bg` | `where`, `wasActive`, `name` | フィーバー進入時の `bg_S` 背景無効化記録 |
| `vbga-paused` / `-resumed` / `-stopped` | `bgmTime`, `videoTime`, `why` (`end`/`exit`/`new-battle`) | 一時停止・再開およびリソース安全解放 |
