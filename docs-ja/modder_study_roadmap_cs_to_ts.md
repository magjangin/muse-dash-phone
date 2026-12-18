[한국어](../docs/modder_study_roadmap_cs_to_ts.md) · [English](../docs-en/modder_study_roadmap_cs_to_ts.md) · [日本語](modder_study_roadmap_cs_to_ts.md) · [简体中文](../docs-zh-CN/modder_study_roadmap_cs_to_ts.md)

> このドキュメントは韓国語版の翻訳です。

# [モッダー学習ガイド] C# モッダーのための Android リバースエンジニアリング & Frida マスターロードマップ

**From C# to Native Reverse Engineering: The 4-Step Mastery Roadmap for Unity Android Modders**

- **執筆者:** ファピョン (화영왕)
- **対象読者:** 「PC で MelonLoader/Harmony による C# モディング経験はあるが、Android のオフセット・バイナリ・ARM64 アセンブリ・TypeScript には不慣れなモッダー」
- **目標:** `C# ➔ 静的解析 ➔ 動的解析 ➔ TypeScript` の 4 段階王道カリキュラムで Android IL2CPP モディングをマスターする

---

## 🧭 なぜ C# モッダーは Android で壁を感じるのか？

PC 環境（Mono または MelonLoader Il2Cpp ラッパー）では、コンパイラと MOD ローダーが裏側で面倒な処理をすべて肩代わりしてくれます:
```csharp
// PC C# 環境: すべての型とシンボルが C# オブジェクトとして包まれている
[HarmonyPatch(typeof(Player), "TakeDamage")]
public static void Prefix(Player __instance, ref int damage) {
    if (__instance.isInvincible) damage = 0;
}
```
しかし Android IL2CPP 環境に降りてくると:
1. C# コードは跡形もなく消え、**ARM64 機械語バイナリ (`libil2cpp.so`)** だけが残ります。
2. `Player` クラスはメモリ上の単なる**ポインタ（アドレス）**にすぎません。
3. `isInvincible` 変数は変数名ではなく `[x0 + 0x48]` のような**メモリオフセット**でアクセスする必要があります。

この馴染みのない概念のせいで、多くの C# モッダーが「Android は自分の領域ではない」と諦めてしまいます。  
しかし**原理さえ分かれば、C# の知識がそのまま Android モディング最強の武器**になります。  
下の 4 段階学習順に沿って進めば、誰でも自然にモバイルモッダーへステップアップできます。

---

# 📚 マスターロードマップ：4 段階の学習順

```
[STEP 1: C# 深掘り]  ➔ Unity メモリモデル（値型 vs 参照型、ヒープ構造）の本質理解
       ▼
[STEP 2: 静的解析]   ➔ Il2CppDumper 注釈の読み方 + il2cpp_asm.py でアセンブリを楽に読む
       ▼
[STEP 3: 動的解析]   ➔ Frida Interceptor でランタイムメモリアドレス・引数・戻り値を直接覗く
       ▼
[STEP 4: TypeScript] ➔ frida-il2cpp-bridge で PC Harmony のような直感的 MOD を完成させる
```

---

## STEP 1. C# 深掘り & Unity メモリモデルの本質理解

Android IL2CPP を理解するには、C# コードがメモリ上で実際にどう配置されるかを知る必要があります。

### 1.1 値型 (Value Type) vs 参照型 (Reference Type)
* **参照型 (`class`)**:
  * ヒープ (Heap) メモリに確保され、私たちが扱う変数は**メモリアドレス（ポインタ）**です。
  * すべての IL2CPP クラスインスタンスは先頭に **16 バイトヘッダ** を持ちます:
    * `+0x00`: `Il2CppClass*`（該当オブジェクトのクラス情報メタデータポインタ）
    * `+0x08`: `MonitorData*`（スレッド同期用データポインタ）
    * `+0x10`: **ここから実際の C# フィールド変数が始まります！**
* **値型 (`struct`, `int`, `float`, `Vector3` 等)**:
  * 16 バイトヘッダがありません！純粋にデータバイトだけが配列のようにメモリ上に並びます。
  * *Muse Dash 実戦例:* `MusicData` が `struct` であるため、`List<MusicData>` はヒープポインタの並びではなくメモリ上に `0x160` バイトずつ順番に埋め込まれています。

---

## STEP 2. 静的解析（IL2CPP シンボル復元）

アプリを実行せずにダンプファイルとバイナリを解析し、フックする関数の位置とフィールドオフセットを探し出す段階です。

### 2.1 Il2CppDumper 出力 (`dump.cs`) の読み方
Il2CppDumper を回すと C# 形式の `dump.cs` が出ます。ここで注釈を読み取れるようになる必要があります:

```csharp
// dump.cs 内部抜粋
public class MusicInfo // TypeDefIndex: 2841
{
    // Fields
    public string musicUid; // 0x18
    public string musicName; // 0x20
    public int unlockLevel; // 0xDC
    
    // Methods
    // RVA: 0x1CAC108 Offset: 0x1CAC108 VA: 0x1CAC108
    public void Init(int id) { }
}
```

* **`RVA: 0x1CAC108` (Relative Virtual Address, 相対仮想アドレス)**:
  * `libil2cpp.so` ファイルがメモリにロードされたときの、**ベースアドレスからの距離**です。
  * 実際のメモリアドレス = `libil2cpp.so の開始アドレス + 0x1CAC108`
* **`public int unlockLevel; // 0xDC` (Field Offset)**:
  * `MusicInfo` インスタンスポインタから **`+0xDC`（10 進数で 220 バイト）** 離れたメモリに `int` 型 `unlockLevel` 値が格納されているという意味です！

---

### 2.2 バイナリアセンブリを生で見ない：`il2cpp_asm.py` の活用

Ghidra や IDA Pro のような巨大な逆アセンブラは Android ARM64 ELF を開いて解析するのに時間がかかり、C# モッダーにとっては数万行のアセンブリコードが恐怖に映ります。

これを解決するために作られたツールが **`il2cpp_asm.py`** です。  
このツールは `dump.cs` と `script.json` を読み込み、**アセンブリコードの横に C# メソッド名と文字列注釈を親切に付けてくれます！**

#### 🛠️ 必須ライブラリのインストール
```bash
pip install capstone
```

#### 💻 `il2cpp_asm.py` 全ソースコード
下のスクリプトを作業フォルダに `tools/il2cpp_asm.py` として保存して使います:

```python
#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
il2cpp_asm — IL2CPP 메서드를 이름 주석이 달린 어셈블리로 출력합니다 (ARM64 · x64 / ELF · Mach-O · PE).
"""

import argparse
import bisect
import json
import os
import re
import struct
import sys

VERSION = "1.0"
MAX_FUNC = 0x4000
ADRP_WINDOW = 12

def die(msg, code=1):
    print(f"[il2cpp_asm] 오류: {msg}", file=sys.stderr)
    sys.exit(code)

CPU_ARM64, CPU_X86_64 = 0x0100000C, 0x01000007

def detect(blob, want_arch):
    if blob[:2] == b"MZ":
        pe = struct.unpack_from("<I", blob, 0x3C)[0]
        machine = struct.unpack_from("<H", blob, pe + 4)[0]
        arch = {0x8664: "x64", 0xAA64: "arm64"}.get(machine)
        if not arch: die(f"지원하지 않는 PE 머신 타입 0x{machine:X}")
        return arch, 0, "PE"
    if blob[:4] == b"\x7fELF":
        machine = struct.unpack_from("<H", blob, 0x12)[0]
        arch = {0xB7: "arm64", 0x3E: "x64"}.get(machine)
        if not arch: die(f"지원하지 않는 ELF 머신 타입 0x{machine:X} (ARM64 · x64만 지원)")
        return arch, 0, "ELF"
    die("PE 또는 ELF 형식이 아닙니다.")

class Symbols:
    def __init__(self, dump_cs, script_json):
        if not os.path.isfile(dump_cs): die(f"dump.cs가 없습니다: {dump_cs}")
        if not os.path.isfile(script_json): die(f"script.json이 없습니다: {script_json}")
        text = open(dump_cs, encoding="utf-8", errors="ignore").read()
        pairs = {}
        for m in re.finditer(r"// RVA: 0x([0-9A-Fa-f]+) Offset: 0x([0-9A-Fa-f]+) VA: 0x([0-9A-Fa-f]+)", text):
            pairs[int(m.group(1), 16)] = int(m.group(2), 16)
        if not pairs: die("dump.cs에서 RVA 주석을 찾지 못했습니다.")
        self.rvas = sorted(pairs)
        self.offsets = pairs

        d = json.load(open(script_json, encoding="utf-8"))
        self.methods, self.by_name, self.data, self.shared = {}, {}, {}, {}
        for x in d.get("ScriptMethod", []):
            self.methods.setdefault(x["Address"], x["Name"])
            self.shared.setdefault(x["Address"], set()).add(x["Name"])
            self.by_name.setdefault(x["Name"], []).append(x["Address"])
        for x in d.get("ScriptString", []):
            self.data.setdefault(x["Address"], "StringLiteral " + json.dumps(x["Value"], ensure_ascii=False)[:80])
        for key in ("ScriptMetadata", "ScriptMetadataMethod"):
            for x in d.get(key, []):
                self.data.setdefault(x["Address"], x["Name"])

    def file_offset(self, rva):
        if rva in self.offsets: return self.offsets[rva]
        i = bisect.bisect_right(self.rvas, rva) - 1
        return rva + (self.offsets[self.rvas[i]] - self.rvas[i]) if i >= 0 else None

    def end_of(self, rva):
        i = bisect.bisect_right(self.rvas, rva)
        nxt = self.rvas[i] if i < len(self.rvas) else rva + 0x400
        return min(nxt, rva + MAX_FUNC)

    def name_at(self, rva):
        if rva in self.methods:
            more = len(self.shared.get(rva, ())) - 1
            return self.methods[rva] + (f" (+{more}개 같은 주소)" if more > 0 else "")
        return self.data.get(rva)

    def find(self, classes, methods):
        hits = {}
        for cls in classes:
            got = [(a, n) for n, addrs in self.by_name.items() if n.startswith(cls + "$$") for a in addrs]
            hits.update({a: n for a, n in got if a not in hits})
        for q in methods:
            q = q.strip("'").replace("::", "$$")
            names = [q] if q in self.by_name else [n for n in self.by_name if n.split("$$", 1)[-1] == q]
            for n in names:
                for a in self.by_name[n]: hits.setdefault(a, n)
        return {a: n for a, n in hits.items() if a > 0}

def disasm_arm64(code, rva, start, end, sym):
    import capstone
    arch = getattr(capstone, "CS_ARCH_ARM64", None) or getattr(capstone, "CS_ARCH_AARCH64")
    md = capstone.Cs(arch, capstone.CS_MODE_ARM)
    pages, lines, named = {}, [], 0

    def reg(r): return "x" + r[1:] if r[:1] == "w" and r[1:].isdigit() else r

    for ins in md.disasm(code, rva):
        note = ""
        ops = [o.strip() for o in re.split(r",(?![^\[]*\])", ins.op_str)]
        mn = ins.mnemonic
        if mn in ("bl", "b") and ops and ops[0].startswith("#0x"):
            t = int(ops[0][1:], 16)
            if mn == "bl" or not (start <= t < end):
                n = sym.name_at(t)
                note = f"→ {n}" if n else f"→ sub_{t:X}"
                named += bool(n)
        elif mn == "adrp" and len(ops) == 2 and ops[1].startswith("#0x"):
            pages[reg(ops[0])] = (int(ops[1][1:], 16), ADRP_WINDOW)
        elif mn == "add" and len(ops) == 3 and reg(ops[1]) in pages and re.fullmatch(r"#(0x[0-9a-f]+|\d+)", ops[2]):
            v = pages[reg(ops[1])][0] + int(ops[2][1:], 0)
            n = sym.name_at(v)
            if n: note, named = f"&{n}", named + 1
            pages[reg(ops[0])] = (v, ADRP_WINDOW)
        elif mn.startswith(("ldr", "str")) and len(ops) >= 2:
            m = re.match(r"\[(\w+)(?:, #(0x[0-9a-f]+|\d+))?\]", ops[1])
            if m and reg(m.group(1)) in pages:
                v = pages[reg(m.group(1))][0] + (int(m.group(2), 0) if m.group(2) else 0)
                n = sym.name_at(v)
                if n: note, named = f"[{n}]", named + 1
            if mn.startswith("ldr"): pages.pop(reg(ops[0]), None)
        pages = {k: (v, left - 1) for k, (v, left) in pages.items() if left > 1}
        lines.append(f"{ins.address:#010x}  {mn:<8}{ins.op_str}" + (f"    ; {note}" if note else ""))
    return lines, named

def main():
    ap = argparse.ArgumentParser(description="IL2CPP 메서드 주석 디스어셈블러")
    ap.add_argument("--binary", required=True, help="libil2cpp.so 경로")
    ap.add_argument("--dump", required=True, help="dump.cs 경로")
    ap.add_argument("--script-json", required=True, help="script.json 경로")
    ap.add_argument("--method", dest="methods", action="append", default=[], help="분석할 메서드 (예: MusicInfo::Init)")
    ap.add_argument("--out", help="출력 파일 경로")
    a = ap.parse_args()

    import capstone
    blob = open(a.binary, "rb").read()
    arch, base_off, fmt = detect(blob, "arm64")
    sym = Symbols(a.dump, a.script_json)
    targets = sym.find([], a.methods)
    
    for rva in sorted(targets):
        end = sym.end_of(rva)
        fo = sym.file_offset(rva)
        code = blob[base_off + fo: base_off + fo + (end - rva)]
        lines, _ = disasm_arm64(code, rva, rva, end, sym)
        print(f"\n; ===== {targets[rva]}  RVA {rva:#x}")
        print("\n".join(lines))

if __name__ == "__main__":
    main()
```

#### 🚀 使い方および結果の読み方
```bash
python tools/il2cpp_asm.py --binary libil2cpp.so --dump dump.cs --script-json script.json --method "MusicInfo::Init"
```

**出力結果例:**
```armasm
; ===== MusicInfo$$Init  RVA 0x1cac108
0x01cac108  stp     x20, x19, [sp, #-0x20]!
0x01cac10c  str     x30, [sp, #0x10]
0x01cac110  mov     x19, x0                 ; x19 = this (MusicInfo インスタンス)
0x01cac114  mov     w20, w1                 ; w20 = id 引数
0x01cac118  bl      #0x1bcbb24              ; → ItemManager$$GetItemInfo
0x01cac120  str     w0, [x19, #0xdc]        ; this.unlockLevel = w0 (フィールドオフセット 0xDC に保存！)
0x01cac124  ldr     x30, [sp, #0x10]
0x01cac128  ldp     x20, x19, [sp], #0x20
0x01cac12c  ret
```
> **💡 核心:** アセンブリ全体を読み解く必要はありません！  
> `bl` の後ろに付く **`→ メソッド名`** と、`[x19, #0xdc]` のように**どのフィールドオフセットに値を書き込むか**だけを注釈で確認すれば、関数の内部動作を 10 秒で見抜けます。

---

## STEP 3. 動的解析 (Dynamic Instrumentation & Memory Inspection)

静的解析で関数位置 (RVA) とオフセットが分かったら、次はアプリを起動した状態で**実際にメモリへ入ってくる値をリアルタイム観察**します。

### 3.1 ARM64 呼出規約 (Calling Convention) 核心公式
ARM64 では関数が呼ばれる際、引数が CPU レジスタに順番に入ります:
* **`x0` (`args[0]`)**: インスタンスメソッドの場合は **`this` ポインタ**（静的メソッドは第 1 引数）
* **`x1` (`args[1]`)**: C# メソッドの第 1 パラメータ
* **`x2` (`args[2]`)**: C# メソッドの第 2 パラメータ
* **`x0` (`retval`)**: 関数が終了 (`onLeave`) する際の**戻り値**

### 3.2 Frida Interceptor 実戦コードスニペット
```typescript
// libil2cpp.so のモジュールベースアドレス取得
const base = Module.findBaseAddress("libil2cpp.so")!;

// MusicInfo::Init (RVA: 0x1CAC108) フック
Interceptor.attach(base.add(0x1CAC108), {
    onEnter(args) {
        const self = args[0]; // this ポインタ
        const id = args[1].toInt32(); // 第1引数 (id)
        
        console.log(`[Init 進入] this アドレス: ${self}, 曲 id: ${id}`);
    },
    onLeave(retval) {
        // 関数終了直後に this.unlockLevel (オフセット 0xDC) を強制的に 0 へ変更！
        // this ポインタを控えておいて修正
    }
});
```

---

## STEP 4. TypeScript & Frida Gadget 実戦移植

低水準オフセットとメモリ概念を理解できたら、いよいよ最終段階である **TypeScript 高水準 MOD 作成**へ進みます。

### 4.1 C# モッダーに TypeScript が馴染みやすい理由
* TypeScript は C# の生みの親であるアンダース・ヘルスバーグ (Anders Hejlsberg) が設計しており、C# と文法構造（インターフェース、ジェネリック、強い型付け、async/await）が 80% 以上似ています。
* `frida-il2cpp-bridge` を使えば低水準の RVA やバイトオフセット計算をライブラリが肩代わりしてくれます！

### 4.2 C# Harmony vs TypeScript Frida 1:1 比較
```typescript
// C# Harmony のようにクラスとメソッドを名前で直接探してフック！
Il2Cpp.perform(() => {
    // 1. ドメインからクラス取得
    const MusicInfo = Il2Cpp.domain.assembly("Assembly-CSharp").image.class("MusicInfo");
    
    // 2. メソッド実装を横取り
    MusicInfo.method("Init").implementation = function (id: number) {
        // オリジナル呼出
        this.method("Init").invoke(id);
        
        // C# フィールド名で直接値を書き換え（内部的に 0xDC オフセットを自動計算）
        this.field("unlockLevel").value = 0;
        
        console.log(`[Mod] 曲 ID ${id} のロックを解除しました。`);
    };
});
```

### 4.3 実戦トラブルシューティング：C# モッダーが Android Frida で最も踏みやすい罠 Top 5
1. **`Il2Cpp.perform` だけ呼んで起動時に `SIGABRT` クラッシュ**:
   - Android リンカーとモジュールオブザーバーが衝突する端末があります。`setInterval` で `Module.findBaseAddress("libil2cpp.so")` が取れるまでポーリングしてから `Il2Cpp.perform(..., "free")` でスクリプトスレッドを GC 停止対象から切り離してください。
2. **例外が出得る関数に `Interceptor.attach` を掛けて即終了**:
   - C# マネージド例外が Frida `attach` フレームを通過すると `Il2CppExceptionWrapper` abort になります。例外の可能性がある関数は `Interceptor.replace` に置き換え、`NativeCallback` 参照をモジュールグローバル配列に保持 (`keepCallback`) して JS GC 回収を防ぎます。
3. **Frida 17 で `Java is not defined` または `File.seek` 誤差**:
   - Frida 17 からグローバル `Java` が抜けたため `import Java from "frida-java-bridge"` の明記が必要です。またバイナリ/OGG パース時は `File.SEEK_CUR` でバッファ位置誤差が出るため常に `File.SEEK_SET` を使ってください。
4. **`CModule` グローバル変数への書込で `SIGSEGV`**:
   - TinyCC が生成したグローバル変数は読み取り専用ページに置かれ得ます。JS で `Memory.alloc(...)` によりメモリを確保し `extern` ポインタとして渡すのが安全です。
5. **新しい Unity UI を作ったのに画面に見えない、またはカスタム曲を選んだまま終了したら次回起動が空白画面**:
   - `Camera_2D` は通常 UI レイヤー (`layer = 5`) だけを描画するため、新しい `GameObject` のレイヤーを既存 UI 要素に揃えてください。また `DataManager.Save` 直前に仮想曲キー・最後の選択を公式値へ戻し、MOD を外したあともセーブが壊れないようにします。

### 4.4 なぜ最終的に LemonLoader (DLL) より Frida Gadget (TS) の方が現実的なのか？
- **LemonLoader + 事前ビルドバインディング (C# DLL):** C# モッダー視点では親しみやすく見えますが、実際には .NET ランタイム + `Il2CppInterop` 二重ロードによる激しい実機ラグ・長い起動・2GB APK 制限・元アプリ削除・バージョンアップごとに数十 MB のバインディング再ビルドという現実の壁に突き当たります。
- **Frida Gadget + TypeScript (`mod.js`):** 一度だけ複製 APK (`.mod`) を作っておけば、以降は `mod.js` ファイル 1 つで 0.5 秒ホットリロード開発と配布が完結し、元アプリ共存と 120fps 実機性能まで保証されます。**Android Unity IL2CPP モディングを実運用レベルで最後まで回し切るなら Frida Gadget の方がはるかに現実的な解法です。**

---

## 🎯 学習ロードマップ要約ガイドライン

1. **C# 構造体/クラス メモリ差異**をまず理解する（ポインタ感覚を掴む）。
2. 重い逆アセンブラの代わりに **`il2cpp_asm.py`** で気になるメソッドの注釈付きアセンブリを軽く眺める。
3. Frida `Interceptor.attach` で `args[0]` (`this`) とオフセットを直接コンソールに出力して**動的感覚**を養う。
4. 最終的な MOD コードは **`frida-il2cpp-bridge`** で C# のようにすっきりした TypeScript でビルドする。

この順序で取り組めば、C# の素養を持つモッダーなら誰でも数日で Android Unity IL2CPP を自在に操る専門モッダーへと成長できます。
