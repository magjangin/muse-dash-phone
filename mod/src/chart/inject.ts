// DBStageInfo.SetRuntimeMusicData(List<MusicData>) 직후, 숙주 곡 노트 목록을 BMS 노트로 갈아 끼운다.
// PC 모드 DBStageInfoPatch.cs + DBStageInfoExperimentChart.cs / .Sorting.cs 이식본. 원본 [0](앵커)은 유지하고 [1]을 템플릿으로 복제한다.
// 이 빌드의 MusicData는 0x160바이트 struct라 List<MusicData>._items(MusicData[])에 값으로 들어 있다 → 새 배열을 만들어 _items/_size를 바꾼다.
import { log } from "../log.js";
import { pinnedString, readDecimal, readIl2CppString, writeDecimal } from "../native.js";
import { battleDifficulty } from "../hwa/difficulty.js";
import { chartForDifficulty } from "../hwa/library.js";
import type { HwaSong } from "../hwa/library.js";
import { NoteTypes, UidCode, buildSpecsFromBms, effectiveDt, resolvePrefabName, roundChart, roundTiming } from "./spec.js";
import type { NoteSpec } from "./spec.js";
import { ARRAY_DATA, gameClass } from "../il2cpp.js";

// ---- MusicData 오프셋 (dump.cs, struct 값 기준) ----
const MD = {
    objId: 0x0, tick: 0x4,
    cfg: 0x18,
    note: 0x50,
    isLongPressing: 0x110, doubleIdx: 0x114, isDouble: 0x120, isLongPressEnd: 0x121,
    longPressPTick: 0x124, endIndex: 0x134, dt: 0x138, longPressNum: 0x148, showTick: 0x14C
};
const NC = {
    id: 0x0, ibms_id: 0x8, uid: 0x10, mirror_uid: 0x18, scene: 0x20, prefab_name: 0x30, type: 0x38,
    effect: 0x40, key_audio: 0x48, boss_action: 0x50, sceneChangeNames: 0x58,
    pathway: 0xA4, speed: 0xA8, isShowPlayEffect: 0xB7, noteUid: 0xBC
};
const NOTE_CONFIG_SIZE = 0xC0;
const CFG = { id: 0x0, time: 0x4, note_uid: 0x18, length: 0x20, pathway: 0x34 };
const LIST_ITEMS = 0x10, LIST_SIZE = 0x18, LIST_VERSION = 0x1C;
const LONG_MIDDLE_STEP = 0.1;
const SHORT_MAX = 32767;
const DIGITS_RE = /^\d+$/;

interface NoteRec {
    official: NativePointer | null;
    objId: number;
    tick: number; dt: number; showTick: number;
    cfgTime: number; cfgLength: number;
    uid: string; type: number; pathway: number;
    prefab: string | null; keyAudio: string | null; bossAction: string | null; scene: string | null; ibmsId: string | null;
    speed: number | null; isShowPlayEffect: boolean | null; effect: string | null; noteUid: number | null;
    isLongPressing: boolean; isLongPressEnd: boolean; longPressPTick: number; endIndex: number; longPressNum: number;
    isDouble: boolean; doubleIdx: number;
}

interface Template { bytes: NativePointer; type: number; pathway: number; effect: string | null; }

const officialRowCache = new Map<string, NativePointer | null>();
let activeArrayHandle: Il2Cpp.GCHandle | null = null;

function officialRow(uid: string): NativePointer | null {
    if (officialRowCache.has(uid)) return officialRowCache.get(uid)!;
    let row: NativePointer | null = null;
    try {
        const mgr = gameClass("Assets.Scripts.GameCore.Managers.NoteDataMananger");
        const instance = mgr.method<Il2Cpp.Object>("get_instance").invoke();
        const value = instance.method<Il2Cpp.ValueType>("GetNoteByUid").invoke(Il2Cpp.string(uid));
        if (readIl2CppString(value.handle.add(NC.uid).readPointer()) === uid) {
            row = Memory.alloc(NOTE_CONFIG_SIZE);
            Memory.copy(row, value.handle, NOTE_CONFIG_SIZE);
        }
        officialRowCache.set(uid, row);
    } catch (e) {
        log({ t: "chart-official-row-error", uid, error: `${e}` });
    }
    return row;
}

function isSceneToggle(r: NoteRec): boolean {
    return r.type === NoteTypes.SceneToggle || r.uid.startsWith("0004");
}

interface BaseNoteFields {
    official: NativePointer | null;
    noteType: number; pathway: number; isBossEvent: boolean; dt: number;
    uid: string; prefab: string | null; keyAudio: string | null; bossAction: string | null;
    scene: string | null; ibmsId: string | null; speed: number | null;
    isShowPlayEffect: boolean | null; effect: string | null; noteUid: number | null;
    baseDoubleIdx: number;
}

function resolveBaseNote(tpl: Template, spec: NoteSpec): BaseNoteFields {
    let noteType = spec.noteType >= 0 ? spec.noteType : tpl.type;
    const uid = spec.uid;
    const official = (noteType === NoteTypes.Blue || noteType === NoteTypes.Heart) && uid ? officialRow(uid) : null;
    const basePathway = official ? official.add(NC.pathway).readS32() : tpl.pathway;
    const pathway = spec.pathway >= 0 ? spec.pathway : basePathway;
    if (spec.isLong) noteType = NoteTypes.Long;
    if (spec.isMul) noteType = NoteTypes.Sandbag;

    const isBossEvent = spec.noteType === NoteTypes.Boss && !!spec.bossAction;
    const dt = roundTiming(effectiveDt(spec));

    let scene: string | null = null;
    if (spec.bossAction && uid.length >= 2) scene = `scene_${UidCode.scene(uid)}`;
    if (spec.scene) scene = spec.scene;

    let speed: number | null = null;
    if (spec.speed >= 0) speed = Math.round(spec.speed);
    else {
        const uidSpeed = UidCode.speed(uid);
        if (uidSpeed >= 2) speed = uidSpeed;
    }

    const isToggle = noteType === NoteTypes.SceneToggle || uid.startsWith("0004");
    const baseDoubleIdx = (isToggle || (noteType === NoteTypes.Boss && spec.bossAction)) ? -1 : 0;

    return {
        official, noteType, pathway, isBossEvent, dt, uid,
        prefab: resolvePrefabName(spec, noteType, uid, pathway),
        keyAudio: spec.keyAudio || null,
        bossAction: spec.bossAction || null,
        scene,
        ibmsId: spec.ibmsId || null,
        speed,
        isShowPlayEffect: official ? null : noteType !== NoteTypes.Long,
        effect: official ? null : (!tpl.effect || tpl.effect === "0" ? "1" : null),
        noteUid: DIGITS_RE.test(uid) ? parseInt(uid, 10) : null,
        baseDoubleIdx
    };
}

function makeNoteFromBase(base: BaseNoteFields, objId: number, tick: number, length: number): NoteRec {
    const tickN = roundTiming(tick);
    return {
        official: base.official, objId,
        tick: tickN, dt: base.dt, showTick: roundChart(tickN - base.dt),
        cfgTime: base.isBossEvent ? tick : tickN, cfgLength: roundChart(length),
        uid: base.uid, type: base.noteType, pathway: base.pathway,
        prefab: base.prefab, keyAudio: base.keyAudio, bossAction: base.bossAction,
        scene: base.scene, ibmsId: base.ibmsId, speed: base.speed,
        isShowPlayEffect: base.isShowPlayEffect, effect: base.effect, noteUid: base.noteUid,
        isLongPressing: false, isLongPressEnd: false, longPressPTick: 0, endIndex: 0, longPressNum: 0,
        isDouble: false, doubleIdx: base.baseDoubleIdx
    };
}

function addSpec(out: NoteRec[], tpl: Template, spec: NoteSpec): void {
    const base = resolveBaseNote(tpl, spec);
    if (!spec.isLong) {
        const length = spec.isMul ? (spec.length > 0 ? spec.length : 1) : 0;
        out.push(makeNoteFromBase(base, out.length, spec.startTick, length));
        return;
    }
    const length = spec.length > 0 ? spec.length : 1;
    const startIndex = out.length;
    const count = Math.ceil(length / LONG_MIDDLE_STEP);
    const middles = Math.max(0, count - 1);
    const endIndex = startIndex + middles + 1;
    const chain = (r: NoteRec) => { r.longPressPTick = spec.startTick; r.endIndex = endIndex; r.longPressNum = count; return r; };

    out.push(chain(makeNoteFromBase(base, startIndex, spec.startTick, length)));
    for (let i = 1; i <= middles; i++) {
        const m = chain(makeNoteFromBase(base, out.length, spec.startTick + LONG_MIDDLE_STEP * i, 0));
        m.isLongPressing = true;
        out.push(m);
    }
    const end = chain(makeNoteFromBase(base, out.length, spec.startTick + length, 0));
    end.isLongPressEnd = true;
    out.push(end);
}

// ---- PC ApplyBmsDoubleState: 같은 tick의 지상·공중 일반 노트를 동시치기 짝으로 ----
function applyDoubleState(notes: NoteRec[]): number {
    const groups = new Map<number, number[]>();
    for (let i = 1; i < notes.length; i++) {
        const key = Math.round(notes[i].tick * 1000);
        let list = groups.get(key);
        if (!list) { list = []; groups.set(key, list); }
        list.push(i);
    }
    let pairs = 0;
    for (const group of groups.values()) {
        if (group.length < 2) continue;
        const road: number[] = [], air: number[] = [];
        for (const i of group) {
            const n = notes[i];
            if (n.type !== NoteTypes.Normal || n.isLongPressing || n.isLongPressEnd) continue;
            (n.pathway === 1 ? air : road).push(i);
        }
        const pairCount = Math.min(road.length, air.length);
        for (let k = 0; k < pairCount; k++) {
            const a = notes[road[k]], b = notes[air[k]];
            a.isDouble = true; a.doubleIdx = b.objId;
            b.isDouble = true; b.doubleIdx = a.objId;
            pairs++;
        }
    }
    return pairs;
}

// ---- PC SortBmsNotesByShowTick: showTick → tick → objId 정렬 후 endIndex/doubleIdx 재연결 ----
function sortByShowTick(notes: NoteRec[]): NoteRec[] {
    const head = notes[0];
    const body = notes.slice(1).sort((l, r) => l.showTick - r.showTick || l.tick - r.tick || l.objId - r.objId);
    const newIndex = new Int32Array(notes.length);
    for (let i = 0; i < body.length; i++) newIndex[body[i].objId] = i + 1;
    for (const n of body) {
        const oldDouble = n.doubleIdx;
        const oldEnd = n.endIndex;
        n.doubleIdx = n.type === NoteTypes.Boss ? -1 : 0;
        if (n.isDouble && oldDouble > 0 && oldDouble < newIndex.length) n.doubleIdx = newIndex[oldDouble];
        if (isSceneToggle(n)) n.doubleIdx = -1;
        if (oldEnd > 0 && oldEnd < newIndex.length) n.endIndex = newIndex[oldEnd];
        n.objId = newIndex[n.objId];
    }
    const sorted = new Array<NoteRec>(body.length + 1);
    sorted[0] = head;
    for (let i = 0; i < body.length; i++) sorted[i + 1] = body[i];
    return sorted;
}

function writeStr(p: NativePointer, text: string | null): void {
    p.writePointer(text === null ? NULL : pinnedString(text));
}

function serialize(dst: NativePointer, r: NoteRec): void {
    if (r.official) Memory.copy(dst.add(MD.note), r.official, NOTE_CONFIG_SIZE);
    const note = dst.add(MD.note);
    const cfg = dst.add(MD.cfg);
    dst.add(MD.objId).writeS16(r.objId);
    writeDecimal(dst.add(MD.tick), r.tick);
    writeDecimal(dst.add(MD.dt), r.dt);
    writeDecimal(dst.add(MD.showTick), r.showTick);
    if (r.isLongPressing) dst.add(MD.isLongPressing).writeU8(1);
    if (r.isLongPressEnd) dst.add(MD.isLongPressEnd).writeU8(1);
    if (r.longPressPTick !== 0) writeDecimal(dst.add(MD.longPressPTick), r.longPressPTick);
    if (r.endIndex !== 0) dst.add(MD.endIndex).writeS32(r.endIndex);
    if (r.longPressNum !== 0) dst.add(MD.longPressNum).writeS32(r.longPressNum);
    if (r.isDouble) dst.add(MD.isDouble).writeU8(1);
    if (r.doubleIdx !== 0) dst.add(MD.doubleIdx).writeS32(r.doubleIdx);

    writeStr(note.add(NC.id), String(r.objId));
    const uidPtr = pinnedString(r.uid);
    note.add(NC.uid).writePointer(uidPtr);
    note.add(NC.mirror_uid).writePointer(uidPtr);
    if (r.ibmsId) writeStr(note.add(NC.ibms_id), r.ibmsId);
    note.add(NC.type).writeU32(r.type);
    note.add(NC.pathway).writeS32(r.pathway);
    if (r.isShowPlayEffect !== null) note.add(NC.isShowPlayEffect).writeU8(r.isShowPlayEffect ? 1 : 0);
    if (r.effect !== null) writeStr(note.add(NC.effect), r.effect);
    if (r.noteUid !== null) note.add(NC.noteUid).writeS32(r.noteUid);
    if (r.scene) writeStr(note.add(NC.scene), r.scene);
    note.add(NC.sceneChangeNames).writePointer(NULL);
    if (r.prefab !== null) writeStr(note.add(NC.prefab_name), r.prefab);
    if (r.keyAudio !== null) writeStr(note.add(NC.key_audio), r.keyAudio);
    if (r.bossAction) writeStr(note.add(NC.boss_action), r.bossAction);
    if (r.speed !== null) note.add(NC.speed).writeS32(r.speed);

    cfg.add(CFG.id).writeS32(r.objId);
    if (r.cfgTime !== 0) writeDecimal(cfg.add(CFG.time), r.cfgTime);
    if (r.cfgLength !== 0) writeDecimal(cfg.add(CFG.length), r.cfgLength);
    if (r.uid) {
        cfg.add(CFG.note_uid).writePointer(uidPtr);
        cfg.add(CFG.pathway).writeS32(r.pathway);
    }
}

interface NoteCounts { standard: number; gears: number; hearts: number; blue: number; }
export let lastCounts: NoteCounts = { standard: 0, gears: 0, hearts: 0, blue: 0 };

/** 노트 목록을 BMS 차트로 바꾼다. 실패하면 원본을 그대로 둔다. 마지막 노트 끝 시각(초)을 돌려준다(실패 0). */
export function injectChart(list: NativePointer, song: HwaSong, musicDataClass: Il2Cpp.Class): number {
    const elemSize = musicDataClass.valueTypeSize;
    const items = list.add(LIST_ITEMS).readPointer();
    const size = list.add(LIST_SIZE).readS32();
    if (items.isNull() || size < 2) {
        log({ t: "chart-skip", reason: "원본 노트 부족", size });
        return 0;
    }
    const src = items.add(ARRAY_DATA);
    const anchor = Memory.alloc(elemSize);
    Memory.copy(anchor, src, elemSize);
    const tplBytes = Memory.alloc(elemSize);
    Memory.copy(tplBytes, src.add(elemSize), elemSize);
    // 런타임 플래그·Decimal 칸을 미리 0으로 비워 serialize에서 0 값 쓰기를 건너뛴다.
    tplBytes.add(MD.isLongPressing).writeU8(0);
    tplBytes.add(MD.isLongPressEnd).writeU8(0);
    tplBytes.add(MD.longPressPTick).writeByteArray(new Array(16).fill(0));
    tplBytes.add(MD.endIndex).writeS32(0);
    tplBytes.add(MD.longPressNum).writeS32(0);
    tplBytes.add(MD.isDouble).writeU8(0);
    tplBytes.add(MD.doubleIdx).writeS32(0);
    tplBytes.add(MD.cfg + CFG.time).writeByteArray(new Array(16).fill(0));
    tplBytes.add(MD.cfg + CFG.length).writeByteArray(new Array(16).fill(0));

    const tpl: Template = {
        bytes: tplBytes,
        type: tplBytes.add(MD.note + NC.type).readU32(),
        pathway: tplBytes.add(MD.note + NC.pathway).readS32(),
        effect: readIl2CppString(tplBytes.add(MD.note + NC.effect).readPointer())
    };

    const difficulty = battleDifficulty();
    const chart = chartForDifficulty(song, difficulty);
    const build = buildSpecsFromBms(chart, song.manifest.scene, song.manifest.fixDtToRecommended === true);
    if (build.specs.length === 0) {
        log({ t: "chart-skip", reason: "변환된 노트 없음", song: song.name });
        return 0;
    }

    const anchorRec = { official: null, objId: 0 } as unknown as NoteRec;
    let notes: NoteRec[] = [anchorRec];
    for (const spec of build.specs) addSpec(notes, tpl, spec);
    if (notes.length > SHORT_MAX) {
        log({ t: "chart-skip", reason: `노트 ${notes.length}개가 objId(short) 상한 초과`, song: song.name });
        return 0;
    }
    const pairs = applyDoubleState(notes);
    notes = sortByShowTick(notes);

    const array = Il2Cpp.array(musicDataClass, notes.length);
    const nextHandle = array.object.ref(true);
    const data = array.handle.add(ARRAY_DATA);
    Memory.copy(data, anchor, elemSize);
    for (let i = 1; i < notes.length; i++) {
        const dst = data.add(i * elemSize);
        Memory.copy(dst, tplBytes, elemSize);
        serialize(dst, notes[i]);
    }
    list.add(LIST_ITEMS).writePointer(array.handle);
    list.add(LIST_SIZE).writeS32(notes.length);
    list.add(LIST_VERSION).writeS32(list.add(LIST_VERSION).readS32() + 1);
    if (activeArrayHandle) {
        try { activeArrayHandle.free(); } catch (_) { /* 무시 */ }
    }
    activeArrayHandle = nextHandle;

    const acc: NoteCounts = { standard: 0, gears: 0, hearts: 0, blue: 0 };
    const counts: Record<number, number> = {};
    let end = 0;
    for (let i = 1; i < notes.length; i++) {
        const n = notes[i];
        counts[n.type] = (counts[n.type] ?? 0) + 1;
        end = Math.max(end, n.tick + Math.max(0, n.cfgLength));
        if (n.type === NoteTypes.Boss || isSceneToggle(n)) continue;
        if (n.type === NoteTypes.Gear) acc.gears++;
        else if (n.type === NoteTypes.Heart || n.uid.startsWith("0002")) acc.hearts++;
        else if (n.type === NoteTypes.Blue || n.uid.startsWith("0003")) acc.blue++;
        else if (n.type === NoteTypes.Long) { if (!n.isLongPressing) acc.standard++; }
        else acc.standard++;
    }
    lastCounts = acc;

    const first = [];
    for (let i = 1; i < Math.min(4, notes.length); i++) {
        const n = notes[i];
        first.push({ uid: n.uid, type: n.type, tick: n.tick, dt: n.dt, showTick: n.showTick, prefab: n.prefab });
    }
    log({
        t: "chart-injected", song: song.name, difficulty, bms: chart.sourcePath, original: size, notes: notes.length, specs: build.specs.length,
        holdSandbagPairs: build.pairs, doublePairs: pairs, accuracyCounts: lastCounts, dtChanged: build.dtChanged, byType: counts,
        warnings: build.warnings.slice(0, 10), elemSize, first
    });
    return end;
}

export function readListSample(list: NativePointer, count: number, elemSize: number): object[] {
    const rawItems = list.add(LIST_ITEMS).readPointer();
    if (rawItems.isNull()) return [];
    const size = list.add(LIST_SIZE).readS32();
    const n = Math.min(count, Math.max(0, size));
    const items = rawItems.add(ARRAY_DATA);
    const out: object[] = [];
    for (let i = 0; i < n; i++) {
        const p = items.add(i * elemSize);
        out.push({
            objId: p.add(MD.objId).readS16(), tick: readDecimal(p.add(MD.tick)), dt: readDecimal(p.add(MD.dt)),
            showTick: readDecimal(p.add(MD.showTick)), uid: readIl2CppString(p.add(MD.note + NC.uid).readPointer()),
            type: p.add(MD.note + NC.type).readU32(), prefab: readIl2CppString(p.add(MD.note + NC.prefab_name).readPointer())
        });
    }
    return out;
}

export const DB_STAGE_INFO_MUSIC_LIST = 0x40;
