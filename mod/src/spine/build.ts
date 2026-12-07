// Spine 스킨 에셋 만들기 (spineSkin.ts에서 분리, 2026-11-13). 게임에 든 spine-unity를 그대로 부른다.
// PNG → Texture2D(이름 = 아틀라스 첫 페이지 줄) → SpineAtlasAsset.CreateRuntimeInstance → json TextAsset
//   → SkeletonDataAsset.CreateRuntimeInstance(scale). PC CustomSkinInjector.BuildAsset.
import { log } from "../log.js";
import { byteArrayFromFile, coreClass, destroyUnityObject, gameClass, isNull, isUnityAlive, keepUnityAsset, requireClass, unityClass } from "../il2cpp.js";
import { atlasTextureName, checkSetFiles, readTextFile } from "./files.js";

let K: ReturnType<typeof loadClasses> | null = null;
function loadClasses() {
    const sda = requireClass("Spine.Unity.SkeletonDataAsset");
    const atlas = requireClass("Spine.Unity.SpineAtlasAsset");
    const ska = requireClass("Spine.Unity.SkeletonAnimation");
    const sac = gameClass("SpineActionController");
    const comp = coreClass("UnityEngine.Component");
    const obj = coreClass("UnityEngine.Object");
    const mat = coreClass("UnityEngine.Material");
    return {
        texture2D: coreClass("UnityEngine.Texture2D"),
        textAsset: coreClass("UnityEngine.TextAsset"),
        shader: coreClass("UnityEngine.Shader"),
        loadImage: unityClass("UnityEngine.ImageConversionModule", "UnityEngine.ImageConversion").method<boolean>("LoadImage", 3),
        atlasCreate: atlas.method("CreateRuntimeInstance", 4)
            .overload("UnityEngine.TextAsset", "UnityEngine.Texture2D[]", "UnityEngine.Shader", "System.Boolean"),
        // 원본 머티리얼을 본떠(셰이더·렌더 순서·키워드) 새 머티리얼을 만드는 오버로드
        atlasCreateFromMaterial: atlas.method("CreateRuntimeInstance", 4)
            .overload("UnityEngine.TextAsset", "UnityEngine.Texture2D[]", "UnityEngine.Material", "System.Boolean"),
        sdaCreate: sda.method("CreateRuntimeInstance", 4)
            .overload("UnityEngine.TextAsset", "Spine.Unity.AtlasAssetBase", "System.Boolean", "System.Single"),
        getSkeletonData: sda.method<Il2Cpp.Object>("GetSkeletonData", 1),
        findAnimation: requireClass("Spine.SkeletonData").method<Il2Cpp.Object>("FindAnimation", 1),
        sdaScaleOffset: sda.field("scale").offset,
        sdaAtlasAssetsField: sda.field<Il2Cpp.Array<Il2Cpp.Object>>("atlasAssets"),
        atlasMaterialsField: atlas.field<Il2Cpp.Array<Il2Cpp.Object>>("materials"),
        skaInitialize: ska.method("Initialize", 1),
        skaAssetField: ska.field<Il2Cpp.Object>("skeletonDataAsset"),
        sac,
        sacInitSkField: sac.method("InitSkField", 1),
        sacGetSka: sac.method<Il2Cpp.Object>("get_skeletonAnimation"),
        getGameObject: comp.method<Il2Cpp.Object>("get_gameObject"),
        getName: obj.method<Il2Cpp.String>("get_name"),
        matGetMainTexture: mat.method<Il2Cpp.Object>("get_mainTexture"),
        matGetShader: mat.method<Il2Cpp.Object>("get_shader"),
        matSetShader: mat.method("set_shader", 1),
        matGetKeywords: mat.method<Il2Cpp.Object>("get_shaderKeywords"),
        matSetKeywords: mat.method("set_shaderKeywords", 1),
        matGetRenderQueue: mat.method<number>("get_renderQueue"),
        matSetRenderQueue: mat.method("set_renderQueue", 1)
    };
}
export const classes = () => (K ??= loadClasses());

// ---- 예외를 받는 호출 (il2cpp_runtime_invoke) ----
// 주의(2026-11-13 실측): 이 경로로 bool·float 같은 값 인자를 넘기면 게임에 제대로 안 들어간다
// (Initialize(true)가 false로 동작해 교체가 안 됐고, CreateRuntimeInstance의 scale이 0이 되어 메시가 한 점으로 모였다).
// 그래서 참조 인자만 받는 호출(InitSkField)에만 쓴다. 값 인자가 있는 Spine 호출은 브리지로 직접 부르고, 대신 파일을 미리 검사한다.
let runtimeInvoke: NativeFunction<NativePointer, [NativePointer, NativePointer, NativePointer, NativePointer]> | null = null;
const invokeParamsScratch = Memory.alloc(32);
const invokeExcScratch = Memory.alloc(8);

export function safeInvoke(method: Il2Cpp.Method, instance: Il2Cpp.Object | null, args: (Il2Cpp.Object | null)[]): NativePointer {
    runtimeInvoke ??= new NativeFunction(Il2Cpp.module.getExportByName("il2cpp_runtime_invoke"), "pointer", ["pointer", "pointer", "pointer", "pointer"]);
    const params = args.length <= 4 ? invokeParamsScratch : Memory.alloc(args.length * 8);
    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        params.add(i * 8).writePointer(a === null ? NULL : a.handle);
    }
    invokeExcScratch.writePointer(NULL);
    const ret = runtimeInvoke(method.handle, instance ? instance.handle : NULL, params, invokeExcScratch);
    const e = invokeExcScratch.readPointer();
    if (!e.isNull()) throw new Error(`${method.name} 예외: ${describeException(e)}`);
    return ret;
}

function describeException(p: NativePointer): string {
    try {
        const o = new Il2Cpp.Object(p);
        const msg = o.tryField<Il2Cpp.String>("_message")?.value?.content ?? "";
        return `${o.class.name}: ${msg}`;
    } catch (_) {
        return p.toString();
    }
}

const assetHandles = new Map<string, Il2Cpp.GCHandle[]>();
let keepWarned = false;

function keep(o: Il2Cpp.Object, bag: Il2Cpp.GCHandle[]): Il2Cpp.Object {
    bag.push(o.ref(true));
    try {
        keepUnityAsset(o);
    } catch (e) {
        if (!keepWarned) { keepWarned = true; log({ t: "skin-keep-error", cls: o.class.name, error: `${e}` }); }
    }
    return o;
}

export function freeBuiltAsset(sda: Il2Cpp.Object): void {
    const key = sda.handle.toString();
    const bag = assetHandles.get(key);
    if (!bag) return;
    assetHandles.delete(key);
    for (const h of bag) {
        try { h.free(); } catch (_) { /* 무시 */ }
    }
}

/** UnityEngine.Object가 살아 있는지(네이티브 쪽이 지워지면 C# 래퍼만 남아 op_Implicit가 false). */
export const alive = isUnityAlive;

function atlasMaterials(atlasAsset: Il2Cpp.Object): Il2Cpp.Object[] {
    // @ts-ignore bind는 타입 정의에 숨어 있다
    const mats = (classes().atlasMaterialsField.bind(atlasAsset) as Il2Cpp.Field<Il2Cpp.Array<Il2Cpp.Object>>).value;
    const out: Il2Cpp.Object[] = [];
    if (mats && !mats.isNull()) for (let i = 0; i < mats.length; i++) out.push(mats.get(i));
    return out;
}

/** 우리가 만든 스킨 에셋에서 지워진 부분의 이름. 다 살아 있으면 null. 캐시를 다시 쓰기 전에 본다. */
export function deadPart(sda: Il2Cpp.Object): string | null {
    try {
        if (!alive(sda)) return "skeletonDataAsset";
        const k = classes();
        // @ts-ignore bind
        const atlases = (k.sdaAtlasAssetsField.bind(sda) as Il2Cpp.Field<Il2Cpp.Array<Il2Cpp.Object>>).value;
        if (!atlases || atlases.isNull() || atlases.length === 0) return "atlasAssets";
        const atlas = atlases.get(0);
        if (!alive(atlas)) return "atlasAsset";
        const mats = atlasMaterials(atlas);
        if (mats.length === 0) return "materials";
        for (const m of mats) {
            if (!alive(m)) return "material";
            // @ts-ignore bind
            const tex = (k.matGetMainTexture.bind(m) as Il2Cpp.Method<Il2Cpp.Object>).invoke();
            if (!alive(tex)) return "texture";
        }
        return null;
    } catch (e) {
        return `check-error:${e}`;
    }
}

/**
 * 캐시한 스킨 에셋의 머티리얼 셰이더를 이번 판 원본 머티리얼에 맞춘다. 바꿨으면 true.
 * 2026-11-20 실측: 원본 머티리얼의 셰이더(Spine/Skeleton Tint)는 배틀 에셋 번들 것이라, 메뉴로 나가면 번들과 함께 내려간다.
 */
export function syncShader(sda: Il2Cpp.Object, originalAsset: Il2Cpp.Object | null): boolean {
    const template = materialOf(originalAsset);
    if (!template) return false;
    const k = classes();
    // @ts-ignore bind
    const shader = (k.matGetShader.bind(template) as Il2Cpp.Method<Il2Cpp.Object>).invoke();
    if (!alive(shader)) return false;
    // @ts-ignore bind
    const atlases = (k.sdaAtlasAssetsField.bind(sda) as Il2Cpp.Field<Il2Cpp.Array<Il2Cpp.Object>>).value;
    if (!atlases || atlases.isNull() || atlases.length === 0) return false;
    let changed = false;
    for (const m of atlasMaterials(atlases.get(0))) {
        if (!alive(m)) continue;
        // @ts-ignore bind
        const cur = (k.matGetShader.bind(m) as Il2Cpp.Method<Il2Cpp.Object>).invoke();
        if (cur && !cur.isNull() && cur.handle.equals(shader.handle)) continue;
        // @ts-ignore bind
        (k.matSetShader.bind(m) as Il2Cpp.Method).invoke(shader);
        // @ts-ignore bind
        const kw = (k.matGetKeywords.bind(template) as Il2Cpp.Method<Il2Cpp.Object>).invoke();
        // @ts-ignore bind
        (k.matSetKeywords.bind(m) as Il2Cpp.Method).invoke(kw);
        // @ts-ignore bind
        const rq = (k.matGetRenderQueue.bind(template) as Il2Cpp.Method<number>).invoke();
        // @ts-ignore bind
        (k.matSetRenderQueue.bind(m) as Il2Cpp.Method).invoke(rq);
        changed = true;
    }
    return changed;
}

/** 원본 스켈레톤의 첫 머티리얼 (atlasAssets[0].materials[0]). 새 아틀라스 머티리얼의 본으로 쓴다. */
export function materialOf(originalAsset: Il2Cpp.Object | null): Il2Cpp.Object | null {
    try {
        if (!originalAsset) return null;
        const k = classes();
        // @ts-ignore bind
        const atlases = (k.sdaAtlasAssetsField.bind(originalAsset) as Il2Cpp.Field<Il2Cpp.Array<Il2Cpp.Object>>).value;
        if (!atlases || atlases.isNull() || atlases.length === 0) return null;
        const mats = atlasMaterials(atlases.get(0));
        if (mats.length === 0) return null;
        const m = mats[0];
        return m && !m.isNull() ? m : null;
    } catch (_) {
        return null;
    }
}

/** 원본 스켈레톤이 쓰는 셰이더 (안드로이드에서 Shader.Find가 null일 때 대신). */
function shaderOf(originalAsset: Il2Cpp.Object | null): Il2Cpp.Object | null {
    try {
        const m = materialOf(originalAsset);
        if (!m) return null;
        // @ts-ignore bind
        const shader = (classes().matGetShader.bind(m) as Il2Cpp.Method<Il2Cpp.Object>).invoke();
        return shader && !shader.isNull() ? shader : null;
    } catch (_) {
        return null;
    }
}

function findShader(originalAsset: Il2Cpp.Object | null): { shader: Il2Cpp.Object | null; source: string } {
    const find = (name: string) => {
        const s = classes().shader.method<Il2Cpp.Object>("Find", 1).invoke(Il2Cpp.string(name));
        return s && !s.isNull() ? s : null;
    };
    const spine = find("Spine/Skeleton");
    if (spine) return { shader: spine, source: "Spine/Skeleton" };
    const original = shaderOf(originalAsset);
    if (original) return { shader: original, source: "original" };
    return { shader: find("Sprites/Default"), source: "Sprites/Default" };
}

/** png·atlas·json 세 파일로 SkeletonDataAsset을 만든다. 실패하면 null(로그 남김). PC CustomSkinInjector.BuildAsset. */
export function buildAsset(label: string, dir: string, base: string, scale: number, originalAsset: Il2Cpp.Object | null): Il2Cpp.Object | null {
    const started = Date.now();
    const k = classes();
    const bag: Il2Cpp.GCHandle[] = [];
    const cleanupBag = () => {
        for (const h of bag) { try { h.free(); } catch (_) { /* 무시 */ } }
    };
    try {
        const atlasText = readTextFile(`${dir}/${base}.atlas`);
        const jsonText = readTextFile(`${dir}/${base}.json`);
        const problem = checkSetFiles(jsonText, atlasText);
        if (problem) {
            log({ t: "skin-bad-files", label, reason: problem });
            return null;
        }

        const array = byteArrayFromFile(`${dir}/${base}.png`);
        const tex = k.texture2D.alloc();
        try {
            tex.method(".ctor").overload("System.Int32", "System.Int32", "UnityEngine.TextureFormat", "System.Boolean").invoke(2, 2, 4 as any, false);
        } catch (_) {
            tex.method(".ctor").overload("System.Int32", "System.Int32").invoke(2, 2);
        }
        const texName = atlasTextureName(atlasText, base);
        tex.method("set_name").invoke(Il2Cpp.string(texName));
        if (!k.loadImage.invoke(tex, array, false)) {
            destroyUnityObject(tex);
            log({ t: "skin-bad-png", label });
            return null;
        }
        keep(tex, bag);

        const textAsset = (text: string) => {
            const ta = k.textAsset.alloc();
            ta.method(".ctor").overload("System.String").invoke(Il2Cpp.string(text));
            return keep(ta, bag);
        };
        const atlasTA = textAsset(atlasText);
        const jsonTA = textAsset(jsonText);
        const textures = Il2Cpp.array(k.texture2D, [tex]);
        const template = materialOf(originalAsset);
        let source: string;
        let atlasObj: Il2Cpp.Object;
        if (template) {
            // @ts-ignore bind
            const tName = (k.getName.bind(template) as Il2Cpp.Method<Il2Cpp.String>).invoke()?.content ?? "?";
            // @ts-ignore bind
            const tShader = (k.matGetShader.bind(template) as Il2Cpp.Method<Il2Cpp.Object>).invoke();
            // @ts-ignore bind
            const sName = tShader && !tShader.isNull() ? ((k.getName.bind(tShader) as Il2Cpp.Method<Il2Cpp.String>).invoke()?.content ?? "?") : "?";
            source = `material:${tName}/${sName}`;
            atlasObj = k.atlasCreateFromMaterial.invoke(atlasTA, textures, template, true) as Il2Cpp.Object;
        } else {
            const found = findShader(originalAsset);
            source = found.source;
            atlasObj = k.atlasCreate.invoke(atlasTA, textures, found.shader!, true) as Il2Cpp.Object;
        }
        if (isNull(atlasObj ? atlasObj.handle : NULL)) { cleanupBag(); log({ t: "skin-atlas-fail", label }); return null; }
        const atlasAsset = keep(atlasObj, bag);
        for (const m of atlasMaterials(atlasAsset)) keep(m, bag);

        const sdaObj = k.sdaCreate.invoke(jsonTA, atlasAsset, true, scale) as Il2Cpp.Object;
        if (!sdaObj || sdaObj.isNull()) { cleanupBag(); log({ t: "skin-data-fail", label }); return null; }
        const sda = keep(sdaObj, bag);
        // @ts-ignore bind
        const data = (k.getSkeletonData.bind(sda) as Il2Cpp.Method<Il2Cpp.Object>).invoke(true);
        if (!data || data.isNull()) { cleanupBag(); log({ t: "skin-data-fail", label, reason: "GetSkeletonData null" }); return null; }
        const realScale = sda.handle.add(k.sdaScaleOffset).readFloat();

        assetHandles.set(sda.handle.toString(), bag);
        log({ t: "skin-built", label, dir, scale, realScale, texture: texName, shader: source, ms: Date.now() - started });
        return sda;
    } catch (e) {
        cleanupBag();
        log({ t: "skin-build-error", label, dir, error: `${e}` });
        return null;
    }
}
