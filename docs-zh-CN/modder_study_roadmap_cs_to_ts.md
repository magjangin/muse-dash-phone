[한국어](../docs/modder_study_roadmap_cs_to_ts.md) · [English](../docs-en/modder_study_roadmap_cs_to_ts.md) · [日本語](../docs-ja/modder_study_roadmap_cs_to_ts.md) · [简体中文](modder_study_roadmap_cs_to_ts.md)

> 本文档为韩语原版的翻译。

# [模组作者学习指南] 面向 C# 模组作者的安卓逆向工程 & Frida 精通路线图

**From C# to Native Reverse Engineering: The 4-Step Mastery Roadmap for Unity Android Modders**

- **作者：** 和平 (화영왕)
- **目标读者：** “在 PC 用 MelonLoader/Harmony 做过 C# 模组，但对安卓的偏移、二进制、ARM64 汇编和 TypeScript 感到陌生的模组作者”
- **核心目标：** 通过 `C# ➔ 静态分析 ➔ 动态分析 ➔ TypeScript` 四步正统课程精通安卓 IL2CPP 模组制作

---

## 🧭 为什么 C# 模组作者会在安卓遇到壁垒？

在 PC 环境（Mono 或 MelonLoader Il2Cpp 包装器）下，编译器和模组加载器在后台替我们处理好了所有繁琐工作：
```csharp
// PC C# 环境：所有类型和符号都被包装成 C# 对象
[HarmonyPatch(typeof(Player), "TakeDamage")]
public static void Prefix(Player __instance, ref int damage) {
    if (__instance.isInvincible) damage = 0;
}
```
但降到安卓 IL2CPP 环境后：
1. C# 代码消失得无影无踪，只剩下 **ARM64 机器码二进制 (`libil2cpp.so`)**。
2. `Player` 类不过是内存中的一个**指针（地址）**。
3. `isInvincible` 变量不能按变量名访问，必须通过像 `[x0 + 0x48]` 这样的**内存偏移**访问。

面对这些陌生概念，很多 C# 模组作者会觉得“安卓不是我的领域”而放弃。  
但**只要理解原理，C# 知识就会原原本本成为安卓模组制作的最强武器**。  
按下面四步学习顺序推进，任何人都能水到渠成地成长为移动端模组作者。

---

# 📚 精通路线图：4 步学习顺序

```
[STEP 1: 深入 C#]    ➔ 理解 Unity 内存模型（值类型 vs 引用类型、堆结构）的本质
       ▼
[STEP 2: 静态分析]   ➔ 看懂 Il2CppDumper 注释 + 用 il2cpp_asm.py 轻松读汇编
       ▼
[STEP 3: 动态分析]   ➔ 用 Frida Interceptor 实时窥探运行时内存地址/参数/返回值
       ▼
[STEP 4: TypeScript] ➔ 用 frida-il2cpp-bridge 完成像 PC Harmony 一样直观的模组
```

---

## STEP 1. 深入 C# & 理解 Unity 内存模型的本质

要理解安卓 IL2CPP，必须先知道 C# 代码在内存中实际是如何安放的。

### 1.1 值类型 (Value Type) vs 引用类型 (Reference Type)
* **引用类型 (`class`)**：
  * 分配在堆 (Heap) 内存中，我们操作的变量是**内存地址（指针）**。
  * 所有 IL2CPP 类实例最前面都有一个 **16 字节头部**：
    * `+0x00`：`Il2CppClass*`（该对象的类信息元数据指针）
    * `+0x08`：`MonitorData*`（线程同步用数据指针）
    * `+0x10`：**真正的 C# 字段变量从这里开始！**
* **值类型 (`struct`, `int`, `float`, `Vector3` 等)**：
  * 没有 16 字节头部！纯粹只有数据字节像数组一样按顺序排在内存中。
  * *Muse Dash 实战例子：* 因为 `MusicData` 是 `struct`，所以 `List<MusicData>` 里放的不是堆指针列表，而是每隔 `0x160` 字节顺序嵌在内存里。

---

## STEP 2. 静态分析（还原 IL2CPP 符号）

不运行应用，直接分析转储文件与二进制，找出我们要 Hook 的函数位置与字段偏移。

### 2.1 如何阅读 Il2CppDumper 产物 (`dump.cs`)
跑完 Il2CppDumper 会生成 C# 形式的 `dump.cs`。需要学会看懂里面的注释：

```csharp
// dump.cs 内部节选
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

* **`RVA: 0x1CAC108`（相对虚拟地址，Relative Virtual Address）**：
  * 当 `libil2cpp.so` 加载进内存时，**距离模块基址的偏移距离**。
  * 实际内存地址 = `libil2cpp.so 起始地址 + 0x1CAC108`
* **`public int unlockLevel; // 0xDC` (字段偏移，Field Offset)**：
  * 表示在距离 `MusicInfo` 实例指针 **`+0xDC`（十进制 220 字节）** 的内存中保存着 `int` 型 `unlockLevel` 值！

---

### 2.2 不要生啃裸汇编：使用 `il2cpp_asm.py`

Ghidra 或 IDA Pro 这种庞大反汇编器打开并分析安卓 ARM64 ELF 要等半天，上万行汇编也会让 C# 模组作者望而生畏。

为了解决这个问题而开发了 **`il2cpp_asm.py`**。  
它读取 `dump.cs` 和 `script.json`，**在汇编代码旁边贴心地标出 C# 方法名和字符串注释！**

#### 🛠️ 安装必需库
```bash
pip install capstone
```

#### 💻 `il2cpp_asm.py` 完整源码
将下方脚本保存为工作目录下的 `tools/il2cpp_asm.py` 即可使用：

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

#### 🚀 使用方法与结果解读
```bash
python tools/il2cpp_asm.py --binary libil2cpp.so --dump dump.cs --script-json script.json --method "MusicInfo::Init"
```

**输出结果示例：**
```armasm
; ===== MusicInfo$$Init  RVA 0x1cac108
0x01cac108  stp     x20, x19, [sp, #-0x20]!
0x01cac10c  str     x30, [sp, #0x10]
0x01cac110  mov     x19, x0                 ; x19 = this (MusicInfo 实例)
0x01cac114  mov     w20, w1                 ; w20 = id 参数
0x01cac118  bl      #0x1bcbb24              ; → ItemManager$$GetItemInfo
0x01cac120  str     w0, [x19, #0xdc]        ; this.unlockLevel = w0 (写入字段偏移 0xDC!)
0x01cac124  ldr     x30, [sp, #0x10]
0x01cac128  ldp     x20, x19, [sp], #0x20
0x01cac12c  ret
```
> **💡 核心要点：** 不需要读懂整段汇编！  
> 只要通过注释看清 `bl` 后面的 **`→ 方法名`** 以及像 `[x19, #0xdc]` 这样**往哪个字段偏移写值**，10 秒就能看穿函数内部行为。

---

## STEP 3. 动态分析 (Dynamic Instrumentation & Memory Inspection)

通过静态分析拿到函数位置 (RVA) 和偏移后，就在应用运行时**实时观察进入内存的真实数值**。

### 3.1 ARM64 调用约定 (Calling Convention) 核心公式
在 ARM64 中调用函数时，参数会依次放入 CPU 寄存器：
* **`x0` (`args[0]`)**：如果是实例方法则为 **`this` 指针**（静态方法则为第 1 个参数）
* **`x1` (`args[1]`)**：C# 方法的第 1 个参数
* **`x2` (`args[2]`)**：C# 方法的第 2 个参数
* **`x0` (`retval`)**：函数结束 (`onLeave`) 时的**返回值**

### 3.2 Frida Interceptor 实战代码片段
```typescript
// 获取 libil2cpp.so 模块基址
const base = Module.findBaseAddress("libil2cpp.so")!;

// Hook MusicInfo::Init (RVA: 0x1CAC108)
Interceptor.attach(base.add(0x1CAC108), {
    onEnter(args) {
        const self = args[0]; // this 指针
        const id = args[1].toInt32(); // 第 1 个参数 (id)
        
        console.log(`[进入 Init] this 地址: ${self}, 曲目 id: ${id}`);
    },
    onLeave(retval) {
        // 函数结束瞬间强制把 this.unlockLevel (偏移 0xDC) 改为 0！
        // 在 onEnter 记下 this 指针后在此修改
    }
});
```

---

## STEP 4. TypeScript & Frida Gadget 实战移植

理解了底层偏移与内存概念后，进入最后一步：**用 TypeScript 编写高级模组**。

### 4.1 为什么 TypeScript 对 C# 模组作者如此亲切
* TypeScript 由 C# 之父安德斯·海尔斯伯格 (Anders Hejlsberg) 设计，与 C# 的语法结构（接口、泛型、强类型、async/await）80% 以上相似。
* 使用 `frida-il2cpp-bridge` 时，底层 RVA 与字节偏移计算都由库代为完成！

### 4.2 C# Harmony vs TypeScript Frida 1:1 对比
```typescript
// 像 C# Harmony 一样直接按名称查找类与方法进行 Hook！
Il2Cpp.perform(() => {
    // 1. 在域中查找类
    const MusicInfo = Il2Cpp.domain.assembly("Assembly-CSharp").image.class("MusicInfo");
    
    // 2. 拦截方法实现
    MusicInfo.method("Init").implementation = function (id: number) {
        // 调用原函数
        this.method("Init").invoke(id);
        
        // 按 C# 字段名直接改值 (内部自动计算 0xDC 偏移)
        this.field("unlockLevel").value = 0;
        
        console.log(`[Mod] 曲目 ID ${id} 已解锁。`);
    };
});
```

### 4.3 实战排坑：C# 模组作者在安卓 Frida 最常踩的 Top 5 陷阱
1. **只调 `Il2Cpp.perform` 导致启动时 `SIGABRT` 崩溃**：
   - 部分设备中安卓链接器与模块观察器会冲突。先用 `setInterval` 轮询直到 `Module.findBaseAddress("libil2cpp.so")` 不为空，再用 `Il2Cpp.perform(..., "free")` 把脚本线程从 GC 暂停对象中分离。
2. **给可能抛异常的函数挂 `Interceptor.attach` 后直接闪退**：
   - 一旦 C# 托管异常穿过 Frida `attach` 栈帧，就会触发 `Il2CppExceptionWrapper` abort。可能抛异常的函数应改用 `Interceptor.replace`，并把 `NativeCallback` 引用存进模块全局数组 (`keepCallback`) 防止被 JS GC 回收。
3. **Frida 17 中报错 `Java is not defined` 或 `File.seek` 偏移错位**：
   - 从 Frida 17 起移除了全局 `Java`，必须显式写 `import Java from "frida-java-bridge"`。另外解析二进制/OGG 时 `File.SEEK_CUR` 会受缓冲区位置偏差影响，务必始终用 `File.SEEK_SET`。
4. **往 `CModule` 全局变量写值导致 `SIGSEGV`**：
   - TinyCC 生成的全局变量可能放在只读页中。应在 JS 侧用 `Memory.alloc(...)` 分配可写内存后作为 `extern` 指针传入才安全。
5. **新建了 Unity UI 却在屏幕上看不见，或选中自制曲退出后下次启动变空白界面**：
   - `Camera_2D` 通常只渲染 UI 图层 (`layer = 5`)，因此新建 `GameObject` 的图层要与现有 UI 元素对齐。此外要在 `DataManager.Save` 前把虚拟曲键与最后选择清理回官方值，才能保证卸掉模组后存档不损坏。

### 4.4 为什么最终 Frida Gadget (TS) 比 LemonLoader (DLL) 更现实？
- **LemonLoader + 预构建绑定 (C# DLL)：** 对 C# 模组作者看似亲切，但实际会撞上 .NET 运行时 + `Il2CppInterop` 双重加载带来的严重真机卡顿、漫长启动、2GB APK 上限、删除原版应用、每次游戏更新都重编几十 MB 绑定的现实高墙。
- **Frida Gadget + TypeScript (`mod.js`)：** 只需制作一次克隆 APK (`.mod`)，之后仅凭一个 `mod.js` 文件就能完成 0.5 秒热重载开发与分发，还能保留原版共存并稳住 120fps 真机性能。**要把安卓 Unity IL2CPP 模组真正做到日常实用水准，Frida Gadget 是现实得多的方案。**

---

## 🎯 学习路线图总结指南

1. 先理解 **C# 结构体与类的内存差异**（建立指针概念）。
2. 别用笨重的反汇编器，用 **`il2cpp_asm.py`** 轻松浏览目标方法的带注释汇编。
3. 用 Frida `Interceptor.attach` 把 `args[0]` (`this`) 和偏移直接打到控制台，培养**动态手感**。
4. 最终模组代码通过 **`frida-il2cpp-bridge`** 以像 C# 一样干净的 TypeScript 构建。

按此顺序上手，任何具备 C# 背景的模组作者都能在几天内成长为游刃有余驾驭安卓 Unity IL2CPP 的专业模组作者。
