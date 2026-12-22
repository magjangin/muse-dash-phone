// BMS 텍스트 → BmsChart. PC 모드 Bms/BmsParser.cs + BmsParser.Lexer.cs + BmsModels.cs 의 이식본(동작 동일 유지).
// 시간 = tick × 4 × 60 / bpm (tick = 마디 + 셀/셀수). BPM 변경은 '#BPMxx nnn' 선언 + 채널 08만 지원(채널 03은 경고 후 무시).
// 별칭은 2자리(#BPM01, #BPMZZ)와 3자리 확장(#BPM001)을 받는다(PC c83a301, 2026-12-13). 실제 BPM 변경이 없으면 고정 공식을 바로 쓴다.
import { normalizeEnglishContractions } from "../hwa/text.js";

const BmsLane = {
    Note: 0,
    BossInOut: 2,   // 보스 등장/퇴장
    BossAction: 3,  // 보스 액션/패턴
    Unknown: -1
} as const;
type BmsLane = typeof BmsLane[keyof typeof BmsLane];

export interface BmsNote {
    measure: number;
    channel: number;
    cellIndex: number;
    lane: BmsLane;
    rawValue: string;
    tick: number;
    time: number;
}

interface BpmChange {
    tick: number;
    bpm: number;
    source: string;
    order: number;
}

export interface BmsChart {
    sourcePath: string | null;
    title?: string;
    artist?: string;
    defaultBpm: number;
    bpmDefinitions: Map<string, number>;
    metadata: Map<string, string>;
    bpmChanges: BpmChange[];
    /** 실제로 BPM이 바뀌는 변속곡인지. false면 고정 공식(tick × 240 / bpm)을 그대로 쓴다. */
    hasVariableBpm: boolean;
    notes: BmsNote[];
    warnings: string[];
}

const CHANNEL_TO_LANE = new Map<number, BmsLane>([
    [0x13, BmsLane.Note],
    [0x14, BmsLane.Note],
    [0x15, BmsLane.BossInOut],
    [0x18, BmsLane.BossAction]
]);

const HEADER_BPM = /^#BPM\s+([+-]?[0-9]+(?:\.[0-9]+)?)\s*$/i;
// 표준 BMS는 "#BPM01 240"처럼 공백으로 적는다. ':'·'='도 받는다. 별칭은 36진(0-9A-Z) 2자리 또는 3자리.
// 예전엔 16진 2자리만 받아 #BPMZZ 같은 별칭이 일반 메타데이터로 새고 채널 08 변경이 경고 없이 사라졌다.
const BPM_ALIAS = /^#BPM([0-9A-Za-z]{2,3})(?:\s*[:=]\s*|\s+)([+-]?[0-9]+(?:\.[0-9]+)?)\s*$/i;
/** 3글자 별칭처럼 보이지만 다른 명령인 헤더(#BPMCMD 등). */
const BPM_ALIAS_RESERVED = new Set(["CMD", "MAX", "MIN", "INFO"]);
const MEASURE_LENGTH_LINE = /^#\d{3}02\s*:/;
const MEASURE_LINE = /^#(\d{3})([0-9A-Fa-f]{2})\s*:\s*([0-9A-Za-z\s]+)$/i;
const METADATA = /^#([A-Za-z0-9_]+)\s+(.+)$/;
const WAV_ID_RE = /^[0-9A-Z]+$/;
const WHITESPACE_RE = /\s/;
const WHITESPACE_ALL_RE = /\s+/g;

interface RawMeasureEvent { measure: number; channel: number; data: string; }

export function parseBms(text: string, sourcePath: string | null = null): BmsChart {
    const chart: BmsChart = {
        sourcePath, defaultBpm: 120, bpmDefinitions: new Map(), metadata: new Map(),
        bpmChanges: [], hasVariableBpm: false, notes: [], warnings: []
    };
    if (!text || text.trim().length === 0) return chart;

    const events: RawMeasureEvent[] = [];
    let defaultBpm = 120;
    let sawNonPositiveHeaderBpm = false;
    let sawNonPositiveBpmAlias = false;
    let sawMeasureLength = false;

    for (const rawLine of text.split(/\r?\n/)) {
        const trimmed = rawLine.trim();
        if (trimmed.length === 0 || trimmed.charCodeAt(0) !== 35) continue;   // '#' 로 시작하는 줄만 유효

        const c1 = trimmed.charCodeAt(1);
        // 마디 줄(#000xx:...)은 첫 글자 뒤가 숫자('0'..'9')
        if (c1 >= 48 && c1 <= 57) {
            const line = stripComments(trimmed).trim();
            const m = MEASURE_LINE.exec(line);
            if (m && m[3].trim().length > 0) {
                events.push({ measure: parseInt(m[1], 10), channel: parseInt(m[2], 16), data: normalizeHexData(m[3]) });
                continue;
            }
            // 채널 02(마디 길이)는 값에 '.'이 있어 위 정규식에 안 걸린다. 지원하지 않으므로 경고만 남긴다.
            if (MEASURE_LENGTH_LINE.test(line)) {
                sawMeasureLength = true;
                continue;
            }
        } else if (c1 === 66 || c1 === 98) {   // 'B' 또는 'b': #BPM / #BPMxx
            const line = stripComments(trimmed).trim();
            let m = HEADER_BPM.exec(line);
            if (m) {
                const bpm = parseFloat(m[1]);
                if (bpm > 0) defaultBpm = bpm; else sawNonPositiveHeaderBpm = true;
                continue;
            }
            m = BPM_ALIAS.exec(line);
            if (m && !BPM_ALIAS_RESERVED.has(m[1].toUpperCase())) {
                const bpm = parseFloat(m[2]);
                if (bpm > 0) chart.bpmDefinitions.set(m[1].toUpperCase(), bpm); else sawNonPositiveBpmAlias = true;
                continue;
            }
        }

        const m = METADATA.exec(trimmed);
        if (m) {
            const key = m[1].trim().toUpperCase();
            const value = normalizeEnglishContractions(m[2].trim());
            if (key && value) {
                chart.metadata.set(key, value);
                if (key === "TITLE") chart.title = value;
                else if (key === "ARTIST") chart.artist = value;
            }
        }
    }

    chart.defaultBpm = defaultBpm;
    const noteCellWidth = detectWavCellWidth(chart.metadata);
    const bpmChanges: BpmChange[] = [{ tick: 0, bpm: defaultBpm, source: "default", order: 0 }];
    const notes: BmsNote[] = [];

    let sawDirectBpmChannel = false;
    const undefinedBpmKeys = new Set<string>();
    for (const evt of events) {
        if (evt.channel === 0x08) addBpmReferenceChanges(evt, chart.bpmDefinitions, bpmChanges, undefinedBpmKeys);
        else if (evt.channel === 0x03) sawDirectBpmChannel = true;
        else if (evt.channel === 0x02) sawMeasureLength = true;
        else {
            const lane = CHANNEL_TO_LANE.get(evt.channel);
            if (lane !== undefined) addNoteEvents(evt, lane, notes, noteCellWidth);
        }
    }
    if (sawDirectBpmChannel) {
        chart.warnings.push(`채널 03(직접 BPM 변경)은 지원하지 않아 무시했습니다: ${sourcePath ?? "(경로 없음)"}. '#BPMxx nnn' 선언과 채널 08로 적어 주세요.`);
    }
    if (undefinedBpmKeys.size > 0) {
        const keys = [...undefinedBpmKeys].sort();
        const more = keys.length > 8 ? ` 외 ${keys.length - 8}개` : "";
        chart.warnings.push(`채널 08이 선언되지 않은 BPM 별칭을 가리켜 그 BPM 변경을 무시했습니다 (${keys.slice(0, 8).join(", ")}${more}): ${sourcePath ?? "(경로 없음)"}. '#BPMxx nnn' 줄로 선언해 주세요.`);
    }
    if (sawMeasureLength) {
        chart.warnings.push(`채널 02(변박/마디 길이)는 지원하지 않아 기본 4/4로 처리했습니다: ${sourcePath ?? "(경로 없음)"}.`);
    }
    if (sawNonPositiveHeaderBpm) {
        chart.warnings.push(`0 이하인 #BPM 줄을 무시했습니다 (적용 BPM: ${defaultBpm}): ${sourcePath ?? "(경로 없음)"}.`);
    }
    if (sawNonPositiveBpmAlias) {
        chart.warnings.push(`0 이하인 #BPMxx 별칭 줄을 무시했습니다: ${sourcePath ?? "(경로 없음)"}. '#BPM01 120'처럼 0보다 큰 값을 적어 주세요.`);
    }

    bpmChanges.sort((l, r) => l.tick - r.tick || l.order - r.order);
    notes.sort((l, r) => l.tick - r.tick || l.channel - r.channel);

    const constantBpm = constantBpmOf(bpmChanges);
    chart.hasVariableBpm = constantBpm === null;
    if (constantBpm !== null) {
        // 고정 BPM: tick × 4 × (60 / bpm) 그대로 (구간 적분 없이)
        const secondsPerMeasure = 4 * (60 / constantBpm);
        for (const note of notes) note.time = note.tick * secondsPerMeasure;
    } else {
        // 변속곡: BPM 구간별 누적
        let time = 0;
        let currentTick = 0;
        let currentBpm = bpmChanges[0].bpm > 0 ? bpmChanges[0].bpm : defaultBpm;
        let bpmIndex = 0;
        for (const note of notes) {
            while (bpmIndex < bpmChanges.length) {
                const change = bpmChanges[bpmIndex];
                if (change.tick > note.tick) break;
                if (change.tick > currentTick) {
                    time += (change.tick - currentTick) * 4 * (60 / currentBpm);
                    currentTick = change.tick;
                }
                currentBpm = change.bpm > 0 ? change.bpm : currentBpm;
                bpmIndex++;
            }
            let noteTime = time;
            if (note.tick > currentTick) noteTime += (note.tick - currentTick) * 4 * (60 / currentBpm);
            note.time = noteTime;
        }
    }

    chart.bpmChanges = bpmChanges;
    chart.notes = notes;
    return chart;
}

/** 정렬된 BPM 변경 목록에서 실제로 바뀌는 값이 없으면 그 고정 BPM, 있으면 null(변속곡). */
export function constantBpmOf(changes: BpmChange[]): number | null {
    if (changes.length === 0) return 120;
    const base = changes[0].bpm > 0 ? changes[0].bpm : 120;
    for (let i = 1; i < changes.length; i++) {
        const b = changes[i].bpm;
        if (b > 0 && b !== base) return null;
    }
    return base;
}

/**
 * 채널 08 한 줄의 셀 폭. 3글자 별칭이 선언돼 있고, 줄 길이가 3의 배수이며, 2의 배수가 아니거나 첫 셀이 3글자 별칭이면 3.
 * (길이 6처럼 둘 다 되는 줄은 첫 셀로 가린다.) PC AddBpmReferenceChanges와 같다.
 */
export function bpmCellWidth(data: string, defs: Map<string, number>): number {
    let has3 = false;
    for (const k of defs.keys()) if (k.length === 3) { has3 = true; break; }
    return has3 && data.length >= 3 && data.length % 3 === 0 && (data.length % 2 !== 0 || defs.has(data.slice(0, 3))) ? 3 : 2;
}

function addBpmReferenceChanges(evt: RawMeasureEvent, defs: Map<string, number>, out: BpmChange[], undefinedKeys: Set<string>): void {
    const width = bpmCellWidth(evt.data, defs);
    const cellCount = getCellCount(evt.data, width);
    for (let i = 0; i < cellCount; i++) {
        const offset = i * width;
        if (isZeroCell(evt.data, offset, width)) continue;
        const cell = evt.data.slice(offset, offset + width);
        const bpm = defs.get(cell);
        if (bpm === undefined) {
            undefinedKeys.add(cell);
            continue;
        }
        out.push({ tick: evt.measure + i / cellCount, bpm, source: `BPM${cell}`, order: out.length });
    }
}

function addNoteEvents(evt: RawMeasureEvent, lane: BmsLane, out: BmsNote[], cellWidth: number): void {
    const width = Math.max(2, cellWidth);
    const cellCount = getCellCount(evt.data, width);
    for (let i = 0; i < cellCount; i++) {
        const offset = i * width;
        if (isZeroCell(evt.data, offset, width)) continue;
        out.push({
            measure: evt.measure, channel: evt.channel, cellIndex: i, lane,
            rawValue: evt.data.slice(offset, offset + width), tick: evt.measure + i / cellCount, time: 0
        });
    }
}

function getCellCount(data: string, cellWidth: number): number {
    if (!data || data.length === 0) return 0;
    return Math.floor(data.length / Math.max(2, cellWidth));
}

function detectWavCellWidth(metadata: Map<string, string>): number {
    let width = 2;
    for (const key of metadata.keys()) {
        if (!key.startsWith("WAV")) continue;
        const raw = key.slice(3);
        // WAV 키는 2·3자리뿐이다. #WAVETABLE 같은 다른 헤더를 키로 보면 셀 폭이 커져 노트가 뭉친다(PC v0.16.7과 같은 규칙).
        if (raw.length === 3 && WAV_ID_RE.test(raw)) width = 3;
    }
    return width;
}

function isZeroCell(data: string, offset: number, width: number): boolean {
    for (let i = offset; i < offset + width; i++) if (data.charCodeAt(i) !== 48) return false;
    return true;
}

function normalizeHexData(data: string): string {
    return WHITESPACE_RE.test(data) ? data.replace(WHITESPACE_ALL_RE, "").toUpperCase() : data.toUpperCase();
}

/** 줄 뒤 '//' 또는 ';' 주석을 먼저 나온 쪽에서 자른다. 마디·BPM 줄에만 쓴다. */
function stripComments(line: string): string {
    const slash = line.indexOf("//");
    const semi = line.indexOf(";");
    const at = slash < 0 ? semi : (semi < 0 ? slash : Math.min(slash, semi));
    return at >= 0 ? line.slice(0, at) : line;
}
