// BMS 텍스트 → BmsChart. PC 모드 Bms/BmsParser.cs + BmsParser.Lexer.cs + BmsModels.cs 의 이식본(동작 동일 유지).
// 시간 = tick × 4 × 60 / bpm (tick = 마디 + 셀/셀수). BPM 변경은 '#BPMxx nnn' 선언 + 채널 08만 지원(채널 03은 경고 후 무시).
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
    hasVariableBpm: boolean;
    bpmDefinitions: Map<string, number>;
    metadata: Map<string, string>;
    bpmChanges: BpmChange[];
    notes: BmsNote[];
    warnings: string[];
}

const CHANNEL_TO_LANE = new Map<number, BmsLane>([
    [0x13, BmsLane.Note],
    [0x14, BmsLane.Note],
    [0x15, BmsLane.BossInOut],
    [0x18, BmsLane.BossAction]
]);

const HEADER_BPM = /^#BPM\s+([0-9]+(?:\.[0-9]+)?)\s*$/i;
const BPM_ALIAS = /^#BPM([0-9A-Za-z]{2,3})(?:\s*[:=]\s*|\s+)([0-9]+(?:\.[0-9]+)?)\s*$/i;
const NON_SLOT_BPM_KEYS = new Set(["CMD", "MAX", "MIN", "INFO"]);
const MEASURE_LINE = /^#(\d{3})([0-9A-Fa-f]{2})\s*:\s*([0-9A-Za-z\s]+)$/i;
const METADATA = /^#([A-Za-z0-9_]+)\s+(.+)$/;
const WAV_ID_RE = /^[0-9A-Z]+$/;
const WHITESPACE_RE = /\s/;
const WHITESPACE_ALL_RE = /\s+/g;

interface RawMeasureEvent { measure: number; channel: number; data: string; }

export function parseBms(text: string, sourcePath: string | null = null): BmsChart {
    const chart: BmsChart = {
        sourcePath, defaultBpm: 120, hasVariableBpm: false, bpmDefinitions: new Map(), metadata: new Map(),
        bpmChanges: [], notes: [], warnings: []
    };
    if (!text || text.trim().length === 0) return chart;

    const events: RawMeasureEvent[] = [];
    let defaultBpm = 120;
    let sawNonPositiveHeaderBpm = false;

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
        } else if (c1 === 66 || c1 === 98) {   // 'B' 또는 'b': #BPM / #BPMxx
            const line = stripComments(trimmed).trim();
            let m = HEADER_BPM.exec(line);
            if (m) {
                const bpm = parseFloat(m[1]);
                if (bpm > 0) defaultBpm = bpm; else sawNonPositiveHeaderBpm = true;
                continue;
            }
            m = BPM_ALIAS.exec(line);
            if (m) {
                const key = m[1].toUpperCase();
                const val = parseFloat(m[2]);
                if (!NON_SLOT_BPM_KEYS.has(key) && Number.isFinite(val) && val > 0) {
                    chart.bpmDefinitions.set(key, val);
                }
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
    for (const evt of events) {
        if (evt.channel === 0x08) addBpmReferenceChanges(evt, chart.bpmDefinitions, bpmChanges);
        else if (evt.channel === 0x03) sawDirectBpmChannel = true;
        else {
            const lane = CHANNEL_TO_LANE.get(evt.channel);
            if (lane !== undefined) addNoteEvents(evt, lane, notes, noteCellWidth);
        }
    }
    if (sawDirectBpmChannel) {
        chart.warnings.push(`채널 03(직접 BPM 변경)은 지원하지 않아 무시했습니다: ${sourcePath ?? "(경로 없음)"}. '#BPMxx nnn' 선언과 채널 08로 적어 주세요.`);
    }
    if (sawNonPositiveHeaderBpm) {
        chart.warnings.push(`0 이하인 #BPM 줄을 무시했습니다 (적용 BPM: ${defaultBpm}): ${sourcePath ?? "(경로 없음)"}.`);
    }

    bpmChanges.sort((l, r) => l.tick - r.tick || l.order - r.order);
    notes.sort((l, r) => l.tick - r.tick || l.channel - r.channel);

    const baseBpm = bpmChanges[0].bpm > 0 ? bpmChanges[0].bpm : defaultBpm;
    let hasVariableBpm = false;
    for (let i = 1; i < bpmChanges.length; i++) {
        if (bpmChanges[i].bpm > 0 && bpmChanges[i].bpm !== baseBpm) {
            hasVariableBpm = true;
            break;
        }
    }
    chart.hasVariableBpm = hasVariableBpm;

    if (!hasVariableBpm) {
        // 비변속(고정 BPM) 곡: 기존 고정 공식(tick * 4 * (60 / bpm)) 직행
        const secondsPerMeasure = 4 * (60 / baseBpm);
        for (const note of notes) {
            note.time = note.tick * secondsPerMeasure;
        }
    } else {
        // 변속곡 감지 시: O(N + M) 구간별 누적 적분
        let time = 0;
        let currentTick = 0;
        let currentBpm = baseBpm;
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

function addBpmReferenceChanges(evt: RawMeasureEvent, defs: Map<string, number>, out: BpmChange[]): void {
    let has3CharDef = false;
    for (const k of defs.keys()) {
        if (k.length === 3) { has3CharDef = true; break; }
    }
    const width = (has3CharDef && evt.data.length >= 3 && evt.data.length % 3 === 0 &&
        (evt.data.length % 2 !== 0 || defs.has(evt.data.slice(0, 3))))
        ? 3
        : 2;
    const cellCount = getCellCount(evt.data, width);
    for (let i = 0; i < cellCount; i++) {
        const offset = i * width;
        if (isZeroCell(evt.data, offset, width)) continue;
        const cell = evt.data.slice(offset, offset + width);
        const bpm = defs.get(cell);
        if (bpm === undefined) continue;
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
        if (raw.length > width && WAV_ID_RE.test(raw)) width = raw.length;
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
