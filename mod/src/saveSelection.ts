// 세이브 '마지막 선택'이 모드 곡을 가리키면 디스크에는 바닐라 값을 쓰고 저장이 끝나면 되돌린다
// (PC 모드 Patches/Save/SaveSelectionGuard.cs 이식). 규칙과 이유는 saveSelectionRules.ts.
import { log } from "./log.js";
import { readIl2CppString } from "./native.js";
import { gameClass } from "./il2cpp.js";
import { TAG_INDEX } from "./hwa/library.js";
import { SELECTION_KEYS, TAG_INDEX_KEY, anyPointsToModContent, isCompleteVanilla, replacementFor } from "./saveSelectionRules.js";
import type { Selection, SelectionKey } from "./saveSelectionRules.js";

// 이번 실행에서 본 마지막 바닐라 선택(셋 다 바닐라였던 때). 모드 없이 켜면 그 곡으로 돌아가게 디스크에 쓴다.
// 세션 첫 Save는 타이틀 화면에서 디스크 값 그대로 불리므로, 지난번 공식 곡이 여기 자연스럽게 잡힌다.
let lastVanilla: Selection | null = null;
// Save가 끝나면 되돌릴 값.
const pendingRestore: { variable: Il2Cpp.Object; key: SelectionKey; original: string }[] = [];
let lastLoggedSummary = "";
// SetResult가 값 변경 이벤트로 다시 Save를 부르면, 우리가 쓴 바닐라 값을 '사용자 선택'으로 오해하지 않게 막는다.
let busy = false;
// Save가 Save 안에서 다시 불리면 안쪽 onLeave가 바깥 저장이 끝나기 전에 값을 되돌리지 않게, 가장 바깥 호출만 다룬다.
let saveDepth = 0;
let loggedFailures = 0;
let loggedFirst = false;

function notNull(o: Il2Cpp.Object | null | undefined): Il2Cpp.Object | null {
    return o && !o.isNull() ? o : null;
}

function failOnce(t: string, e: unknown): void {
    if (loggedFailures++ < 5) log({ t, error: `${e}` });
}

/** Account.fields에서 세 키의 IVariable. 없는 키는 빠진다. */
function selectionVariables(dm: Il2Cpp.Object): Map<SelectionKey, Il2Cpp.Object> {
    const out = new Map<SelectionKey, Il2Cpp.Object>();
    const account = notNull(dm.method<Il2Cpp.Object>("get_Item").invoke(Il2Cpp.string("Account")));
    const fields = account ? notNull(account.tryMethod<Il2Cpp.Object>("get_fields")?.invoke()) : null;
    if (!fields) return out;
    for (const key of SELECTION_KEYS) {
        const k = Il2Cpp.string(key);
        if (!fields.method<boolean>("ContainsKey").invoke(k)) continue;
        const variable = notNull(fields.method<Il2Cpp.Object>("get_Item").invoke(k));
        if (variable) out.set(key, variable);
    }
    return out;
}

/**
 * 값을 문자열로 읽는다. 태그 인덱스는 박싱된 Int32라 unbox해서 읽는다
 * (PC는 GetResult<object>로 읽었다가 엉뚱한 수가 나와 GetResult<int>로 바꿨다, 2026-11-20).
 * 태그 인덱스가 Int32가 아니면 null: 같은 형식으로 다시 쓸 수 없으니 손대지 않는다.
 */
function readValue(variable: Il2Cpp.Object, key: SelectionKey): string | null {
    const r = notNull(variable.method<Il2Cpp.Object>("get_result").invoke());
    if (!r) return null;
    const cls = r.class.name;
    if (key === TAG_INDEX_KEY) return cls === "Int32" ? String(r.unbox().field<number>("m_value").value) : null;
    return cls === "String" ? (readIl2CppString(r.handle) ?? "") : null;
}

/** 키의 형식(태그 인덱스 = Int32, 나머지 = 문자열)에 맞춰 VariableUtils.SetResult로 쓴다(PC와 같은 경로). */
function writeValue(variable: Il2Cpp.Object, key: SelectionKey, text: string): void {
    const setResult = gameClass("Assets.Scripts.PeroTools.Nice.Interface.VariableUtils").method("SetResult", 2);
    if (key === TAG_INDEX_KEY) {
        const n = Number(text);
        if (!Number.isInteger(n)) throw new Error(`not an int: ${key}=${text}`);
        const mem = Memory.alloc(4);
        mem.writeS32(n);
        setResult.invoke(variable, new Il2Cpp.ValueType(mem, Il2Cpp.corlib.class("System.Int32").type).box());
        return;
    }
    setResult.invoke(variable, Il2Cpp.string(text));
}

function readAll(vars: Map<SelectionKey, Il2Cpp.Object>): Selection {
    const current: Selection = {};
    for (const [key, variable] of vars) {
        const v = readValue(variable, key);
        if (v !== null) current[key] = v;
    }
    return current;
}

/** DataManager.Save 진입: 모드 값이면 바닐라 값으로 바꿔 둔다. */
export function selectionBeforeSave(dm: Il2Cpp.Object): void {
    saveDepth++;
    if (busy || saveDepth > 1) return;
    busy = true;
    pendingRestore.length = 0;
    try {
        const vars = selectionVariables(dm);
        const current = readAll(vars);
        if (!loggedFirst) {
            // 세션 첫 Save는 타이틀 화면이라 디스크에서 읽은 값 그대로다: 지난번 저장이 바닐라 값이었는지 여기서 보인다.
            loggedFirst = true;
            log({ t: "save-selection-first", current });
        }
        if (!anyPointsToModContent(current, TAG_INDEX)) {
            if (isCompleteVanilla(current, TAG_INDEX)) lastVanilla = { ...current };
            return;
        }
        const parts: string[] = [];
        for (const key of SELECTION_KEYS) {
            const variable = vars.get(key);
            const original = current[key];
            if (!variable || original === undefined) continue;   // 못 읽은 값은 되돌릴 수 없으니 건드리지 않는다
            const replacement = replacementFor(key, lastVanilla, TAG_INDEX);
            writeValue(variable, key, replacement);
            pendingRestore.push({ variable, key, original });
            parts.push(`${key}=${original}→${replacement}`);
        }
        const summary = parts.join(", ");
        if (summary !== lastLoggedSummary) {
            lastLoggedSummary = summary;
            log({ t: "save-selection", replaced: parts });
        }
    } catch (e) {
        failOnce("save-selection-error", e);
        restorePending();
    } finally {
        busy = false;
    }
}

/** DataManager.Save 끝: 메모리 값을 원래대로(지금 화면은 커스텀 곡 그대로). */
export function selectionAfterSave(): void {
    saveDepth = Math.max(0, saveDepth - 1);
    if (busy || saveDepth > 0 || pendingRestore.length === 0) return;
    restorePending();
}

function restorePending(): void {
    busy = true;
    try {
        for (const p of pendingRestore) writeValue(p.variable, p.key, p.original);
    } catch (e) {
        failOnce("save-selection-restore-error", e);
    } finally {
        pendingRestore.length = 0;
        busy = false;
    }
}
