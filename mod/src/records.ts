// 커스텀 곡(1999-N) 최고 기록. 게임 세이브엔 가상 곡 기록이 남지 않으므로(safety.ts가 저장 직전에 지운다)
// files/record/<곡 폴더>_<난이도>.json 에 따로 둔다. PC 모드 CustomRecordStore + PlayRecordMerge +
// CustomRecordUiPatchHelper(PnlRecord) + RecordArchive 이식.
// 채보를 바꾸면 옛 채보의 기록은 record/archive/<슬롯>.<지문>.json 으로 옮겨 두고, 되돌리면 그 기록을 다시 쓴다(recordArchive.ts).
import { MOD_DIR, guard, log } from "./log.js";
import { fileExists, makeDir, readIl2CppString, readText, renameFile, safeFileName } from "./native.js";
import { ARCHIVE_FOLDER, archivePathFor, shouldArchive } from "./recordArchive.js";
import { battleSerial, battleSong } from "./customChart.js";
import { lastCounts } from "./chart/inject.js";
import { battleDifficulty, selectedDifficulty } from "./hwa/difficulty.js";
import { chartForDifficulty, songForUid } from "./hwa/library.js";
import type { HwaSong } from "./hwa/library.js";
import type { BmsChart } from "./bms/parser.js";
import { shouldAutoPlay } from "./autoplay.js";
import { TASK_STAGE_TARGET, customAccuracy } from "./battle/accuracy.js";
import { isAllPerfectResult } from "./battle/apRule.js";
import { dbBattleStage, gameClass } from "./il2cpp.js";

const RVA = {
    OnShowVictory: 0x1C808E0,   // PnlVictory2dManager.OnShowVictory
    SetScore: 0x1C69F5C,        // PnlVictory.SetScore() — 승리 화면 점수·최고 점수
    RefreshRecord: 0x1C5E3D4    // PnlRecord.RefreshRecord() — 준비 화면 '최고 기록' 칸
};
const PR = { txtScore: 0x18, txtGrade: 0x20, txtCombo: 0x28, txtAccuracy: 0x30, txtClear: 0x38, imgIconFc: 0x58 };
const PV = { curControls: 0x50, highScoreTxt: 0x48, newBest: 0x70 };
const RECORD_DIR = `${MOD_DIR}/record`;

interface PlayRecord {
    uid: string;
    noteCount: number;
    standard: number;
    gears: number;
    hearts: number;
    blueNotes: number;
    perfect: number;
    great: number;
    miss: number;
    score: number;
    maxCombo: number;
    accuracy: number;
    isFullCombo: boolean;
    isAllPerfect: boolean;
    playCount: number;
    savedAtUtc: string;
    chartFingerprint: string;
    songFolder: string;
}

/** 파일 경로 → 읽은 기록(없거나 깨졌으면 null). 본 파일과 보관본을 같은 캐시에 둔다. */
const recordCache = new Map<string, PlayRecord | null>();
let musicUidOffset = -1;

/** 준비 화면에서 고른 곡 uid. DataHelper.selectedMusicUid → 없으면 s_DbBattleStage.m_MusicUid. */
function selectedUid(): string | null {
    const fromHelper = gameClass("Assets.Scripts.Database.DataHelper").method<Il2Cpp.String>("get_selectedMusicUid").invoke();
    if (fromHelper && !fromHelper.isNull() && fromHelper.content) return fromHelper.content;
    const stage = dbBattleStage();
    if (!stage) return null;
    if (musicUidOffset < 0) musicUidOffset = stage.class.field("m_MusicUid").offset;
    return readIl2CppString(stage.handle.add(musicUidOffset).readPointer());
}

const fingerprints = new Map<BmsChart, string>();
function fingerprint(chart: BmsChart): string {
    let fp = fingerprints.get(chart);
    if (fp === undefined) {
        let h = 0x811c9dc5;
        for (const n of chart.notes) {
            const s = `${n.tick}:${n.channel}:${n.rawValue};`;
            for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
        }
        fp = `android-${chart.notes.length}-${h.toString(16).padStart(8, "0")}`;
        fingerprints.set(chart, fp);
    }
    return fp;
}

function recordKey(song: HwaSong, difficulty: number): string {
    return `${safeFileName(song.name)}_${difficulty}`;
}

function recordPath(key: string): string {
    return `${RECORD_DIR}/${key}.json`;
}

/** 기록 파일 하나를 읽는다(캐시). 지문은 보지 않는다. */
function readRecordFile(path: string): PlayRecord | null {
    let record: PlayRecord | null | undefined = recordCache.get(path);
    if (record !== undefined) return record;
    record = null;
    if (fileExists(path)) {
        try {
            const parsed = JSON.parse(readText(path)) as PlayRecord;
            if (parsed && typeof parsed.score === "number") {
                if (!(parsed.playCount > 0)) parsed.playCount = 1;
                record = parsed;
            }
        } catch (e) {
            log({ t: "record-parse-error", path, error: `${e}` });
        }
    }
    recordCache.set(path, record);
    return record;
}

/**
 * 지금 채보의 기록. 본 파일이 다른 채보의 것이면 지금 지문의 보관본(채보를 갈아끼웠다가 되돌린 경우)을 찾는다.
 * 둘 다 없으면 null.
 */
function loadRecord(song: HwaSong, difficulty: number): PlayRecord | null {
    const key = recordKey(song, difficulty);
    const current = fingerprint(chartForDifficulty(song, difficulty));
    const record = readRecordFile(recordPath(key));
    if (record && record.chartFingerprint === current) return record;
    const archivePath = archivePathFor(RECORD_DIR, key, current);
    if (!archivePath) return null;
    const archived = readRecordFile(archivePath);
    return archived && archived.chartFingerprint === current ? archived : null;
}

/** 쓰기 → rename으로 교체해 쓰다가 죽어도 옛 파일이 잘리지 않게 한다. */
function writeAtomic(path: string, content: string | ArrayBuffer): void {
    const tmp = `${path}.tmp`;
    if (typeof content === "string") File.writeAllText(tmp, content);
    else File.writeAllBytes(tmp, content);
    const rc = renameFile(tmp, path);
    if (rc !== 0) throw new Error(`rename ${tmp} → ${path} rc=${rc}`);
    recordCache.delete(path);
}

/**
 * 덮을 본 파일이 다른 채보의 기록이면 record/archive/ 에 그 지문으로 복사해 둔다.
 * 보관에 실패해도 저장은 막지 않는다(.bak이 처음 원본은 갖고 있다).
 */
function archiveIfDifferentChart(key: string, path: string, newFingerprint: string): void {
    const existing = readRecordFile(path);
    if (!existing || !shouldArchive(existing.chartFingerprint, newFingerprint)) return;
    const target = archivePathFor(RECORD_DIR, key, existing.chartFingerprint);
    if (!target) return;
    try {
        makeDir(`${RECORD_DIR}/${ARCHIVE_FOLDER}`);
        writeAtomic(target, File.readAllBytes(path));
        log({ t: "record-archived", key, archived: existing.chartFingerprint, next: newFingerprint, score: existing.score, playCount: existing.playCount });
    } catch (e) {
        log({ t: "record-archive-error", key, error: `${e}` });
    }
}

function merge(existing: PlayRecord | null, next: PlayRecord): PlayRecord {
    if (existing === null) return next;
    const isNewHigh = next.score > existing.score || (next.score === existing.score && next.accuracy > existing.accuracy);
    const best = isNewHigh ? next : existing;
    return {
        ...best,
        maxCombo: Math.max(existing.maxCombo, next.maxCombo),
        isFullCombo: existing.isFullCombo || next.isFullCombo,
        isAllPerfect: existing.isAllPerfect || next.isAllPerfect,
        playCount: existing.playCount + 1
    };
}

function saveRecord(song: HwaSong, difficulty: number, existing: PlayRecord | null, next: PlayRecord): PlayRecord {
    makeDir(RECORD_DIR);
    const key = recordKey(song, difficulty);
    const path = recordPath(key);
    const merged = merge(existing, next);
    archiveIfDifferentChart(key, path, next.chartFingerprint);
    if (fileExists(path) && !fileExists(`${path}.bak`)) File.writeAllBytes(`${path}.bak`, File.readAllBytes(path));
    try {
        writeAtomic(path, `${JSON.stringify(merged, null, 2)}\n`);
        recordCache.set(path, merged);
    } catch (e) {
        log({ t: "record-rename-error", path, error: `${e}` });
    }
    return merged;
}

let saved: { serial: number; previousBest: number | null; best: number | null } = { serial: -1, previousBest: null, best: null };

function saveVictory(): void {
    const song = battleSong();
    if (!song || saved.serial === battleSerial()) return;
    const difficulty = battleDifficulty();
    const previous = loadRecord(song, difficulty);
    saved = { serial: battleSerial(), previousBest: previous?.score ?? null, best: previous?.score ?? null };
    if (shouldAutoPlay()) {
        log({ t: "record-skip", song: song.name, reason: "autoplay" });
        return;
    }
    const target = gameClass("Assets.Scripts.GameCore.HostComponent.TaskStageTarget").method<Il2Cpp.Object>("get_instance").invoke();
    if (!target || target.isNull()) return;
    const read = (off: number) => target.handle.add(off).readS32();
    const perfect = read(TASK_STAGE_TARGET.perfect), great = read(TASK_STAGE_TARGET.great), miss = read(TASK_STAGE_TARGET.miss);
    const cool = read(TASK_STAGE_TARGET.cool);
    const accuracy = customAccuracy(target.handle, false);
    const isFullCombo = target.method<boolean>("IsFullCombo").invoke();
    const c = lastCounts;
    const next: PlayRecord = {
        uid: song.virtualUid,
        noteCount: c.standard + c.gears + c.hearts + c.blue,
        standard: c.standard, gears: c.gears, hearts: c.hearts, blueNotes: c.blue,
        perfect, great, miss,
        score: read(TASK_STAGE_TARGET.score),
        maxCombo: read(TASK_STAGE_TARGET.maxCombo),
        accuracy,
        isFullCombo,
        isAllPerfect: isAllPerfectResult(isFullCombo, great, miss, cool, accuracy),
        playCount: 1,
        savedAtUtc: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
        chartFingerprint: fingerprint(chartForDifficulty(song, difficulty)),
        songFolder: song.name
    };
    const merged = saveRecord(song, difficulty, previous, next);
    saved.best = merged.score;
    log({ t: "record-saved", song: song.name, difficulty, score: next.score, best: merged.score, playCount: merged.playCount, acc: next.accuracy, fc: merged.isFullCombo, ap: merged.isAllPerfect });
}

function showVictoryBest(victory: NativePointer): void {
    if (!battleSong()) return;
    saveVictory();
    const controls = victory.add(PV.curControls).readPointer();
    if (controls.isNull()) return;
    const target = gameClass("Assets.Scripts.GameCore.HostComponent.TaskStageTarget").method<Il2Cpp.Object>("get_instance").invoke();
    if (!target || target.isNull()) return;
    const score = target.handle.add(TASK_STAGE_TARGET.score).readS32();
    setText(controls, PV.highScoreTxt, `${saved.best ?? 0}`);
    const newBest = controls.add(PV.newBest).readPointer();
    if (!newBest.isNull()) new Il2Cpp.Object(newBest).method("SetActive").invoke(saved.best !== saved.previousBest && score === saved.best);
    log({ t: "record-victory", score, best: saved.best, previousBest: saved.previousBest });
}

function setText(panel: NativePointer, offset: number, text: string): void {
    const p = panel.add(offset).readPointer();
    if (!p.isNull()) new Il2Cpp.Object(p).method("set_text").invoke(Il2Cpp.string(text));
}

function grade(record: PlayRecord): string | null {
    const target = gameClass("Assets.Scripts.GameCore.HostComponent.TaskStageTarget").method<Il2Cpp.Object>("get_instance").invoke();
    if (!target || target.isNull()) return null;
    const key = target.method<Il2Cpp.ValueType>("GetCustomStageEvalute").invoke(record.accuracy, record.isFullCombo).field<Il2Cpp.String>("key").value;
    return key && !key.isNull() ? key.content : null;
}

let loggedPanel = false;

function showRecord(panel: NativePointer): void {
    const uid = selectedUid();
    const song = songForUid(uid);
    if (!loggedPanel) { loggedPanel = true; log({ t: "record-panel", uid, custom: song !== null }); }
    if (!song) return;
    const difficulty = selectedDifficulty();
    const record = loadRecord(song, difficulty);
    const fc = panel.add(PR.imgIconFc).readPointer();
    if (!record) {
        for (const off of [PR.txtScore, PR.txtGrade, PR.txtCombo, PR.txtAccuracy, PR.txtClear]) setText(panel, off, "-");
        if (!fc.isNull()) new Il2Cpp.Object(fc).method("SetActive").invoke(false);
        return;
    }
    const comboNotes = Math.max(0, record.noteCount - record.hearts - record.blueNotes);
    const combo = record.isFullCombo && comboNotes > 0 ? Math.min(record.maxCombo || comboNotes, comboNotes) : record.maxCombo;
    setText(panel, PR.txtScore, `${record.score}`);
    setText(panel, PR.txtCombo, `${combo}`);
    setText(panel, PR.txtAccuracy, `${(record.accuracy * 100).toFixed(2)}%`);
    setText(panel, PR.txtClear, `${record.playCount}`);
    guard("record-grade", () => {
        const g = grade(record);
        if (g) setText(panel, PR.txtGrade, g);
    });
    if (!fc.isNull()) new Il2Cpp.Object(fc).method("SetActive").invoke(record.isFullCombo);
}

export function installRecords(): void {
    const base = Il2Cpp.module.base;
    Interceptor.attach(base.add(RVA.OnShowVictory), {
        onEnter() {
            guard("record-save", saveVictory);
        }
    });
    Interceptor.attach(base.add(RVA.SetScore), {
        onEnter(args) {
            (this as any).victory = args[0];
        },
        onLeave() {
            const victory: NativePointer = (this as any).victory;
            guard("record-victory", () => showVictoryBest(victory));
        }
    });
    Interceptor.attach(base.add(RVA.RefreshRecord), {
        onEnter(args) {
            (this as any).panel = args[0];
        },
        onLeave() {
            const panel: NativePointer = (this as any).panel;
            guard("record-show", () => showRecord(panel));
        }
    });
    log({ t: "records-ready" });
}
