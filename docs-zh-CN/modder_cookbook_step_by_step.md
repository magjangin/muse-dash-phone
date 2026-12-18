[한국어](../docs/modder_cookbook_step_by_step.md) · [English](../docs-en/modder_cookbook_step_by_step.md) · [日本語](../docs-ja/modder_cookbook_step_by_step.md) · [简体中文](modder_cookbook_step_by_step.md)

> 本文档为韩语原版的翻译。

# [实战手册] 安卓 Unity IL2CPP 模组大师指南：从设备连接到 PC 模组移植的全流程 & 代码片段

**Android Unity IL2CPP Modding Step-by-Step Practical Cookbook: From Device Setup to PC Mod Porting with Concrete Code Snippets**

- **作者：** 和平 (화영왕)
- **目标读者：** “首次尝试安卓模组制作，或想把 PC 模组 (MelonLoader/BepInEx) 移植到移动端的模组作者”
- **准备工作：** 安卓手机、USB 数据线、PC (Windows/Linux/macOS)、Node.js、Java (JDK)

---

## 📌 一览全流程 (TL;DR)

```
[第1步: 手机设置]   ➔ 开启开发者选项 & USB 调试（与 PC 建立 adb 连接）
       ▼
[第2步: 提取应用]   ➔ 用 adb pull 将手机里的正版 APK 与 OBB 复制到 PC
       ▼
[第3步: 静态分析]   ➔ 用 Il2CppDumper 还原 C# 结构 (dump.cs/DummyDll) 并对照 PC 模组
       ▼
[第4步: 注入 Gadget]➔ 在 UnityPlayerActivity.smali 加 1 行 + 放入 libfrida-gadget.so + 打包 .mod 克隆包
       ▼
[第5步: 移植模组]   ➔ 将 PC 的 Harmony (C#) 代码 1:1 转换为 frida-il2cpp-bridge (TS) 代码片段
       ▼
[第6步: 热重载]     ➔ 仅需一行 adb push mod.js，无需重启游戏 0.5 秒实时生效！
```

---

## STEP 1. 准备手机并连接 USB 调试

启用 USB 调试让 PC 与手机能够通信。

1. **启用开发者选项**：
   * 在手机打开 `设置` ➔ `关于手机` ➔ `软件信息` ➔ **连续点击 `版本号` 7 次**。
   * 确认弹出“您已处于开发者模式”提示。
2. **开启 USB 调试**：
   * 打开 `设置` ➔ `开发者选项` ➔ **打开 `USB 调试` (ON)**。
3. **连接 PC 并授权**：
   * 用 USB 数据线将手机连到 PC。
   * 手机屏幕弹出“允许 USB 调试吗？”时，**勾选“一律允许使用这台计算机进行调试”并点 [允许]**。
4. **确认连接（PC 终端）**：
   ```bash
   adb devices
   ```
   * 输出示例：
     ```text
     List of devices attached
     R3CN10XXXXX    device
     ```
   * 若显示 `unauthorized` 请重新确认手机屏幕弹窗，若显示 `offline` 请重新插拔数据线。

---

## STEP 2. 从设备拉取正版 APK 与 OBB 文件 (Pull)

将设备中待改造应用的 APK 与大容量资源 (OBB) 复制到 PC 工作目录。

```bash
# 1. 搜索目标应用包名（例：musedash）
adb shell pm list packages | grep musedash
# 结果: package:com.prpr.musedash

# 2. 确认 APK 安装路径
adb shell pm path com.prpr.musedash
# 结果: package:/data/app/~~.../com.prpr.musedash-.../base.apk

# 3. 将 APK 下载到 PC
adb pull /data/app/~~.../com.prpr.musedash-.../base.apk ./com.prpr.musedash_v6.8.0.apk

# 4. 若有 OBB 文件也一并拉取
adb pull /sdcard/Android/obb/com.prpr.musedash/ ./obb_backup/
```

---

## STEP 3. 静态分析与 IL2CPP 符号转储（还原 C# 结构）

由于 IL2CPP 会把 C# 代码编译为 C++ 原生机器码，必须转储元数据才能查看内部结构。

### 3.1 解包 APK 并提取关键文件
```bash
# 使用 apktool 反编译 APK
apktool d com.prpr.musedash_v6.8.0.apk -o apk_decoded
```
在反编译文件夹中找到以下两个文件：
1. 原生引擎二进制：`apk_decoded/lib/arm64-v8a/libil2cpp.so`
2. 元数据文件：`apk_decoded/assets/bin/Data/Managed/Metadata/global-metadata.dat`

### 3.2 运行 Il2CppDumper
运行 `Il2CppDumper.exe` 并输入上述两个文件的路径。
* **生成的核心产物**：
  * `dump.cs`：包含游戏内所有类、结构体、方法签名、字段偏移与内存地址 (RVA) 的 C# 骨架文件。
  * `DummyDll/`：可用 ILSpy 或 dnSpy 打开查看的假 C# DLL 集合（`Assembly-CSharp.dll` 等）。

> **💡 分析技巧：**  
> 在 `dump.cs` 中搜索 PC 模组源码里使用的类名（如 `GameLogic.GameTouchPlay`）和方法名 (`TouchResult`)。移动端构建的类与方法结构 95% 以上与 PC 相同！

---

## STEP 4. 注入 Frida Gadget 并制作 Side-by-Side 克隆包

现在注入库让应用自行拉起 Frida 运行时，并克隆包名以保护正版存档数据。

### 4.1 向 smali 入口点注入加载器
用文本编辑器打开 `apk_decoded/smali/com/unity3d/player/UnityPlayerActivity.smali`。  
在 `.method protected onCreate(Landroid/os/Bundle;)V` 开头（annotation 块紧后面）插入下面 **2 行**：

```smali
# UnityPlayerActivity.smali -> onCreate 方法内部
.method protected onCreate(Landroid/os/Bundle;)V
    .locals 2

    # [注入代码开始] 强制加载 Frida Gadget
    const-string v0, "frida-gadget"
    invoke-static {v0}, Ljava/lang/System;->loadLibrary(Ljava/lang/String;)V
    # [注入代码结束]

    invoke-super {p0, p1}, Landroid/app/Activity;->onCreate(Landroid/os/Bundle;)V
    ...
```

### 4.2 放入 Frida Gadget 二进制与配置
1. 从 [Frida 官方 Release](https://github.com/frida/frida/releases) 下载 `frida-gadget-<版本>-android-arm64.so.xz` 并解压。
2. 改名为 `libfrida-gadget.so` 后复制到 `apk_decoded/lib/arm64-v8a/`。
3. 在同一目录创建 `libfrida-gadget.config.so` 并写入以下 JSON：

```json
{
  "interaction": {
    "type": "script",
    "path": "/storage/emulated/0/Android/data/com.prpr.musedash.mod/files/mod.js",
    "on_change": "reload"
  }
}
```
> **⚠️ 注意：** 安卓打包时若扩展名不是 `.so` 会被从原生库目录漏掉，因此配置文件名务必写为 `.config.so`。

### 4.3 配置 Side-by-Side 克隆包 (`AndroidManifest.xml`)
修改清单使其能与正版应用 (`com.prpr.musedash`) 共存安装不冲突：
1. `package="com.prpr.musedash"` ➔ `package="com.prpr.musedash.mod"`
2. 在所有 `<provider>` 标签的 `android:authorities="...特定值..."` 末尾加上 `.mod`（防止重复冲突）。
3. 将推送服务或权限标签中写明包名的地方全部改为 `.mod`。

### 4.4 重打包、签名并安装到设备
```bash
# 1. 重打包 APK
apktool b apk_decoded -o modded_unsigned.apk

# 2. 签名 (uber-apk-signer 或 apksigner)
uber-apk-signer -a modded_unsigned.apk --allowResign -o ./dist

# 3. 将正版 OBB 复制到克隆包目录
adb shell mkdir -p /sdcard/Android/obb/com.prpr.musedash.mod/
adb push ./obb_backup/main.632.com.prpr.musedash.obb /sdcard/Android/obb/com.prpr.musedash.mod/main.632.com.prpr.musedash.mod.obb

# 4. 安装克隆模组应用
adb install -r ./dist/modded_unsigned-aligned-debugSigned.apk
```

---

## STEP 5. 将 PC 模组 (C#) 移植为 Frida (TS) 的核心代码片段

将 PC 的 MelonLoader/Harmony 模组代码 1:1 转换为基于 `frida-il2cpp-bridge` 的 TypeScript 代码模式。

### 初始化项目（PC 工作目录）
```bash
mkdir my-mod && cd my-mod
npm init -y
npm install frida-il2cpp-bridge frida-java-bridge
npm install --save-dev frida-compile @types/frida-gum
```

---

### [模式 1] Harmony Postfix（篡改函数返回值 / 恒返回 true）
* **场景：** 像自动演奏开关这类返回布尔值的函数，希望它始终按 true 放行。

**PC C# (Harmony)：**
```csharp
[HarmonyPatch(typeof(DBSkill), "get_isAutoPlay")]
public class AutoPlayPatch {
    public static void Postfix(ref bool __result) {
        __result = true; // 始终自动演奏
    }
}
```

**Android TypeScript (Frida Gadget)：**
```typescript
import "frida-il2cpp-bridge";

Il2Cpp.perform(() => {
    const DBSkill = Il2Cpp.domain.assembly("Assembly-CSharp").image.class("Assets.Scripts.Database.DBSkill");
    
    // Hook get_isAutoPlay 方法
    DBSkill.method("get_isAutoPlay").implementation = function () {
        // 不调用原函数，直接恒返回 true
        return true;
    };
});
```

---

### [模式 2] Harmony Prefix（篡改传入参数并强制提升判定）
* **场景：** 实时将击打音符判定结果 (`Miss`/`Cool`/`Great`) 提升为 `Perfect`。

**PC C# (Harmony)：**
```csharp
[HarmonyPatch(typeof(GameTouchPlay), "TouchResult")]
public class PerfectPatch {
    public static void Prefix(ref int idx, ref bool isTouch, ref bool isLongPress) {
        // 修改参数或预处理
    }
    public static void Postfix(ref int __result) {
        __result = 4; // 强制 Perfect 判定
    }
}
```

**Android TypeScript (Frida Gadget)：**
```typescript
Il2Cpp.perform(() => {
    const GameTouchPlay = Il2Cpp.domain.assembly("Assembly-CSharp").image.class("GameLogic.GameTouchPlay");
    
    GameTouchPlay.method("TouchResult").implementation = function (idx: number, isTouch: boolean, isLongPress: boolean) {
        // 必要时调用原函数: const original = this.method("TouchResult").invoke(idx, isTouch, isLongPress);
        
        // 4 = 返回 Perfect 判定
        return 4;
    };
});
```

---

### [模式 3] 读写 Struct / Class 内部字段 (Memory Offset)
* **场景：** 需要强制覆写类或结构体实例的内部字段值时。

**PC C# (直接访问 / 反射)：**
```csharp
// 强制把 MusicInfo 实例的 unlockLevel 设为 0
musicInfo.unlockLevel = 0;
```

**Android TypeScript (Frida Gadget)：**
```typescript
Il2Cpp.perform(() => {
    const MusicInfo = Il2Cpp.domain.assembly("Assembly-CSharp").image.class("MusicInfo");
    
    MusicInfo.method("Init").implementation = function (id: number) {
        // 1. 先执行原初始化
        this.method("Init").invoke(id);
        
        // 2. 通过高级字段接口修改
        this.field("unlockLevel").value = 0;
        
        // 或直接按低级内存偏移写入 (参考 dump.cs 偏移 0xDC)
        // this.handle.add(0xDC).writeS32(0);
    };
});
```

---

### [模式 4] 拦截资源加载器并注入外部文件 (Custom Asset/Chart)
* **场景：** 在游戏加载内置 AssetBundle 时拦截并改为提供本地 BMS 或外部 OGG 音源。

**Android TypeScript (Frida Gadget)：**
```typescript
Il2Cpp.perform(() => {
    const ResourcesManager = Il2Cpp.domain.assembly("Assembly-CSharp").image.class("ResourcesManager");
    
    // 指定泛型或重载方法
    const loadMethod = ResourcesManager.method("LoadFromName");
    
    loadMethod.implementation = function (assetName: Il2Cpp.String) {
        const name = assetName.content;
        
        // 如果是请求我们定义的自定义曲目资源？
        if (name && name.startsWith("custom_chart_")) {
            console.log(`[Mod] 拦截自制谱面: ${name}`);
            // 返回自定义创建的对象指针或内存对象
            return getCustomStageInfo(name);
        }
        
        // 否则调用游戏原加载器
        return this.method("LoadFromName").invoke(assetName);
    };
});
```

---

### [模式 5] 调用安卓原生 Java 功能 (UI Toast / 硬件视频)
* **场景：** 弹出 Unity 引擎未提供的安卓原生 Toast 提示或播放视频。

**Android TypeScript (Frida Gadget)：**
```typescript
import Java from "frida-java-bridge";

// 进入 Java 运行时 (Frida 17+ 需从 frida-java-bridge 导入 Java)
Java.perform(() => {
    const Toast = Java.use("android.widget.Toast");
    const ActivityThread = Java.use("android.app.ActivityThread");
    
    const context = ActivityThread.currentApplication().getApplicationContext();
    
    // 在 UI 线程弹出 Toast 消息
    Java.scheduleOnMainThread(() => {
        Toast.makeText(context, Java.use("java.lang.String").$new("Muse Dash 模组已成功加载!"), 1).show();
    });
});
```

---

## STEP 6. 极速 0.5 秒热重载开发循环 (The Holy Grail)

这套架构最大的魔力在于**彻底省去了“编译 — 重装”过程**。

### 1. 配置脚本构建与推送命令
在 `package.json` 的 scripts 中登记以下快捷命令：

```json
{
  "scripts": {
    "build": "frida-compile src/index.ts -o dist/mod.js -c",
    "push": "npm run build && adb push dist/mod.js /sdcard/Android/data/com.prpr.musedash.mod/files/mod.js",
    "watch": "frida-compile src/index.ts -o dist/mod.js -w"
  }
}
```

### 2. 实战开发流程
1. 在手机上运行游戏（启动克隆应用）。
2. 在 PC 修改并保存 TypeScript 代码。
3. 在终端运行 `npm run push`（耗时：**0.5 秒**）。
4. **效果：** 手机上的 Frida Gadget 检测到文件变化，**在游戏保持运行的状态下立即生效新逻辑！**

---

## STEP 7. 无需 PC 的最终分发用 APK 打包

开发完成准备分发给其他用户时，把 `mod.js` 完全内嵌进 APK 中，让用户无需使用 PC 或 `adb`。

1. 将构建好的 `mod.js` 重命名复制为 `apk_decoded/lib/arm64-v8a/libfrida-gadget.script.so`。
2. 将 `libfrida-gadget.config.so` 改为相对路径：
   ```json
   {
     "interaction": {
       "type": "script",
       "path": "libfrida-gadget.script.so",
       "on_change": "ignore"
     }
   }
   ```
3. 用 `apktool b apk_decoded` 打包并签名分发 ➔ **做出只要安装就能直接运行模组的成品 APK！**

---

## 💡 总结：模组作者只需记住这 3 件事

1. **应用内注入：** 在 `UnityPlayerActivity.onCreate` 加一句 `System.loadLibrary("frida-gadget")` 就跨过了无 Root 门槛。
2. **克隆包：** 包名加上 `.mod` 即可与正版存档和平共存。
3. **热重载开发：** 配好 `on_change: reload`，一行 `adb push mod.js` 就能在 0.5 秒内刷新模组。
