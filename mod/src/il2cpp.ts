// IL2CPP 공용 헬퍼. 모듈마다 복사돼 있던 클래스 찾기·배열·Unity Object 관리를 한곳에 모았다.
// 모두 호출될 때만 IL2CPP를 건드린다(모듈 로드 때는 아무것도 하지 않음) → Il2Cpp.perform 전에 import해도 안전하다.

/** Il2Cpp 배열 머리: 길이(u32) @0x18, 첫 원소 @0x20 (arm64). */
export const ARRAY_LENGTH = 0x18;
export const ARRAY_DATA = 0x20;

const imageCache = new Map<string, Il2Cpp.Image>();
const classCache = new Map<string, Il2Cpp.Class>();
const foundClassCache = new Map<string, Il2Cpp.Class | null>();

function getAssemblyImage(assembly: string): Il2Cpp.Image {
    let img = imageCache.get(assembly);
    if (!img) {
        img = Il2Cpp.domain.assembly(assembly).image;
        imageCache.set(assembly, img);
    }
    return img;
}

/** 게임 코드 어셈블리(Assembly-CSharp) 이미지. */
export function gameImage(): Il2Cpp.Image {
    return getAssemblyImage("Assembly-CSharp");
}

/** Assembly-CSharp의 클래스. 없으면 예외. */
export function gameClass(name: string): Il2Cpp.Class {
    return unityClass("Assembly-CSharp", name);
}

/** 지정한 어셈블리(UnityEngine.CoreModule 등)의 클래스. 없으면 예외. */
export function unityClass(assembly: string, name: string): Il2Cpp.Class {
    const key = `${assembly}\0${name}`;
    let cls = classCache.get(key);
    if (!cls) {
        cls = getAssemblyImage(assembly).class(name);
        classCache.set(key, cls);
    }
    return cls;
}

/** UnityEngine.CoreModule의 클래스. */
export function coreClass(name: string): Il2Cpp.Class {
    return unityClass("UnityEngine.CoreModule", name);
}

/** 모든 어셈블리에서 이름으로 찾는다(네임스페이스 포함 전체 이름). 없으면 null. */
export function findClass(name: string): Il2Cpp.Class | null {
    if (foundClassCache.has(name)) return foundClassCache.get(name)!;
    for (const a of Il2Cpp.domain.assemblies) {
        const k = a.image.tryClass(name);
        if (k) {
            foundClassCache.set(name, k);
            return k;
        }
    }
    foundClassCache.set(name, null);
    return null;
}

/** findClass와 같되 없으면 예외. */
export function requireClass(name: string): Il2Cpp.Class {
    const k = findClass(name);
    if (!k) throw new Error(`클래스 없음: ${name}`);
    return k;
}

let colorClass: Il2Cpp.Class | null = null;
let vec2Class: Il2Cpp.Class | null = null;
let vec3Class: Il2Cpp.Class | null = null;

/** UnityEngine.Color 값. ValueType은 `.new()`가 아니라 `alloc().unbox()`로 만든다(인자 없는 new는 필드 수 오류). */
export function makeColor(r: number, g: number, b: number, a: number): Il2Cpp.ValueType {
    colorClass ??= coreClass("UnityEngine.Color");
    const color = colorClass.alloc().unbox();
    color.field<number>("r").value = r;
    color.field<number>("g").value = g;
    color.field<number>("b").value = b;
    color.field<number>("a").value = a;
    return color;
}

/** UnityEngine.Vector2 값. */
export function makeVector2(x: number, y: number): Il2Cpp.ValueType {
    vec2Class ??= coreClass("UnityEngine.Vector2");
    const v = vec2Class.alloc().unbox();
    v.field<number>("x").value = x;
    v.field<number>("y").value = y;
    return v;
}

/** UnityEngine.Vector3 값. */
export function makeVector3(x: number, y: number, z: number): Il2Cpp.ValueType {
    vec3Class ??= coreClass("UnityEngine.Vector3");
    const v = vec3Class.alloc().unbox();
    v.field<number>("x").value = x;
    v.field<number>("y").value = y;
    v.field<number>("z").value = z;
    return v;
}

/** enum ValueType 생성. */
export function makeEnum(cls: Il2Cpp.Class, value: number): Il2Cpp.ValueType {
    const v = cls.alloc().unbox();
    v.field("value__").value = value;
    return v;
}

/** 인스턴스 메서드를 오버로드로 골라 그 객체에 묶는다(브리지 문서의 수동 바인딩). */
export function boundMethod<T extends Il2Cpp.Method.ReturnType>(cls: Il2Cpp.Class, name: string, types: string[], obj: Il2Cpp.Object): Il2Cpp.Method<T> {
    const m = cls.method<T>(name).overload(...types);
    // @ts-ignore bind는 타입 정의에 숨어 있다
    return m.bind(obj) as Il2Cpp.Method<T>;
}

/** GameObject 생성(.new() 금지 — alloc 후 .ctor(string) 호출). */
export function newGameObject(name: string): Il2Cpp.Object {
    const GameObject = coreClass("UnityEngine.GameObject");
    const go = GameObject.alloc();
    go.method(".ctor", 1).invoke(Il2Cpp.string(name));
    return go;
}

let opImplicitMethod: Il2Cpp.Method<boolean> | null = null;
let destroyMethod: Il2Cpp.Method | null = null;
let setHideFlagsMethod: Il2Cpp.Method | null = null;
let dontUnloadFlag: Il2Cpp.ValueType | null = null;

/** UnityEngine.Object가 살아 있는지(네이티브 쪽이 지워지면 C# 래퍼만 남아 op_Implicit가 false). */
export function isUnityAlive(o: Il2Cpp.Object | null | undefined): o is Il2Cpp.Object {
    if (!o || o.isNull()) return false;
    opImplicitMethod ??= coreClass("UnityEngine.Object").method<boolean>("op_Implicit", 1);
    return opImplicitMethod.invoke(o);
}

/** HideFlags.DontUnloadUnusedAsset: 씬 전환의 Resources.UnloadUnusedAssets에 안 지워지게 한다. */
export function keepUnityAsset(o: Il2Cpp.Object | null | undefined): void {
    if (!o || o.isNull()) return;
    dontUnloadFlag ??= coreClass("UnityEngine.HideFlags").field<Il2Cpp.ValueType>("DontUnloadUnusedAsset").value;
    setHideFlagsMethod ??= coreClass("UnityEngine.Object").method("set_hideFlags", 1);
    // @ts-ignore bind는 타입 정의에 숨어 있다
    (setHideFlagsMethod.bind(o) as Il2Cpp.Method).invoke(dontUnloadFlag);
}

/** UnityEngine.Object.Destroy 안전 호출. */
export function destroyUnityObject(o: Il2Cpp.Object | null | undefined): void {
    if (!o || o.isNull()) return;
    destroyMethod ??= coreClass("UnityEngine.Object").method("Destroy", 1);
    destroyMethod.invoke(o);
}

let stageField: Il2Cpp.Field<Il2Cpp.Object> | null = null;
let tagField: Il2Cpp.Field<Il2Cpp.Object> | null = null;

export function dbBattleStage(): Il2Cpp.Object | null {
    stageField ??= gameClass("Assets.Scripts.Database.GlobalDataBase").field<Il2Cpp.Object>("s_DbBattleStage");
    const v = stageField.value;
    return !v || v.isNull() ? null : v;
}

export function dbMusicTag(): Il2Cpp.Object | null {
    tagField ??= gameClass("Assets.Scripts.Database.GlobalDataBase").field<Il2Cpp.Object>("s_DbMusicTag");
    const v = tagField.value;
    return !v || v.isNull() ? null : v;
}

export const isNull = (p: NativePointer | null | undefined): boolean => !p || p.isNull();

/** 파일 바이트 → System.Byte[] (ImageConversion.LoadImage 인자용). */
export function byteArrayFromFile(path: string): Il2Cpp.Array<number> {
    const bytes = new Uint8Array(File.readAllBytes(path));
    const array = Il2Cpp.array<number>(Il2Cpp.corlib.class("System.Byte"), bytes.length);
    array.handle.add(ARRAY_DATA).writeByteArray(bytes.buffer as ArrayBuffer);
    return array;
}
