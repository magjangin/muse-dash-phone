// 판정 지점(HitPoints) 설치 (PC 모드 Patches/Battle/UI/ExperimentHitPointInstaller.cs 이식).
// 커스텀 곡은 LoadScene을 info.txt 씬으로 돌리는데, 그러면 씬 로더가 그 씬의 HitPoints_<씬> 인스턴스(판정선 앞의 과녁 고리)를
// 빠뜨린다. 배틀 중 매 프레임 0.5초마다 시도: SceneObjectController 아래에 HitPoints_<씬>(Clone)이 없으면 복제해 붙이고,
// 다른 씬의 HitPoints 잔재는 지운다. 40번(약 20초) 실패하면 이번 판은 포기.
import { log } from "./log.js";
import { battleSerial, battleSong } from "./customChart.js";
import { onFrame } from "./frame.js";
import { coreClass, destroyUnityObject, findClass } from "./il2cpp.js";
import { pinnedString, readIl2CppString } from "./native.js";

const RETRY_MS = 500;
const MAX_ATTEMPTS = 40;

let state = { installed: false, gaveUp: false, attempts: 0, next: 0, serial: -1 };
let subControlClass: Il2Cpp.Class | null | undefined = undefined;
let fnGetName: NativeFunction<NativePointer, [NativePointerValue, NativePointerValue]> | null = null;
let socNamePtr: NativePointer | null = null;

function hitPointScene(name: string | null): number | null {
    const m = name ? /^HitPoints_(\d+)/i.exec(name) : null;
    return m ? parseInt(m[1], 10) : null;
}

function fastNameOf(o: Il2Cpp.Object): string {
    fnGetName ??= new NativeFunction(coreClass("UnityEngine.Object").method("get_name", 0).virtualAddress, "pointer", ["pointer", "pointer"]);
    return readIl2CppString(fnGetName(o.handle, NULL) as NativePointer) ?? "";
}

function findPrefab(prefabName: string, GameObject: Il2Cpp.Class): { go: Il2Cpp.Object | null; stats: object } {
    const resources = coreClass("UnityEngine.Resources").method<Il2Cpp.Array<Il2Cpp.Object>>("FindObjectsOfTypeAll", 1);
    if (subControlClass === undefined) subControlClass = findClass("Assets.Scripts.UI.GameMain.HitPointSubControl");
    if (subControlClass) {
        const comps = resources.invoke(subControlClass.type.object);
        for (let i = 0; i < comps.length; i++) {
            let tr: Il2Cpp.Object | null = comps.get(i).method<Il2Cpp.Object>("get_transform").invoke();
            for (let depth = 0; depth < 8 && tr && !tr.isNull(); depth++) {
                const go = tr.method<Il2Cpp.Object>("get_gameObject").invoke();
                if (fastNameOf(go) === prefabName) return { go, stats: { how: "subcontrol", objects: comps.length, found: true } };
                tr = tr.method<Il2Cpp.Object>("get_parent").invoke();
            }
        }
    }
    const all = resources.invoke(GameObject.type.object);
    for (let i = 0; i < all.length; i++) {
        const o = all.get(i);
        if (fastNameOf(o) === prefabName) return { go: o, stats: { how: "all", objects: all.length, found: true } };
    }
    return { go: null, stats: { how: "all", objects: all.length, found: false } };
}

function tryInstall(scene: number): boolean {
    const t0 = Date.now();
    const GameObject = coreClass("UnityEngine.GameObject");
    socNamePtr ??= pinnedString("SceneObjectController");
    const soc = GameObject.method<Il2Cpp.Object>("Find", 1).invoke(new Il2Cpp.String(socNamePtr));
    if (!soc || soc.isNull()) return false;
    const parent = soc.method<Il2Cpp.Object>("get_transform").invoke();
    const prefabName = `HitPoints_${String(scene).padStart(2, "0")}`;
    const cloneName = `${prefabName}(Clone)`;

    const childCount = parent.method<number>("get_childCount").invoke();
    let active: Il2Cpp.Object | null = null;
    const stale: Il2Cpp.Object[] = [];
    for (let i = 0; i < childCount; i++) {
        const go = parent.method<Il2Cpp.Object>("GetChild").invoke(i).method<Il2Cpp.Object>("get_gameObject").invoke();
        const cname = fastNameOf(go);
        if (!active && cname === cloneName) { active = go; continue; }
        if (hitPointScene(cname) !== null) stale.push(go);
    }
    let source = "existing";
    if (!active) {
        const prefab = findPrefab(prefabName, GameObject);
        log({ t: "hitpoints-scan", ms: Date.now() - t0, ...prefab.stats });
        if (!prefab.go) return false;
        active = coreClass("UnityEngine.Object").method<Il2Cpp.Object>("Instantiate", 1).overload("UnityEngine.Object").invoke(prefab.go);
        active.method("set_name").invoke(Il2Cpp.string(cloneName));
        active.method<Il2Cpp.Object>("get_transform").invoke().method("SetParent", 2).invoke(parent, false);
        active.method("SetActive").invoke(true);
        source = "instantiated";
    }
    for (const go of stale) destroyUnityObject(go);
    log({ t: "hitpoints", scene, source, removed: stale.length, ms: Date.now() - t0 });
    return true;
}

export function installHitPoints(): void {
    onFrame("hitpoints", () => {
        const song = battleSong();
        if (!song || song.manifest.scene == null) return;
        const s = battleSerial();
        if (state.serial !== s) state = { installed: false, gaveUp: false, attempts: 0, next: 0, serial: s };
        if (state.installed || state.gaveUp) return;
        const now = Date.now();
        if (now < state.next) return;
        state.next = now + RETRY_MS;
        if (++state.attempts > MAX_ATTEMPTS) {
            state.gaveUp = true;
            log({ t: "hitpoints-gave-up", scene: song.manifest.scene });
            return;
        }
        try {
            state.installed = tryInstall(song.manifest.scene);
        } catch (e) {
            log({ t: "hitpoints-error", error: `${e}` });
            state.gaveUp = true;
        }
    });
    log({ t: "hitpoints-ready" });
}
