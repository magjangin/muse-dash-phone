[한국어](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

> この文書は韓国語 README の翻訳です。リンク先のドキュメントは韓国語で書かれています。

# muse-dash-phone 🎵📱

**Android 版 Muse Dash で自作の BMS カスタム譜面をプレイするための MOD** です。
PC 版 MOD [muse-dash-test](https://github.com/magjangin/muse-dash-test)（MelonLoader）のカスタム譜面パイプラインと便利機能を、**root 化なしで** Android に移植しました。方式は Frida Gadget + TypeScript（[frida-il2cpp-bridge](https://github.com/vfsfitvnm/frida-il2cpp-bridge)）です。

> このリポジトリにはゲームファイル（APK・OBB・`libil2cpp.so`・ダンプ・逆コンパイルしたコード）は**一切含まれていません**。ゲームはご自身の端末にインストールされた正規品から直接取り出して使ってください。

---

## ✨ 対応機能

実機（Galaxy S21、Android 15）で直接検証済みです。

- **「実験モード」（`실험 모드`）カスタムタグ** — 選曲画面のタグ一覧に専用アイコン付きの新しいタグが追加され、その下の**「実験アルバム」（`실험 앨범`）**にカスタム楽曲が表示されます。
- **仮想楽曲 `1999-N` システム** — 楽曲フォルダ 1 つが楽曲 1 曲になります。タイトル・作曲者・レベルデザイナー・難易度・**ジャケット**・**プレビュー**まで完全に表示されます。
- **BMS → ノーツ注入** — PC 版 MOD の BMS パーサー・WAV ルールと完全互換です。通常ノーツ、ロングノーツ（ホールド）、連打、同時押し、ゴースト、ハート、音符、dt（先行表示時間）に完全対応しています。
- **オートプレイ（AutoPlay）** — Sleepwalker Rin の演出とともに、全区間を完璧に自動演奏します。
- **強制パーフェクト & オールパーフェクト演出（All-Perfect）** — すべての打撃判定を PERFECT に昇格させ、クリア後の勝利画面で「ALL PERFECT !」の金色バナーを表示します。AP は、フルコンボで Great・Miss・Cool がすべて 0 かつ精度 100% のときにのみ認められます（何も叩かなかったプレイは AP になりません）。
- **BGA 背景動画の再生（エンジン差し替え APK が必要）** — ゲームのビルドで削られた Unity のビデオモジュールを、同じバージョン（2019.4.41f1）の削られていない Unity ランタイム `libunity.so` に差し替えた APK で復活させ、楽曲フォルダの `.mp4` をノーツの背後に背景として敷きます（PC と同じ見た目、フィーバー中も維持、BGM とのずれは平均 8〜9 ms）。このリポジトリのインストールスクリプトとリリース版 mod.js だけではエンジンが差し替わらないため、BGA はオフのまま動作します。仕組み: [docs/paper_video_module_transplant.md](docs/paper_video_module_transplant.md)。
- **フィーバーチャージ制御（Fever）** — `피버충전금지`（フィーバーチャージ禁止）オプションでフィーバーの発動をブロックできます。
- **本編 BGM & 高精度シンク** — 楽曲フォルダの `music.ogg` を再生します。実測の音楽 − ゲーム時計のずれは **+0.008 秒**です。
- **ボス差し替え & シーン切り替え** — BMS の最初のボスを自動選択し、途中でボスを差し替え（`swap:<ボス>:<シーン>`）、シーン変更時に失われる**判定ターゲットリング（HitPoints）**を自動で復元します。
- **精度 & 進行バーの同期** — カスタム楽曲の実際のノーツ数を基準に精度を算出し、ゲーム時計 ÷ 曲の長さで毎フレーム進行バーを描画し、曲が終わると最後まで埋めます。
- **カスタム楽曲のベスト記録** — 楽曲・難易度ごとのベストスコア・ランク・コンボ・精度・クリア回数を `files/record/` に別途保存し、準備画面と勝利画面に表示します（ゲームのセーブには触れず、オートプレイは記録しません）。譜面を変更すると古い譜面の記録は `files/record/archive/` に保管され、その譜面に戻すと記録が引き継がれます。
- **テキストエンコーディングの自動判別** — `hwa info.txt`・BMS・`config.txt` を、UTF-8（BOM 付きを含む）・UTF-16 だけでなく、メモ帳の「ANSI」（CP949）や日本の BMS（Shift-JIS）で保存したファイルでも読み込めます。
- **BMS BPM エイリアスの 3 文字・36 進数対応** — `#BPM01` のような 2 文字の 16 進数だけでなく、`#BPMA1`・`#BPM001`（0-9・A-Z）のエイリアスも読み込み、08 チャンネルのセル幅（2 文字・3 文字）を定義に合わせて判別します。0 以下の値・定義のないキー・小節長（02）チャンネルはログに警告として残します。
- **隠し譜面の解放案内** — 選曲画面で隠し譜面のある公式楽曲を選ぶと、上部のタブ行のすぐ下に `히든 해금: Master 버튼 여러 번 연타`（「隠し解放: Master ボタンを何度も連打」）のように解放条件を 1 行で表示します（カスタム楽曲は除く、設定 `히든해금표시`）。
- **クリスマス背景・ボス** — 楽曲の `hwa info.txt` に `크리스마스 배경 = 활성화` と書くと、日付に関係なく 5 番シーンがクリスマス版（`scene_05_christmas`）とクリスマスボスに変わります。公式楽曲まで変えるには設定の `강제크리스마스` を使います。
- **体力バーの文字** — カスタム楽曲のバトルでは、体力バーの `250/250` の位置に `made in 화영왕` と表示されます（公式楽曲はそのまま）。
- **カスタム Spine スキン** — `files/skin test/character/`（キャラクター・ゴースト、全楽曲）と `files/skin test/note/`（ノーツ、クリスマス楽曲のみ）に Spine 3.8 の JSON セット（`name.json`・`.atlas`・`.png`）を入れると、バトルで適用されます。下の「カスタムスキンの追加」を参照してください。
- **グローバル設定システム（`save custom key/config.txt`）** — ゲームを終了しなくても、テキストファイルを編集するだけでオート、オールパーフェクト、フィーバーなどをリアルタイムにオン/オフできます（ホットリロード）。
- **安全装置** — スコアのアップロードとクラウドセーブのリクエストを完全にブロックし、アカウント停止のリスクを防ぎます。ゲームのセーブを保存する直前に仮想楽曲の痕跡（ベスト記録・クリア一覧・最近プレイした楽曲など）を消すため、MOD を外してもセーブに存在しない楽曲が残りません。カスタム楽曲を選んだまま保存された場合は、セーブの「最後の選択」に最後に選んだ公式楽曲（なければ ALL タグの最初の楽曲）を書き込むため、MOD を外したり再び有効にしたりしても、空の一覧ではなく公式楽曲から開きます。

---

## ⚙️ グローバル設定（`save custom key/config.txt`）

PC 版 MOD の設定システムを Android に移植しました。ゲームを初めて起動したときに設定ファイルが自動で作成され、**ゲームを終了せずにファイルを編集しても 1 秒以内にリアルタイムで反映**されます。

### 設定ファイルのパス
```text
/sdcard/Android/data/com.prpr.musedash.mod/files/save custom key/config.txt
```

### 設定項目と既定値
```ini
오토플레이 = false
강제퍼펙트 = true
피버충전금지 = false
시네마 = true
고스트노트보이기 = true
강제크리스마스 = false
스파인스킨 = true
히든해금표시 = true
```

| 項目 | 既定値 | 説明 |
|---|:---:|---|
| **`오토플레이`**（オートプレイ） | `false` | `true` に設定すると Sleepwalker Rin（zzz モーション）が登場し、全ノーツを自動演奏します |
| **`강제퍼펙트`**（強制パーフェクト） | `true` | すべての打撃（Miss/Cool/Great）を Perfect に補正し、勝利時に ALL PERFECT の金色バナーを表示します |
| **`피버충전금지`**（フィーバーチャージ禁止） | `false` | `true` に設定するとフィーバーゲージのチャージをブロックします（フィーバー無効モード） |
| **`시네마`**（シネマ） | `true` | 楽曲フォルダに `.mp4` があるとき、BGA 背景動画の再生を有効にします |
| **`고스트노트보이기`**（ゴーストノーツ表示） | `true` | 半透明のゴーストノーツをはっきりと（不透明度 1.0）描画します |
| **`강제크리스마스`**（強制クリスマス） | `false` | 日付に関係なくクリスマス（12 月 24・25 日）の演出をオンにします。公式楽曲の 5 番シーンの背景・ボスが変わります。カスタム楽曲は楽曲の `info.txt` のオプションにのみ従います |
| **`스파인스킨`**（Spine スキン） | `true` | `files/skin test/` のカスタム Spine スキンを適用します |
| **`히든해금표시`**（隠し解放表示） | `true` | 選曲画面で、隠し譜面の解放条件をタブ行の下に 1 行で表示します |

> **ヒント:** 個別の楽曲の `hwa info.txt` に書かれた設定とグローバル設定のどちらか一方でもオンになっていれば、その機能が有効になります。

---

## ⚠️ 最初にお読みください

- **ゲームバージョン 6.8.0（versionCode 632）、arm64 専用**です。他のバージョンではメモリアドレスが異なるため動作しません。Play ストアで **Muse Dash の自動更新を必ずオフにしてください**。
- 元のアプリには手を加えず、**パッケージ名を変えた複製版（`com.prpr.musedash.mod`）** を別途インストールします。
- 複製版は署名が異なるため、Google Play へのログインとクラウドセーブが使えない**オフライン実験用**です。
- **カスタム楽曲のスコアを公式ランキングに送信しないでください。** MOD がアップロードをブロックしますが、異常なプレイはアカウントにとって危険になり得ます。
- **有料コンテンツ（DLC・Muse Plus）を解放するコードは含まれていません。** 基本収録曲やすでに所持している楽曲をホスト楽曲として活用してください。

---

## 📦 用意するもの

- **Windows PC** と USB ケーブル（またはスマートフォン単体で実行する場合は [Termux 環境](docs/termux_install.md)）
- **Java 17 以上（JDK）** — [Eclipse Temurin](https://adoptium.net) を推奨
- **Node.js 20 以上** — TypeScript MOD のバンドルに使用
- **Android 端末**: Play ストアから正規品の Muse Dash 6.8.0 を入手し、2GB のアセットまでダウンロードが完了した状態
- 端末の設定で **USB デバッグ**を有効化

---

## 🚀 インストール方法

### 1. MOD バンドルのビルド
```bash
cd mod
npm install
npm run build
```
`mod/dist/mod.js` ファイルが作成されます。

### 2. ワンクリックインストールスクリプトの実行
端末を USB で接続した状態で **`install/install.bat`** をダブルクリックします。

スクリプトが行う作業:
1. 端末から正規品の APK を抽出
2. パッケージ名を `com.prpr.musedash.mod` にパッチし、Frida Gadget を注入して再署名
3. 複製版 APK と OBB（2GB）をコピー/インストール
4. ビルドした `mod.js` を端末に自動配置

> **📱 PC を使わずスマートフォン単体でインストールしたい場合は?**  
> Termux 用のワンクリック自動スクリプトはまだ配布していません。代わりに、ワイヤレスデバッグ（`adb pair` / `adb connect`）と Termux パッケージ（`openjdk-17`、`android-tools`、`xz-utils`、`curl`）を使った**手動インストール手順**を [Termux インストールガイド（docs/termux_install.md）](docs/termux_install.md)で案内しています。

### 3. MOD ソース修正後の素早い更新
TypeScript コードを修正した後は、APK を再インストールする必要はなく、`mod.js` だけをプッシュすればすぐに更新されます:
```bash
npm run build
adb push dist/mod.js /sdcard/Android/data/com.prpr.musedash.mod/files/mod.js
```

---

## 🎵 カスタム楽曲の追加

```text
/sdcard/Android/data/com.prpr.musedash.mod/files/
├─ mod.js
├─ hwa_tag_icon.png          ← 実験モードのタグアイコン（任意）
├─ save custom key/
│  └─ config.txt             ← グローバル MOD 設定（オート、オールパーフェクト、フィーバーなど）
└─ hwa/
   ├─ babyshark/             ← 楽曲フォルダ 1（フォルダ名は英字を推奨）
   │  ├─ hwa info.txt        ← 楽曲メタデータ
   │  ├─ chart.bms           ← BMS 譜面（難易度ごとのファイルを追加できます）
   │  ├─ music.ogg           ← 背景音楽
   │  ├─ cover.png           ← ジャケット画像
   │  └─ bg.mp4              ← BGA 背景動画（任意）
   └─ neon/                  ← 楽曲フォルダ 2 ...
```

### Muse Dash MOD アシスタントアプリで追加する（Android 11+）

[Muse Dash MOD アシスタント](https://github.com/magjangin/muse-dash-app-support-tool)アプリでダウンロードした楽曲は `/sdcard/MuseDash/hwa/` に保存されます。
Android 11 以上ではゲームがこのフォルダのファイルを直接読めないため、**ゲームの起動時に** MOD がアシスタントアプリから楽曲を取り込み、上の `hwa/` フォルダにコピーします（`src/hwa/assistant.ts`）。

- 新しいファイルやサイズが変わったファイルだけをコピーします。取り込んだ楽曲フォルダには `.from_assistant` という目印ファイルが作られます。
- アシスタントアプリで削除した楽曲は、`.from_assistant` があるフォルダだけを削除します。adb で直接入れた楽曲には手を加えません。
- 楽曲をダウンロードした後は、ゲームを**完全に終了してから再起動**しないと反映されません。
- ゲームを強制終了したり端末を再起動したりした場合は、アシスタントアプリを一度開くか、アシスタントアプリの起動ボタンでゲームを起動してください。そうすることで楽曲を取り込む権限が再び得られます。
- 結果は `mod.log` の `assistant-sync` 行に記録されます（`copied` = コピーしたファイル数、`removed` = 削除した楽曲数）。

### `hwa info.txt` の主なキー
PC 版 MOD と 100% 同じ書式に対応しています。

| キーの例 | 説明 |
|---|---|
| `내가 가져올 uid` | 複製するホスト楽曲の UID（例: `0-4`） |
| `커스텀 곡 제목` | ゲーム画面に表示される楽曲名（例: `아기상어`、`neon`） |
| `커스텀 아티스트` | 作曲者名 |
| `레벨 디자이너` | 譜面制作者名 |
| `씬 번호` | 背景シーン番号（例: `1` 〜 `12`） |
| `난이도 1` ~ `난이도 5` | 難易度ごとのレベル数値（存在しない難易度は `null`） |
| `난이도 1 bms` ~ `난이도 5 bms` | その難易度でプレイする譜面ファイル（書かなければ既定の譜面） |
| `offset` | 譜面のオフセット（秒単位） |
| `android delay` | Android 環境専用の音楽遅延補正（秒単位、既定値 `0`） |
| `오토플레이` | `활성화`（有効）にするとその楽曲だけオートプレイ |
| `시네마` | `활성화`（有効）にすると BGA 背景動画を再生 |
| `커스텀 곡 고스트 보이기` | `활성화`（有効）にするとゴーストノーツを強制描画 |

### 難易度ごとの譜面

楽曲フォルダに難易度ごとの BMS を入れ、`hwa info.txt` にファイル名を書くだけです。

```text
난이도 1 : 3
난이도 2 : 7
난이도 3 : 11
난이도 1 bms : easy.bms
난이도 2 bms : hard.bms
```

- 書かなかった難易度は既定の譜面を使います。難易度に割り当てられていないファイルのうち `chart.bms` / `main.bms` / `test.bms` を優先し、なければ名前順で最初のファイルを選びます。上の例では、楽曲フォルダにある別の BMS が Master に使われます。
- `난이도 N bms` の行がない楽曲は、これまでどおり 1 つのファイルをすべての難易度で共有します。
- 楽曲フォルダ内の `.bms` だけを受け付けます。ファイルがない場合や値が正しくない場合は、`mod.log` に理由を残して既定の譜面を使います。
- ホスト楽曲に存在しない難易度でも使えます（例: Master がない `0-4`）。
- 記録は難易度ごとに別々に保存されるため、ある難易度の譜面を直しても他の難易度の記録はそのままです。

BMS 譜面の作成と `#WAV` の命名規則は PC 版のガイドを参照してください:  
[CUSTOM_CHART_GUIDE](https://github.com/magjangin/muse-dash-test/blob/main/docs/guides/CUSTOM_CHART_GUIDE.md) · [BMS_PARSING](https://github.com/magjangin/muse-dash-test/blob/main/docs/guides/BMS_PARSING.md)

### クリスマス楽曲

```ini
씬 번호 : 5
크리스마스 배경 = 활성화
```

5 番シーンの楽曲でのみ意味があります（クリスマス版は 5 番シーンにしかありません）。背景が `scene_05_christmas` に、5 番のボス（`0501_boss`）がクリスマスボスに変わり、下のノーツスキンもこの楽曲にだけ適用されます。

---

## 🎨 カスタムスキンの追加

```text
/sdcard/Android/data/com.prpr.musedash.mod/files/skin test/
├─ character/
│  └─ char_1_rock/          ← キャラクター（名前固定の 5 種類）
│     ├─ char_1_rock.json
│     ├─ char_1_rock.atlas
│     └─ char_1_rock.png
└─ note/
   └─ 0512_road/            ← ノーツ（ゲームの元のスケルトン名）
      ├─ 0512_road.json
      ├─ 0512_road.atlas
      └─ 0512_road.png
```

- **キャラクター**のセット名は `char_3_black`、`char_1_sleepy`、`char_1_rock`、`char_1_rampage`、`char_3_violin` の 5 つです。該当キャラクターのバトルオブジェクトとゴーストに、全楽曲で適用されます（影はそのまま）。
- **ノーツ**のセット名は、ゲームのアセット名から `_SkeletonData` を取り除いたものです（`0512_road_SkeletonData` → `0512_road`）。**クリスマス楽曲にのみ**適用されます。ノーツのプレハブが呼び出すアニメーション名が 1 つでもスキンにない場合、そのノーツは元のものを使います。
- Spine **3.8** エディタで **JSON** として書き出したファイルだけを読み込みます（`.skel` バイナリは不可）。倍率は元の × 2 です（元の `.skel` を取り込んで修正したスキンは座標が半分になるという慣例によるもので、PC 版 MOD と同じです）。
- 3 つのファイルとフォルダの名前が同じである必要があり、`.atlas` の 1 行目のページ名が PNG の名前と一致している必要があります。形式が合わない場合は、ゲームがクラッシュしないようにそのセットをスキップし、`mod.log` に `skin-bad-files` として理由を残します。
- フォルダは PC から `adb push` で入れてください。スマートフォン内で作ったフォルダは、権限の関係で MOD が読めない場合があります。
- 作り方は PC 版のガイドを参照してください: [CUSTOM_SKIN_GUIDE](https://github.com/magjangin/muse-dash-test/blob/main/docs/guides/CUSTOM_SKIN_GUIDE.md)

---

## 🔍 MOD ログの確認

MOD の実行状況と判定の状態は、リアルタイムの JSON ログに記録されます:
```bash
adb shell cat /sdcard/Android/data/com.prpr.musedash.mod/files/mod.log
```

---

## 🗂️ プロジェクト構成

```text
mod/                 TypeScript MOD ソース（npm run build → dist/mod.js）
  test/              純粋なルールのオフライン検査（mod/ で node test/rules.test.mjs）
  src/bms/           BMS パーサーと #WAV 規格の解析
  src/hwa/           楽曲フォルダの探索、info.txt パーサー、難易度ごとの譜面、アシスタントアプリ同期、テキストエンコーディング判別
  src/chart/         ノーツ注入エンジン
  src/config.ts      グローバル設定ファイル（config.txt）の管理とホットリロード
  src/autoplay.ts    オートプレイのロジック
  src/allPerfect.ts  オールパーフェクトの判定昇格と金色バナー演出
  src/videoBga.ts    Unity VideoPlayer BGA（エンジン差し替え APK のみ、ノーツの背後の背景）
  src/engineSwap.ts  エンジン差し替え APK の空の C# コールバックをスキップするガード
  src/fever.ts       フィーバーチャージ制御
  src/battle/        ボス差し替え（boss）、シーン・タイマー（scene）、offset・ノーツ同期（sync）、精度（accuracy）、AP 判定（apRule）
  src/ghost.ts       ゴーストノーツのアルファ補正
  src/hitpoints.ts   判定ターゲットリングのシーン復元
  src/progress.ts    進行バーの同期
  src/hpText.ts      体力バーの文字「made in 화영왕」（カスタム楽曲）
  src/records.ts     カスタム楽曲のベスト記録の保存・表示（files/record/）
  src/recordArchive.ts  譜面ごとの記録保管ルール（files/record/archive/）
  src/safety.ts      オンライン遮断とセーブの安全装置
  src/saveCleanRules.ts セーブから消す仮想楽曲の一覧と整理タイミングのルール
  src/saveSelection.ts  セーブの「最後の選択」がカスタム楽曲なら公式楽曲に置き換えて保存（ルール: saveSelectionRules.ts）
  src/hiddenGuide.ts   選曲画面の隠し譜面解放案内（文言ルール: hiddenUnlockText.ts）
  src/christmas.ts   クリスマス背景・ボス（楽曲オプション、강제크리스마스）
  src/spine/         カスタム Spine スキン（キャラクター・ノーツ: ファイル検査、アセット作成、フック）
  src/tag/           「実験モード」タグ・仮想アルバム・仮想楽曲・カバー、一覧更新ルール（refreshRules）
  src/audio/         カスタム楽曲のプレビュー・本編オーディオクリップ（OGG の長さ、クリップの組み立て）
  src/cacheRestore.ts  patch OBB の tar キャッシュの無人復元
  src/probe.ts       ビルドごとの RVA 一致の検証（バージョンガード）
  src/frame.ts       毎フレームのコールバック（UnityGameManager.LoopUpdate）
  src/perf.ts        フレームのヒッチ・オーディオデコードのラグ計測
  src/watchdog.ts    フレーム停止の監視とスレッドのバックトレースのダンプ
  src/log.ts         mod.log の記録、feature guard、NativeCallback の GC 固定
  src/native.ts      Decimal、libc stat/readdir、固定 Il2Cpp 文字列、µs 時計
  src/il2cpp.ts      IL2CPP クラス検索キャッシュ、Unity Object の生成・生存確認などの共通ヘルパー
install/             PC 用ワンクリック自動インストールスクリプト（install.bat、install.ps1）
gadget/              Frida Gadget 設定（Script モード）
docs/                詳細な解析とドキュメント
  ARCHITECTURE.md                  内部フックの RVA とメモリレイアウト
  BUILD_CLONE.md                   複製版を手動でビルドする手順
  termux_install.md                Termux を使ったスマートフォン単体での手動インストール案内
  modder_guide_frida_gadget.md     なぜ Frida Gadget が Android IL2CPP モディングの要なのか?
  modder_cookbook_step_by_step.md  Android Unity IL2CPP モディング実践クックブック
  modder_study_roadmap_cs_to_ts.md C# モッダーのための TypeScript・Frida 学習ロードマップ
  paper_frida_gadget_android_modding.md  Frida Gadget によるアプリ内ランタイム注入アーキテクチャのホワイトペーパー
  paper_video_module_transplant.md       削られたビデオモジュールの移植（エンジン差し替え + VideoPlayer）
CHANGELOG.md         バージョンごとの変更履歴
```

---

## 🙏 クレジット

- [Frida](https://frida.re/) & Frida Gadget — 動的バイナリ計装エンジン
- [frida-il2cpp-bridge](https://github.com/vfsfitvnm/frida-il2cpp-bridge)（vfsfitvnm） — Il2Cpp の精密なバインディング
- [Il2CppDumper](https://github.com/Perfare/Il2CppDumper)、[apktool](https://apktool.org/)、[uber-apk-signer](https://github.com/patrickfav/uber-apk-signer)
- 元の PC 版 MOD: [magjangin/muse-dash-test](https://github.com/magjangin/muse-dash-test)
- Muse Dash © PeroPeroGames。本プロジェクトは、純粋な研究とオフラインでのカスタムプレイを目的とした非公式のファンプロジェクトです。

---

## 📄 ライセンス

コード: [MIT](LICENSE)。ゲーム関連のリソースと商標権は原著作権者に帰属します。
