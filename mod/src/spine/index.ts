// 커스텀 Spine 스킨: 캐릭터(모든 곡)와 노트(크리스마스 곡만).
// PC 모드 Spine/CustomSkinInjector.cs + Patch_Inject_BlackGirlBattle.cs + NoteSkinInjector.cs + NoteSkinRules.cs + SkinFolderRules.cs 이식
// (PC d24b79d·6ab925f·4104ff5·9348d84·083ab43·d663c22).
import { guard, log } from "../log.js";
import { fileExists, makeDir } from "../native.js";
import { christmasReason } from "../christmas.js";
import { battleSerial } from "../customChart.js";
import { currentConfig } from "../config.js";
import { SKIN_ROOT, baseNameFromAssetName, setDir, setStamp } from "./files.js";
import { alive, buildAsset, classes, deadPart, freeBuiltAsset, materialOf, safeInvoke, syncShader } from "./build.js";
import { onFrame } from "../frame.js";
import { requiredAnimations } from "./actions.js";

// GameObject 이름 → 캐릭터 세트 (PC InjectHelper.TargetToBaseName). 그림자는 대상에서 뺀다(PC와 같음).
const CHARACTER_TARGETS: Record<string, string> = {
    "black_girl_battle(Clone)": "char_3_black", "black_girl_battle_ghost(Clone)": "char_3_black",
    "sleepy_girl_battle(Clone)": "char_1_sleepy", "sleepy_girl_battle_ghost(Clone)": "char_1_sleepy",
    "rock_girl_battle(Clone)": "char_1_rock", "rock_girl_battle_ghost(Clone)": "char_1_rock",
    "rampage_girl_battle(Clone)": "char_1_rampage", "rampage_girl_battle_ghost(Clone)": "char_1_rampage",
    "violin_girl_battle(Clone)": "char_3_violin", "violin_girl_battle_ghost(Clone)": "char_3_violin"
};
const CHARACTER_SCALE = 0.01;
const HALF_IMPORT_FACTOR = 2;
const DIAG_CHARACTER_STATE = false;

// ---- 캐시 ----
interface SetEntry { asset: Il2Cpp.Object | null; stamp: number; serial: number; }
const characterSets = new Map<string, Il2Cpp.Object | null>();
const noteSets = new Map<string, SetEntry>();
const ownAssets = new Set<string>();
const contractVerdicts = new Map<string, string[]>();
const warnedContracts = new Set<string>();

// 배틀 내 동일 노트 프리팹 재사용 시 2번째 클론부터는 스킨 조회·계약 검사를 전부 건너뛴다.
let noteCacheSerial = -1;
const noteResolveCache = new Map<string, Il2Cpp.Object | null>();
let noteInjected = 0;

/** 원본 머티리얼 이름 (캐시 키). 같은 스켈레톤이라도 본체와 고스트는 머티리얼이 달라(고스트는 Unlit/Ghost) 에셋을 따로 만든다. */
function materialKey(original: Il2Cpp.Object | null): string {
    try {
        const m = materialOf(original);
        if (!m) return "-";
        // @ts-ignore bind
        return (classes().getName.bind(m) as Il2Cpp.Method<Il2Cpp.String>).invoke()?.content ?? "-";
    } catch (_) {
        return "-";
    }
}

function characterAsset(base: string, original: Il2Cpp.Object | null): Il2Cpp.Object | null {
    const key = `${base}|${materialKey(original)}`;
    if (characterSets.has(key)) {
        const cached = characterSets.get(key)!;
        const dead = cached ? deadPart(cached) : null;
        if (!dead) {
            if (cached && syncShader(cached, original)) log({ t: "skin-shader-resync", label: `character:${key}`, serial: battleSerial() });
            return cached;
        }
        log({ t: "skin-asset-dead", label: `character:${key}`, part: dead });
        ownAssets.delete(cached!.handle.toString());
        freeBuiltAsset(cached!);
        characterSets.delete(key);
    }
    const dir = setDir("character", base);
    const asset = setStamp(dir, base) === 0 ? null : buildAsset(`character:${key}`, dir, base, CHARACTER_SCALE, original);
    if (asset) { ownAssets.add(asset.handle.toString()); }
    else log({ t: "skin-character-missing", base, dir });
    characterSets.set(key, asset);
    return asset;
}

function noteAsset(base: string, scale: number, original: Il2Cpp.Object): Il2Cpp.Object | null {
    const key = `${base}|${scale}|${materialKey(original)}`;
    const serial = battleSerial();
    let entry = noteSets.get(key);
    // 재검증은 배틀이 바뀔 때만 1회 수행 (배틀 도중 FUSE stat/access I/O 스터터 제거).
    if (entry && entry.serial === serial) return entry.asset;

    if (entry?.asset) {
        const dead = deadPart(entry.asset);
        if (!dead && syncShader(entry.asset, original)) log({ t: "skin-shader-resync", label: `note:${key}`, serial });
        if (dead) {
            log({ t: "skin-asset-dead", label: `note:${key}`, part: dead });
            ownAssets.delete(entry.asset.handle.toString());
            freeBuiltAsset(entry.asset);
            noteSets.delete(key);
            entry = undefined;
        }
    }

    const dir = setDir("note", base);
    const stamp = setStamp(dir, base);
    if (entry && entry.stamp === stamp) {
        entry.serial = serial;
        return entry.asset;
    }
    // 파일이 바뀌었다 → 다시 만든다(옛 에셋은 이미 씌운 노트가 쓰고 있을 수 있어 지우지 않는다).
    contractVerdicts.clear();
    warnedContracts.clear();
    let asset: Il2Cpp.Object | null = null;
    if (stamp !== 0) {
        asset = buildAsset(`note:${base}`, dir, base, scale, original);
        if (asset) { ownAssets.add(asset.handle.toString()); }
    }
    noteSets.set(key, { asset, stamp, serial });
    return asset;
}

// 노트 스킨을 씌울 곡인지(크리스마스 곡). Init은 노트 수만큼 불리므로 같은 판에서는 판정을 재사용한다.
let gateSerial = -1;
let gate: string | null = null;
function christmasGate(): string | null {
    const serial = battleSerial();
    if (serial !== gateSerial) {
        gateSerial = serial;
        gate = christmasReason();
        noteInjected = 0;
        if (noteCacheSerial !== serial) {
            noteCacheSerial = serial;
            noteResolveCache.clear();
        }
        log({ t: "note-skin-gate", serial, christmas: gate });
    }
    return gate;
}

function objectName(sac: Il2Cpp.Object): string | null {
    const k = classes();
    // @ts-ignore bind
    const go = (k.getGameObject.bind(sac) as Il2Cpp.Method<Il2Cpp.Object>).invoke();
    if (!go || go.isNull()) return null;
    // @ts-ignore bind
    return (k.getName.bind(go) as Il2Cpp.Method<Il2Cpp.String>).invoke()?.content ?? null;
}

function skeletonAnimationOf(sac: Il2Cpp.Object): Il2Cpp.Object | null {
    // @ts-ignore bind
    const ska = (classes().sacGetSka.bind(sac) as Il2Cpp.Method<Il2Cpp.Object>).invoke();
    return ska && !ska.isNull() ? ska : null;
}

function currentAsset(ska: Il2Cpp.Object): Il2Cpp.Object | null {
    // @ts-ignore bind
    const a = (classes().skaAssetField.bind(ska) as Il2Cpp.Field<Il2Cpp.Object>).value;
    return a && !a.isNull() ? a : null;
}

let swapLogged = 0;
function skeletonDataOf(ska: Il2Cpp.Object): NativePointer {
    const skel = ska.handle.add(0xC0).readPointer();   // SkeletonRenderer.skeleton
    return skel.isNull() ? NULL : skel.add(0x10).readPointer();   // Skeleton.data
}
function swapAsset(sac: Il2Cpp.Object, ska: Il2Cpp.Object, asset: Il2Cpp.Object, initSkField: boolean): void {
    const k = classes();
    // @ts-ignore bind
    (k.skaAssetField.bind(ska) as Il2Cpp.Field<Il2Cpp.Object>).value = asset;
    // @ts-ignore bind
    (k.skaInitialize.bind(ska) as Il2Cpp.Method).invoke(true);
    if (initSkField) safeInvoke(k.sacInitSkField, sac, [ska]);
    // 교체가 실제로 먹었는지 검증은 최초 몇 회만 수행 (이후 수백 개 노트마다 GetSkeletonData 호출 생략).
    if (swapLogged < 5) {
        // @ts-ignore bind
        const ours = (k.getSkeletonData.bind(asset) as Il2Cpp.Method<Il2Cpp.Object>).invoke(true).handle;
        const ok = skeletonDataOf(ska).equals(ours);
        if (!ok || swapLogged === 0) {
            swapLogged++;
            log({ t: ok ? "skin-swap-ok" : "skin-swap-failed", valid: ska.handle.add(0xB8).readU8() });
        }
    }
}

const seenOtherCharacters = new Set<string>();

// 진단: 캐릭터에 씌운 뒤 3초 지나 렌더러 상태를 한 번 남긴다(DIAG_CHARACTER_STATE가 true일 때만).
const watched: { ska: Il2Cpp.Object; asset: Il2Cpp.Object; name: string; at: number; serial: number }[] = [];
function f32(p: NativePointer): number { return Math.round(p.readFloat() * 1000) / 1000; }
function characterState(w: typeof watched[number]): Record<string, unknown> {
    const k = classes();
    const st: Record<string, unknown> = { object: w.name, serial: w.serial };
    if (!alive(w.ska)) { st.ska = "dead"; return st; }
    st.assetSame = currentAsset(w.ska)?.handle.equals(w.asset.handle) ?? false;
    // @ts-ignore bind
    const ours = (k.getSkeletonData.bind(w.asset) as Il2Cpp.Method<Il2Cpp.Object>).invoke(true).handle;
    const skel = w.ska.handle.add(0xC0).readPointer();
    st.dataSame = !skel.isNull() && skel.add(0x10).readPointer().equals(ours);
    st.valid = w.ska.handle.add(0xB8).readU8();
    if (!skel.isNull()) {
        st.rgba = [f32(skel.add(0x60)), f32(skel.add(0x64)), f32(skel.add(0x68)), f32(skel.add(0x6C))];
        st.scale = [f32(skel.add(0x74)), f32(skel.add(0x78))];
        st.xy = [f32(skel.add(0x7C)), f32(skel.add(0x80))];
    }
    const go = w.ska.method<Il2Cpp.Object>("get_gameObject").invoke();
    st.active = go.method<boolean>("get_activeInHierarchy").invoke();
    st.enabledSka = w.ska.method<boolean>("get_enabled").invoke();
    const mr = new Il2Cpp.Object(w.ska.handle.add(0xA8).readPointer());
    if (mr.handle.isNull() || !alive(mr)) { st.renderer = "none"; return st; }
    st.rendererEnabled = mr.method<boolean>("get_enabled").invoke();
    const mats = mr.method<Il2Cpp.Array<Il2Cpp.Object>>("get_sharedMaterials").invoke();
    st.materials = [] as string[];
    for (let i = 0; i < mats.length; i++) {
        const m = mats.get(i);
        if (!alive(m)) { (st.materials as string[]).push("dead"); continue; }
        const tex = m.method<Il2Cpp.Object>("get_mainTexture").invoke();
        (st.materials as string[]).push(`${m.method<Il2Cpp.String>("get_name").invoke()?.content}|${m.method<Il2Cpp.Object>("get_shader").invoke().method<Il2Cpp.String>("get_name").invoke()?.content}|tex:${alive(tex) ? tex.method<Il2Cpp.String>("get_name").invoke()?.content : "dead"}|q${m.method<number>("get_renderQueue").invoke()}`);
    }
    const b = mr.method<Il2Cpp.ValueType>("get_bounds").invoke();
    const ext = b.field<Il2Cpp.ValueType>("m_Extents").value;
    const ctr = b.field<Il2Cpp.ValueType>("m_Center").value;
    const v = (x: Il2Cpp.ValueType) => ["x", "y", "z"].map(c => Math.round(x.field<number>(c).value * 1000) / 1000);
    st.extents = v(ext);
    st.center = v(ctr);
    st.sortingOrder = mr.method<number>("get_sortingOrder").invoke();
    st.layer = go.method<number>("get_layer").invoke();
    return st;
}
let checkInstalled = false;
function watchCharacter(ska: Il2Cpp.Object, asset: Il2Cpp.Object, name: string): void {
    if (!DIAG_CHARACTER_STATE) return;
    watched.push({ ska, asset, name, at: Date.now(), serial: battleSerial() });
    if (checkInstalled) return;
    checkInstalled = true;
    onFrame("spine-skin-check", () => {
        if (watched.length === 0) return;
        const now = Date.now();
        for (let i = watched.length - 1; i >= 0; i--) {
            if (now - watched[i].at < 3000) continue;
            const w = watched.splice(i, 1)[0];
            try { log({ t: "skin-character-state", ...characterState(w) }); }
            catch (e) { log({ t: "skin-character-state-error", object: w.name, error: `${e}` }); }
        }
    });
}

function tryCharacter(sac: Il2Cpp.Object, name: string, where: string): boolean {
    const base = CHARACTER_TARGETS[name];
    if (!base) {
        if (name.includes("_battle") && !seenOtherCharacters.has(name)) {
            seenOtherCharacters.add(name);
            log({ t: "skin-character-other", object: name });
        }
        return false;
    }
    const ska = skeletonAnimationOf(sac);
    if (!ska) return true;
    const original = currentAsset(ska);
    if (original && ownAssets.has(original.handle.toString()) && where !== "start") return true;
    const asset = characterAsset(base, original);
    if (!asset) return true;
    swapAsset(sac, ska, asset, false);
    log({ t: "skin-character", object: name, base, where });
    watchCharacter(ska, asset, name);
    return true;
}

function stripCloneSuffix(name: string): string {
    const idx = name.indexOf("(Clone)");
    return idx >= 0 ? name.slice(0, idx) : name;
}

function tryNote(sac: Il2Cpp.Object, name: string): void {
    if (!christmasGate()) return;
    const ska = skeletonAnimationOf(sac);
    if (!ska) return;
    const original = currentAsset(ska);
    if (!original) return;
    const origKey = original.handle.toString();
    if (ownAssets.has(origKey)) return;

    const prefab = stripCloneSuffix(name);
    const resolveKey = `${origKey}|${prefab}`;
    if (noteResolveCache.has(resolveKey)) {
        const resolved = noteResolveCache.get(resolveKey)!;
        if (!resolved) return;
        swapAsset(sac, ska, resolved, true);
        noteInjected++;
        if (noteInjected === 1 || noteInjected % 200 === 0) log({ t: "note-skin", count: noteInjected, base: prefab, prefab });
        return;
    }

    const k = classes();
    // @ts-ignore bind
    const origName = (k.getName.bind(original) as Il2Cpp.Method<Il2Cpp.String>).invoke()?.content ?? null;
    const base = baseNameFromAssetName(origName);
    if (!base) { noteResolveCache.set(resolveKey, null); return; }
    const scale = original.handle.add(k.sdaScaleOffset).readFloat() * HALF_IMPORT_FACTOR;
    const asset = noteAsset(base, scale, original);
    if (!asset) { noteResolveCache.set(resolveKey, null); return; }

    const required = requiredAnimations(sac);
    const contractKey = `${asset.handle}|${required.join("\u0001")}`;
    let missing = contractVerdicts.get(contractKey);
    if (!missing) {
        // @ts-ignore bind
        const data = (k.getSkeletonData.bind(asset) as Il2Cpp.Method<Il2Cpp.Object>).invoke(true);
        missing = [];
        for (const n of required) {
            // @ts-ignore bind
            const anim = (k.findAnimation.bind(data) as Il2Cpp.Method<Il2Cpp.Object>).invoke(Il2Cpp.string(n));
            if (!anim || anim.isNull()) missing.push(n);
        }
        contractVerdicts.set(contractKey, missing);
    }
    if (missing.length > 0) {
        if (!warnedContracts.has(contractKey)) {
            warnedContracts.add(contractKey);
            log({ t: "note-skin-contract", base, prefab, missing });
        }
        noteResolveCache.set(resolveKey, null);
        return;
    }

    noteResolveCache.set(resolveKey, asset);
    swapAsset(sac, ska, asset, true);
    noteInjected++;
    if (noteInjected === 1 || noteInjected % 200 === 0) log({ t: "note-skin", count: noteInjected, base, prefab });
}

/** 시작 시 빈 폴더를 만들어 둔다(PC EnsureSetFolders). */
function ensureFolders(): void {
    for (const dir of [SKIN_ROOT, `${SKIN_ROOT}/character`, `${SKIN_ROOT}/note`]) {
        if (!fileExists(dir)) makeDir(dir);
    }
}

export function installSpineSkin(): void {
    guard("skin-folders", ensureFolders);
    const sac = classes().sac;

    Interceptor.attach(sac.method("Init", 2).virtualAddress, {
        onEnter(args) { (this as any).self = args[0]; },
        onLeave() {
            if (!currentConfig.enableSpineSkin) return;
            guard("spine-skin-init", () => {
                const self = new Il2Cpp.Object((this as any).self);
                const name = objectName(self);
                if (!name) return;
                if (tryCharacter(self, name, "init")) return;
                tryNote(self, name);
            });
        }
    });
    // 재시작·재진입 때 캐릭터에 다시 씌운다(PC Patch_Inject_OnControllerStart). 노트는 여기서 안 한다.
    Interceptor.attach(sac.method("OnControllerStart", 0).virtualAddress, {
        onEnter(args) { (this as any).self = args[0]; },
        onLeave() {
            if (!currentConfig.enableSpineSkin) return;
            guard("spine-skin-start", () => {
                const self = new Il2Cpp.Object((this as any).self);
                const name = objectName(self);
                if (name && CHARACTER_TARGETS[name]) {
                    const ska = skeletonAnimationOf(self);
                    const cur = ska ? currentAsset(ska) : null;
                    if (cur && ownAssets.has(cur.handle.toString())) return;   // 이미 씌움
                    tryCharacter(self, name, "start");
                }
            });
        }
    });
    log({ t: "spine-skin-ready", root: SKIN_ROOT });
}
