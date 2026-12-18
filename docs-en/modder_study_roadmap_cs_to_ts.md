[한국어](../docs/modder_study_roadmap_cs_to_ts.md) · [English](modder_study_roadmap_cs_to_ts.md) · [日本語](../docs-ja/modder_study_roadmap_cs_to_ts.md) · [简体中文](../docs-zh-CN/modder_study_roadmap_cs_to_ts.md)

> This is a translation of the Korean document.

# [Modder Study Guide] Android Reverse Engineering & Frida Mastery Roadmap for C# Modders

**From C# to Native Reverse Engineering: The 4-Step Mastery Roadmap for Unity Android Modders**

- **Author:** Hwapyeong (화영왕)
- **Target Audience:** "Modders who have done C# modding on PC with MelonLoader/Harmony, but are unfamiliar with Android offsets, binaries, ARM64 assembly, and TypeScript"
- **Core Goal:** Master Android IL2CPP modding through a structured 4-step curriculum: `C# ➔ Static Analysis ➔ Dynamic Analysis ➔ TypeScript`

---

## 🧭 Why Do C# Modders Hit a Wall on Android?

On PC (Mono or MelonLoader Il2Cpp wrappers), the compiler and mod loader handle all the tedious plumbing behind the scenes:
```csharp
// PC C# environment: every type and symbol is wrapped as a C# object
[HarmonyPatch(typeof(Player), "TakeDamage")]
public static void Prefix(Player __instance, ref int damage) {
    if (__instance.isInvincible) damage = 0;
}
```
Once you move down to Android IL2CPP:
1. C# code disappears without a trace, leaving only an **ARM64 machine-code binary (`libil2cpp.so`)**.
2. The `Player` class is simply a **pointer (address)** in memory.
3. The `isInvincible` field must be accessed not by name, but via a **memory offset** like `[x0 + 0x48]`.

Because of these unfamiliar concepts, many C# modders give up saying "Android isn't my territory."  
Yet **once you understand the principles, your C# knowledge becomes your strongest weapon on Android.**  
Follow the 4-step learning sequence below and any C# modder can naturally become a mobile modder.

---

# 📚 Master Roadmap: 4-Step Learning Sequence

```
[STEP 1: Deepen C#]        ➔ Understand Unity's memory model (Value vs Reference types, heap layout)
       ▼
[STEP 2: Static Analysis]  ➔ Read Il2CppDumper annotations + il2cpp_asm.py for annotated assembly
       ▼
[STEP 3: Dynamic Analysis] ➔ Peek live memory addresses, arguments, return values via Frida Interceptor
       ▼
[STEP 4: TypeScript]       ➔ Build a clean Harmony-like mod via frida-il2cpp-bridge
```

---

## STEP 1. Deepen C# & Understand Unity's Memory Model

To understand Android IL2CPP, you must know how C# code actually lays out in memory.

### 1.1 Value Type vs Reference Type
* **Reference Type (`class`)**:
  * Allocated on the heap; the variable we pass around is a **memory address (pointer)**.
  * Every IL2CPP class instance starts with a **16-byte header**:
    * `+0x00`: `Il2CppClass*` (pointer to the object's class metadata)
    * `+0x08`: `MonitorData*` (thread-synchronization pointer)
    * `+0x10`: **Actual C# instance fields begin here!**
* **Value Type (`struct`, `int`, `float`, `Vector3`, etc.)**:
  * Has NO 16-byte header! Raw data bytes are laid out sequentially like an array in memory.
  * *Muse Dash real example:* Because `MusicData` is a `struct`, `List<MusicData>`'s backing array is not a list of heap pointers — it stores `0x160`-byte elements back-to-back in memory.

---

## STEP 2. Static Analysis (IL2CPP Symbol Recovery)

Find target function locations and field offsets from dumps and binaries without running the app.

### 2.1 How to Read `Il2CppDumper` Output (`dump.cs`)
Running Il2CppDumper outputs a C#-shaped `dump.cs`. Learn to read its comments:

```csharp
// Excerpt from dump.cs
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

* **`RVA: 0x1CAC108` (Relative Virtual Address)**:
  * Distance from `libil2cpp.so`'s **base address** once loaded into memory.
  * Actual memory address = `base address of libil2cpp.so + 0x1CAC108`
* **`public int unlockLevel; // 0xDC` (Field Offset)**:
  * Means the `int` field `unlockLevel` lives **`+0xDC` (220 bytes in decimal)** past the `MusicInfo` instance pointer!

---

### 2.2 Don't Read Raw Disassembly: Use `il2cpp_asm.py`

Heavyweight disassemblers like Ghidra or IDA Pro take ages to open and analyze an Android ARM64 ELF, and tens of thousands of lines of raw assembly intimidate C# modders.

**`il2cpp_asm.py`** was written to solve this.  
It reads `dump.cs` and `script.json` and **annotates C# method names and string literals right next to the assembly instructions!**

#### 🛠️ Install Required Library
```bash
pip install capstone
```

#### 💻 Full Source Code of `il2cpp_asm.py`
Save the script below to `tools/il2cpp_asm.py` in your workspace:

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

#### 🚀 Usage & Reading the Output
```bash
python tools/il2cpp_asm.py --binary libil2cpp.so --dump dump.cs --script-json script.json --method "MusicInfo::Init"
```

**Example output:**
```armasm
; ===== MusicInfo$$Init  RVA 0x1cac108
0x01cac108  stp     x20, x19, [sp, #-0x20]!
0x01cac10c  str     x30, [sp, #0x10]
0x01cac110  mov     x19, x0                 ; x19 = this (MusicInfo instance)
0x01cac114  mov     w20, w1                 ; w20 = id argument
0x01cac118  bl      #0x1bcbb24              ; → ItemManager$$GetItemInfo
0x01cac120  str     w0, [x19, #0xdc]        ; this.unlockLevel = w0 (writes to field offset 0xDC!)
0x01cac124  ldr     x30, [sp, #0x10]
0x01cac128  ldp     x20, x19, [sp], #0x20
0x01cac12c  ret
```
> **💡 Key Takeaway:** You don't need to decipher all of the assembly!  
> Simply checking **`→ MethodName`** next to `bl` and **which field offset receives a write** like `[x19, #0xdc]` reveals what a function does in 10 seconds.

---

## STEP 3. Dynamic Analysis (Dynamic Instrumentation & Memory Inspection)

Once static analysis gives you RVAs and offsets, run the app and **observe live values arriving in memory in real time**.

### 3.1 Essential ARM64 Calling Convention Cheat Sheet
On ARM64, arguments arrive in CPU registers in order when a function is called:
* **`x0` (`args[0]`)**: **`this` pointer** for instance methods (1st arg for static methods)
* **`x1` (`args[1]`)**: 1st C# method parameter
* **`x2` (`args[2]`)**: 2nd C# method parameter
* **`x0` (`retval`)**: **Return value** on function exit (`onLeave`)

### 3.2 Practical Frida `Interceptor` Snippet
```typescript
// Find module base address of libil2cpp.so
const base = Module.findBaseAddress("libil2cpp.so")!;

// Hook MusicInfo::Init (RVA: 0x1CAC108)
Interceptor.attach(base.add(0x1CAC108), {
    onEnter(args) {
        const self = args[0]; // this pointer
        const id = args[1].toInt32(); // 1st arg (id)
        
        console.log(`[Init enter] this addr: ${self}, song id: ${id}`);
    },
    onLeave(retval) {
        // Right after function finishes, force this.unlockLevel (offset 0xDC) to 0!
        // Save `this` pointer from onEnter to modify it here
    }
});
```

---

## STEP 4. Practical Porting with TypeScript & Frida Gadget

Now that you understand low-level offsets and memory, move to the final step: **writing high-level mods in TypeScript**.

### 4.1 Why TypeScript Feels Familiar to C# Modders
* TypeScript was designed by Anders Hejlsberg — the father of C# — so its syntax (interfaces, generics, strong typing, `async/await`) is over 80% similar to C#.
* `frida-il2cpp-bridge` handles low-level RVA and byte-offset arithmetic for you!

### 4.2 C# Harmony vs TypeScript Frida 1:1 Comparison
```typescript
// Find classes and methods directly by name, just like C# Harmony!
Il2Cpp.perform(() => {
    // 1. Find class in domain
    const MusicInfo = Il2Cpp.domain.assembly("Assembly-CSharp").image.class("MusicInfo");
    
    // 2. Intercept method implementation
    MusicInfo.method("Init").implementation = function (id: number) {
        // Call original
        this.method("Init").invoke(id);
        
        // Modify field directly by C# name (computes 0xDC offset automatically)
        this.field("unlockLevel").value = 0;
        
        console.log(`[Mod] Unlocked song ID ${id}.`);
    };
});
```

### 4.3 Real-World Troubleshooting: Top 5 Pitfalls C# Modders Hit in Android Frida
1. **`SIGABRT` crash at boot after simply calling `Il2Cpp.perform`**:
   - Some devices crash when Android's linker collides with Frida's module observer. Poll `Module.findBaseAddress("libil2cpp.so")` with `setInterval` until non-null, then use `Il2Cpp.perform(..., "free")` to detach the script thread from GC stop-the-world pauses.
2. **Immediate abort after attaching `Interceptor.attach` to a throwing method**:
   - When a managed C# exception unwinds across a Frida `attach` frame, `Il2CppExceptionWrapper` aborts the app. Replace such targets with `Interceptor.replace` and retain `NativeCallback` references in a module-global array (`keepCallback`) so JS GC never collects them.
3. **`Java is not defined` or `File.seek` offset drift in Frida 17**:
   - Global `Java` was removed in Frida 17, so import it explicitly: `import Java from "frida-java-bridge"`. Also, `File.SEEK_CUR` exhibits buffer-relative drift when parsing binary/OGG streams, so always use `File.SEEK_SET`.
4. **`SIGSEGV` when writing to `CModule` global variables**:
   - Globals compiled by TinyCC may be placed on read-only pages. Allocate writable memory in JS via `Memory.alloc(...)` and pass it as an `extern` pointer instead.
5. **Newly created Unity UI is invisible, or quitting on a custom song leaves the next launch blank**:
   - `Camera_2D` typically draws only the UI layer (`layer = 5`), so match your new `GameObject`'s layer to existing UI elements. Also reset virtual song keys and last selection back to official values right before `DataManager.Save` so saves stay intact even after removing the mod.

### 4.4 Why Frida Gadget (TS) Beats LemonLoader (DLL) in Practice
- **LemonLoader + Pre-built Bindings (C# DLL):** Looks familiar to C# modders on paper, yet in reality hits double-runtime (`.NET` + `Il2CppInterop`) in-game stutter, slow startups, the 2GB APK ceiling, uninstalling the official app, and rebuilding tens of MB of bindings every update.
- **Frida Gadget + TypeScript (`mod.js`):** Once the cloned `.mod` APK is built once, both development and deployment reduce to a single `mod.js` with 0.5s hot reload, keeping the official app side-by-side and maintaining full 120fps gameplay. **To run Android Unity IL2CPP modding sustainably at real-world quality, Frida Gadget is the far more practical solution.**

---

## 🎯 Summary Study Checklist

1. Grasp **C# struct vs class memory layout** first (build pointer intuition).
2. Skip heavyweight disassemblers; skim annotated assembly for target methods lightly with **`il2cpp_asm.py`**.
3. Build **dynamic intuition** by printing `args[0]` (`this`) and offsets to console with Frida `Interceptor.attach`.
4. Write final production mod code in clean C#-like TypeScript using **`frida-il2cpp-bridge`**.

Following this order, any C# modder can master Android Unity IL2CPP modding within a few days.
