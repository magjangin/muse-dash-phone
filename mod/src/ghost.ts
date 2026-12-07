// 고스트 노트 보이기 (PC 모드 Patches/Battle/Mechanics/GhostNoteAlphaHold.cs 이식).
// 고스트(uid xx=17, type 4)가 판정선 앞에서 투명해지는 건 Spine 비행 애니메이션(in_nor_44)의 컬러 타임라인 알파 때문이다.
// "in" 재생 직후 그 애니메이션의 ColorTimeline/TwoColorTimeline 알파 키만 1로 덮는다(이동·스케일은 그대로).
import { log } from "./log.js";
import { battleSerial, battleSong } from "./customChart.js";
import { currentConfig } from "./config.js";
import { ARRAY_DATA, gameClass, requireClass } from "./il2cpp.js";
import { onSpinePlayIn } from "./battle/sync.js";

// SpineActionController.m_MusicData(struct) 0xF0 + MusicData.noteData 0x50 → uid +0x10, type +0x38
const MD_NOTE_UID = 0xF0 + 0x50 + 0x10;
const MD_NOTE_TYPE = 0xF0 + 0x50 + 0x38;
const GHOST_TYPE = 4;
const ENTRIES = { ColorTimeline: 5, TwoColorTimeline: 8 } as Record<string, number>;   // time, r, g, b, a(, r2, g2, b2)
const ALPHA_OFFSET = 4;

const originalAlphas = new Map<string, number[]>();   // 스켈레톤|애니메이션 → 덮기 전 알파
const opaqueState = new Map<string, boolean>();
let stateSerial = -1;

// StageBattleComponent.FixedOffset 등 battleSerial 외에 공식 곡(songs.length===0) 전환에서도 리셋되도록 씬 로드 시 초기화
function resetIfNewBattle(): void {
    const s = battleSerial();
    if (s === stateSerial) return;
    stateSerial = s;
    opaqueState.clear();
}

function shouldShowGhosts(): boolean {
    const own = battleSong()?.manifest.showGhostNotes;
    if (own !== null && own !== undefined) return own;
    return currentConfig.showGhostNotes;
}

function isGhost(self: NativePointer): boolean {
    if (self.add(MD_NOTE_TYPE).readU32() === GHOST_TYPE) return true;
    const p = self.add(MD_NOTE_UID).readPointer();
    if (p.isNull()) return false;
    const len = p.add(0x10).readS32();
    if (len < 6) return false;
    const chars = p.add(0x14);
    for (let i = 0; i < 6; i++) {
        const c = chars.add(i * 2).readU16();
        if (c < 48 || c > 57) return false;
        if (i === 2 && c !== 49) return false;   // '1'
        if (i === 3 && c !== 55) return false;   // '7'
    }
    return true;
}

let G: ReturnType<typeof loadGhostMethods> | null = null;
function loadGhostMethods() {
    const Spine = gameClass("SpineActionController");
    const SkelRenderer = requireClass("Spine.Unity.SkeletonRenderer");
    const Skeleton = requireClass("Spine.Skeleton");
    const SkelData = requireClass("Spine.SkeletonData");
    const Anim = requireClass("Spine.Animation");
    const tlList = Anim.field<Il2Cpp.Object>("timelines");
    const tlListCls = tlList.type.class;
    return {
        getSka: Spine.method<Il2Cpp.Object>("get_skeletonAnimation"),
        getSkeleton: SkelRenderer.method<Il2Cpp.Object>("get_Skeleton"),   // 대문자 S 필수
        getData: Skeleton.method<Il2Cpp.Object>("get_Data"),
        getCurrentAnim: Spine.method<Il2Cpp.String>("get_currentAnimationName"),
        findAnim: SkelData.method<Il2Cpp.Object>("FindAnimation", 1),
        timelinesOffset: tlList.offset,
        itemsOffset: tlListCls.field("_items").offset,
        sizeOffset: tlListCls.field("_size").offset
    };
}

function apply(self: NativePointer, opaque: boolean): void {
    const k = (G ??= loadGhostMethods());
    const controller = new Il2Cpp.Object(self);
    // @ts-ignore bind
    const ska = (k.getSka.bind(controller) as Il2Cpp.Method<Il2Cpp.Object>).invoke();
    if (!ska || ska.isNull()) return;
    // @ts-ignore bind
    const skeleton = (k.getSkeleton.bind(ska) as Il2Cpp.Method<Il2Cpp.Object>).invoke();
    if (!skeleton || skeleton.isNull()) return;
    // @ts-ignore bind
    const data = (k.getData.bind(skeleton) as Il2Cpp.Method<Il2Cpp.Object>).invoke();
    if (!data || data.isNull()) return;
    // @ts-ignore bind
    const animName = (k.getCurrentAnim.bind(controller) as Il2Cpp.Method<Il2Cpp.String>).invoke()?.content;
    if (!animName) return;

    const key = `${data.handle}|${animName}`;
    if (opaqueState.get(key) === opaque) return;
    if (!opaque && !originalAlphas.has(key)) { opaqueState.set(key, false); return; }

    // @ts-ignore bind
    const anim = (k.findAnim.bind(data) as Il2Cpp.Method<Il2Cpp.Object>).invoke(Il2Cpp.string(animName));
    if (!anim || anim.isNull()) return;
    const timelinesPtr = anim.handle.add(k.timelinesOffset).readPointer();
    if (timelinesPtr.isNull()) return;
    const items = new Il2Cpp.Array<Il2Cpp.Object>(timelinesPtr.add(k.itemsOffset).readPointer());
    const count = Math.min(timelinesPtr.add(k.sizeOffset).readS32(), items.length);
    const saved = originalAlphas.get(key);
    const capture: number[] = [];
    let cursor = 0, keys = 0;

    for (let i = 0; i < count; i++) {
        const tl = items.get(i);
        if (!tl || tl.isNull()) continue;
        const entries = ENTRIES[tl.class.name];
        if (!entries) continue;
        const frames = tl.field<Il2Cpp.Array<number>>("frames").value;
        const base = frames.handle.add(ARRAY_DATA);
        for (let f = ALPHA_OFFSET; f < frames.length; f += entries) {
            const p = base.add(f * 4);
            if (saved === undefined) capture.push(p.readFloat());
            if (opaque) {
                p.writeFloat(1);
            } else if (saved && cursor < saved.length) {
                p.writeFloat(saved[cursor]);
            }
            cursor++;
            keys++;
        }
    }
    if (saved === undefined) originalAlphas.set(key, capture);
    opaqueState.set(key, opaque);
    log({ t: "ghost-alpha", anim: animName, opaque, keys });
}

export function installGhost(): void {
    const Stage = gameClass("FormulaBase.StageBattleComponent");
    Interceptor.attach(Stage.method("End").virtualAddress, { onEnter() { opaqueState.clear(); } });
    Interceptor.attach(Stage.method("Exit", 3).virtualAddress, { onEnter() { opaqueState.clear(); } });

    onSpinePlayIn((self: NativePointer) => {
        if (!isGhost(self)) return;
        try {
            resetIfNewBattle();
            apply(self, shouldShowGhosts());
        } catch (e) {
            log({ t: "ghost-error", error: `${e}` });
        }
    });
    log({ t: "ghost-ready" });
}
