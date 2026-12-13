// 서버로 나가는 것 막기 + 세이브 오염 방지 정밀 청소 (PC SaveDataManagerPatch 이식).
import { keepCallback, log } from "./log.js";
import { readIl2CppString } from "./native.js";
import { customBattleCount } from "./customChart.js";
import { gameClass } from "./il2cpp.js";
import {
    ACCOUNT_DATA_LISTS, ACCOUNT_STRING_LISTS, ACHIEVEMENT_DATA_LISTS, ACHIEVEMENT_STRING_LISTS,
    isVirtualContentId, shouldCleanOnSave
} from "./saveCleanRules.js";
import { selectionAfterSave, selectionBeforeSave } from "./saveSelection.js";

const BLOCK: Record<string, number> = {
    "StatisticsManager::UploadScore(SceneUploadResultData)": 0x1ED32E8,
    "GameAccountSystem::Synchronize": 0x22F5D78
};

function notNull(o: Il2Cpp.Object | null | undefined): Il2Cpp.Object | null {
    return o && !o.isNull() ? o : null;
}

/** IData(DataObject·Data)의 fields 사전. */
function fieldsOf(data: Il2Cpp.Object): Il2Cpp.Object | null {
    return notNull(data.tryMethod<Il2Cpp.Object>("get_fields")?.invoke());
}

/** fields[key]의 IValue.get_result. 키가 없으면 null. (SingletonDataObject에는 GetVariable이 없다 — 예전 코드가 죽던 곳) */
function fieldResult(fields: Il2Cpp.Object, key: string): Il2Cpp.Object | null {
    const k = Il2Cpp.string(key);
    if (!fields.method<boolean>("ContainsKey").invoke(k)) return null;
    const variable = notNull(fields.method<Il2Cpp.Object>("get_Item").invoke(k));
    if (!variable) return null;
    return notNull(variable.method<Il2Cpp.Object>("get_result").invoke());
}

function objectText(o: Il2Cpp.Object): string {
    return o.class.name === "String" ? (readIl2CppString(o.handle) ?? "") : o.toString();
}

/** List<string>에서 가상 uid를 지운다. */
function cleanStringList(fields: Il2Cpp.Object, key: string): number {
    const list = fieldResult(fields, key);
    if (!list) return 0;
    let removed = 0;
    for (let j = list.method<number>("get_Count").invoke() - 1; j >= 0; j--) {
        const item = list.method<Il2Cpp.String>("get_Item").invoke(j);
        if (isVirtualContentId(item && !item.isNull() ? item.content : null)) {
            list.method("RemoveAt", 1).invoke(j);
            removed++;
        }
    }
    return removed;
}

/** List<IData>에서 fields["uid"]가 가상 uid인 원소를 지운다. */
function cleanDataList(fields: Il2Cpp.Object, key: string): number {
    const list = fieldResult(fields, key);
    if (!list) return 0;
    let removed = 0;
    for (let j = list.method<number>("get_Count").invoke() - 1; j >= 0; j--) {
        const item = notNull(list.method<Il2Cpp.Object>("get_Item").invoke(j));
        if (!item) continue;
        const itemFields = fieldsOf(item);
        const uid = itemFields ? fieldResult(itemFields, "uid") : null;
        if (uid && isVirtualContentId(objectText(uid))) {
            list.method("RemoveAt", 1).invoke(j);
            removed++;
        }
    }
    return removed;
}

/** 한 컬렉션(Achievement·Account)의 목록들을 정리한다. 목록 하나가 실패해도 나머지는 계속한다. */
function cleanLists(dm: Il2Cpp.Object, collection: string, dataLists: readonly string[], stringLists: readonly string[],
                    removed: Record<string, number>, errors: string[]): void {
    const data = notNull(dm.method<Il2Cpp.Object>("get_Item").invoke(Il2Cpp.string(collection)));
    const fields = data ? fieldsOf(data) : null;
    if (!fields) {
        errors.push(`${collection}: no fields`);
        return;
    }
    const run = (key: string, clean: (f: Il2Cpp.Object, k: string) => number) => {
        try {
            const n = clean(fields, key);
            if (n > 0) removed[`${collection}.${key}`] = n;
        } catch (e) {
            errors.push(`${collection}.${key}: ${e}`);
        }
    };
    for (const key of dataLists) run(key, cleanDataList);
    for (const key of stringLists) run(key, cleanStringList);
}

function cleanSaveData(dm: Il2Cpp.Object, reason: string): boolean {
    const started = Date.now();
    try {
        let removedFields = 0;

        // 1. 모든 컬렉션(Account, Task, IAP, StageAchievement 등)의 최상위 필드 중 가상 uid 키
        const uids = dm.method<Il2Cpp.Object>("GetUids").invoke();
        const n = uids.method<number>("get_Count").invoke();
        for (let i = 0; i < n; i++) {
            const collectionName = uids.method<Il2Cpp.String>("get_Item").invoke(i);
            const subData = notNull(dm.method<Il2Cpp.Object>("get_Item").invoke(collectionName));
            if (!subData) continue;
            try {
                const fields = fieldsOf(subData);
                if (!fields) continue;
                const fieldKeys = fields.method<Il2Cpp.Object>("get_Keys").invoke();
                if (fieldKeys.method<number>("get_Count").invoke() <= 0) continue;

                // Dictionary.Keys 순회 중 Remove 방지: Enumerator로 먼저 수집 후 제거
                const toRemove: string[] = [];
                const enumerator = fieldKeys.method<Il2Cpp.Object>("GetEnumerator").invoke();
                try {
                    while (enumerator.method<boolean>("MoveNext").invoke()) {
                        const k = enumerator.method<Il2Cpp.String>("get_Current").invoke()?.content ?? "";
                        if (isVirtualContentId(k)) toRemove.push(k);
                    }
                } finally {
                    enumerator.tryMethod("Dispose")?.invoke();
                }
                for (const k of toRemove) {
                    fields.method("Remove").invoke(Il2Cpp.string(k));
                    removedFields++;
                }
            } catch (_) {
                // fields 프로퍼티가 없는 서브데이터는 정상 통과
            }
        }

        // 2. Achievement·Account 안의 목록 (최고 기록, 클리어·풀콤보 목록, 실패 횟수, 최근 곡, 즐겨찾기 등)
        const removed: Record<string, number> = {};
        const errors: string[] = [];
        cleanLists(dm, "Achievement", ACHIEVEMENT_DATA_LISTS, ACHIEVEMENT_STRING_LISTS, removed, errors);
        cleanLists(dm, "Account", ACCOUNT_DATA_LISTS, ACCOUNT_STRING_LISTS, removed, errors);

        const removedItems = Object.values(removed).reduce((a, b) => a + b, 0);
        log({ t: "save-cleaned", reason, removedFields, removedItems, removed, ms: Date.now() - started });
        if (errors.length > 0) log({ t: "save-clean-list-error", errors: errors.slice(0, 5) });
        return true;
    } catch (e) {
        log({ t: "save-clean-error", error: `${e}` });
        return false;
    }
}

export function installSafety(): void {
    const base = Il2Cpp.module.base;
    for (const [name, rva] of Object.entries(BLOCK)) {
        let count = 0;
        Interceptor.replace(base.add(rva), keepCallback(new NativeCallback((_self: NativePointer, _arg: NativePointer) => {
            if (count++ < 3) log({ t: "blocked", name, count });
        }, "void", ["pointer", "pointer"])));
    }

    const dataManager = gameClass("Assets.Scripts.PeroTools.Nice.Datas.DataManager");
    let saveCalls = 0;
    let lastCleanedBattle: number | null = null;

    Interceptor.attach(dataManager.method("Save").virtualAddress, {
        onEnter(args) {
            if (saveCalls++ < 10) log({ t: "save-call", which: "Nice.Datas.DataManager", n: saveCalls });
            const dm = new Il2Cpp.Object(args[0]);
            const battles = customBattleCount();
            if (shouldCleanOnSave(battles, lastCleanedBattle)) {
                try {
                    if (cleanSaveData(dm, lastCleanedBattle === null ? "session-first" : `battle-${battles}`)) lastCleanedBattle = battles;
                } catch (e) {
                    log({ t: "save-clean-dispatch-error", error: `${e}` });
                }
            }
            // '마지막 선택'이 커스텀 곡이면 디스크엔 바닐라 값을 쓰고 onLeave에서 되돌린다(saveSelectionRules.ts).
            selectionBeforeSave(dm);
        },
        onLeave() {
            selectionAfterSave();
        }
    });

    log({ t: "safety-ready", blocked: Object.keys(BLOCK) });
}
