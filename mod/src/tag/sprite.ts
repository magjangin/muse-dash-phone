// 커버 그림 파일 → Sprite (customTag.ts에서 분리, 2026-11-13).
import { byteArrayFromFile, coreClass, destroyUnityObject, keepUnityAsset, makeVector2, unityClass } from "../il2cpp.js";

let S: ReturnType<typeof loadSpriteApi> | null = null;
function loadSpriteApi() {
    const tex2d = coreClass("UnityEngine.Texture2D");
    const ctor4 = tex2d.method(".ctor").overload("System.Int32", "System.Int32", "UnityEngine.TextureFormat", "System.Boolean");
    const ctor2 = tex2d.method(".ctor").overload("System.Int32", "System.Int32");
    const rgba32 = coreClass("UnityEngine.TextureFormat").field<Il2Cpp.ValueType>("RGBA32").value;
    const loadImage = unityClass("UnityEngine.ImageConversionModule", "UnityEngine.ImageConversion").method<boolean>("LoadImage", 3);
    const rectClass = coreClass("UnityEngine.Rect");
    const spriteClass = coreClass("UnityEngine.Sprite");
    const spriteCreate = spriteClass.method<Il2Cpp.Object>("Create")
        .overload("UnityEngine.Texture2D", "UnityEngine.Rect", "UnityEngine.Vector2", "System.Single", "System.UInt32", "UnityEngine.SpriteMeshType");
    const fullRect = coreClass("UnityEngine.SpriteMeshType").field<Il2Cpp.ValueType>("FullRect").value;
    return {
        tex2d, ctor4, ctor2, rgba32, loadImage, rectClass, spriteCreate, fullRect,
        getWidth: tex2d.method<number>("get_width"),
        getHeight: tex2d.method<number>("get_height")
    };
}

/** PNG/JPG 파일 → Sprite (비밉맵·비읽기전용 Texture2D + FullRect Sprite). 실패하면 null. */
export function spriteFromFile(path: string): Il2Cpp.Object | null {
    const k = (S ??= loadSpriteApi());
    const array = byteArrayFromFile(path);
    const tex = k.tex2d.alloc();
    try {
        // @ts-ignore bind
        (k.ctor4.bind(tex) as Il2Cpp.Method).invoke(2, 2, k.rgba32, false);
    } catch (_) {
        // @ts-ignore bind
        (k.ctor2.bind(tex) as Il2Cpp.Method).invoke(2, 2);
    }
    // 커버는 GPU 표시 전용이므로 markNonReadable=true 로 CPU 사본(2배 RAM)을 해제한다.
    if (!k.loadImage.invoke(tex, array, true)) {
        destroyUnityObject(tex);
        return null;
    }
    // @ts-ignore bind
    const w = (k.getWidth.bind(tex) as Il2Cpp.Method<number>).invoke();
    // @ts-ignore bind
    const h = (k.getHeight.bind(tex) as Il2Cpp.Method<number>).invoke();
    const rect = k.rectClass.alloc().unbox();
    rect.field<number>("m_XMin").value = 0;
    rect.field<number>("m_YMin").value = 0;
    rect.field<number>("m_Width").value = w;
    rect.field<number>("m_Height").value = h;
    const pivot = makeVector2(0.5, 0.5);
    const sprite = k.spriteCreate.invoke(tex, rect, pivot, 100, 0, k.fullRect);
    if (!sprite || sprite.isNull()) {
        destroyUnityObject(tex);
        return null;
    }
    tex.ref(true);
    sprite.ref(true);
    keepUnityAsset(sprite);
    keepUnityAsset(tex);
    return sprite;
}
