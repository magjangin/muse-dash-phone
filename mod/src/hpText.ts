// 체력바 글자 "250/250" → "made in 화영왕" (PC Patches/UI/Custom/HpMod 이식). 커스텀 곡 배틀에서만, 설정 없이 항상 켠다.
import { log } from "./log.js";
import { battleSerial, battleSong } from "./customChart.js";
import { gameClass, makeColor, makeVector2, unityClass } from "./il2cpp.js";
import { nowUs, pinnedString } from "./native.js";
import { perfMark } from "./perf.js";

const LABEL = "made in 화영왕";
const TEXT_FIELD = "text";   // ChangeHealthValue.text (UnityEngine.UI.Text) +0x18
const COST_LOGS = 4;         // 배틀마다 처음 4번만 비용을 남긴다 (이후 메인 스레드 동기 flush 제거)

type SetText = NativeFunction<void, [NativePointer, NativePointer, NativePointer]>;
interface Target { self: NativePointer; text: NativePointer; setText: SetText | null; method: NativePointer; }

let textOffset = -1;
let label: NativePointer | null = null;
let serial = -1;
let costCalls = 0;
const targets: Target[] = [];                   // 배틀당 2개뿐이므로 배열 포인터 비교로 .toString() 할당 제거
const setTextFns = new Map<string, SetText>();  // set_text MethodInfo* → 호출 함수

function addOrGet(go: Il2Cpp.Object, klass: Il2Cpp.Class): Il2Cpp.Object | null {
    const type = klass.type.object;
    const found = go.method<Il2Cpp.Object>("GetComponent", 1).invoke(type);
    if (found && !found.isNull()) return found;
    const added = go.method<Il2Cpp.Object>("AddComponent", 1).invoke(type);
    return added && !added.isNull() ? added : null;
}

function style(text: Il2Cpp.Object): void {
    const before = {
        text: text.method<Il2Cpp.String>("get_text").invoke()?.content ?? null,
        fontSize: text.method<number>("get_fontSize").invoke()
    };
    text.method("set_fontSize").invoke(18);
    text.method("set_color").invoke(makeColor(1, 1, 1, 1));
    text.method("set_fontStyle").invoke(1);   // FontStyle.Bold
    text.method("set_alignment").invoke(4);   // TextAnchor.MiddleCenter
    const go = text.method<Il2Cpp.Object>("get_gameObject").invoke();
    const shadow = addOrGet(go, unityClass("UnityEngine.UI", "UnityEngine.UI.Shadow"));
    if (shadow) {
        shadow.method("set_effectColor").invoke(makeColor(0, 0, 0, 0.6));
        shadow.method("set_effectDistance").invoke(makeVector2(1, 1));
    }
    const outline = addOrGet(go, unityClass("UnityEngine.UI", "UnityEngine.UI.Outline"));
    if (outline) {
        outline.method("set_effectColor").invoke(makeColor(0.1, 0.1, 0.1, 1));
        outline.method("set_effectDistance").invoke(makeVector2(0.5, 0.5));
    }
    log({ t: "hp-text-styled", before, shadow: shadow !== null, outline: outline !== null });
}

function resolve(self: NativePointer, hook: string): Target {
    const text = self.add(textOffset).readPointer();
    const target: Target = { self, text, setText: null, method: NULL };
    if (text.isNull()) {
        log({ t: "hp-text-target", hook, self: self.toString(), text: null });
        return target;
    }
    const obj = new Il2Cpp.Object(text);
    try { style(obj); } catch (e) { log({ t: "hp-text-style-error", hook, error: `${e}` }); }
    const method = obj.method("set_text", 1);
    const key = method.handle.toString();
    let fn = setTextFns.get(key);
    if (fn === undefined) {
        fn = new NativeFunction(method.virtualAddress, "void", ["pointer", "pointer", "pointer"]) as SetText;
        setTextFns.set(key, fn);
    }
    target.setText = fn;
    target.method = method.handle;
    log({ t: "hp-text-target", hook, self: self.toString(), text: text.toString(), cls: obj.class.name, setText: method.virtualAddress.sub(Il2Cpp.module.base).toString() });
    return target;
}

function apply(self: NativePointer, hook: string): void {
    const curSerial = battleSerial();
    if (serial !== curSerial) { serial = curSerial; targets.length = 0; costCalls = 0; }
    let idx = -1;
    for (let i = 0; i < targets.length; i++) {
        if (targets[i].self.equals(self)) { idx = i; break; }
    }
    let target = idx >= 0 ? targets[idx] : undefined;
    if (target === undefined || !self.add(textOffset).readPointer().equals(target.text)) {
        target = resolve(self, hook);
        if (idx >= 0) targets[idx] = target; else targets.push(target);
    }
    if (target.setText === null) return;
    target.setText(target.text, label!, target.method);
}

export function installHpText(): void {
    const klass = gameClass("ChangeHealthValue");
    textOffset = klass.field(TEXT_FIELD).offset;
    label = pinnedString(LABEL);
    for (const name of ["OnGameStart", "OnHpRateChange"]) {
        const method = klass.method(name, 3);
        Interceptor.attach(method.virtualAddress, {
            onEnter(args) { this.self = args[0]; },
            onLeave() {
                if (battleSong() === null) return;
                const needTiming = costCalls < COST_LOGS;
                const t0 = needTiming ? nowUs() : 0;
                try { apply(this.self as NativePointer, name); }
                catch (e) { log({ t: "hp-text-error", hook: name, error: `${e}` }); }
                if (needTiming) {
                    const us = nowUs() - t0;
                    log({ t: "hp-text-cost", hook: name, n: ++costCalls, us });
                    if (us >= 1000) perfMark(`hp-text:${Math.round(us / 1000)}`);
                }
            }
        });
    }
    log({ t: "hp-text-ready", textOffset });
}
