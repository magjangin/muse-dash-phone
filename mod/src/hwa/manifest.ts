// 곡 폴더의 info.txt(`hwa info.txt` 등) 파서. PC 모드 Patches/Hwa/HwaManifestLoader.cs + HwaManifest.cs 이식본.
// 키는 공백·기호를 빼고 소문자로 만든 뒤 "포함" 규칙으로 고른다(예: "내가 가져올 uid" → uid). 판정 순서가 의미를 가진다.
import { normalizeEnglishContractions } from "./text.js";

export interface HwaManifest {
    sourcePath: string;
    uid?: string;              // 숙주(복제 원본) 곡 uid, 예 "0-4"
    title?: string;
    customTitle?: string;
    artist?: string;
    customArtist?: string;
    levelDesigner?: string;
    album?: string;
    scene?: number | null;
    difficulty1?: number | null;
    difficulty2?: number | null;
    difficulty3?: number | null;
    difficulty4?: number | null;
    difficulty5?: number | null;
    /** 난이도별 채보 파일 이름. 칸 번호가 난이도 번호(1~5)이고 0번 칸은 안 쓴다. '난이도1 bms: easy.bms' 줄. 빈 난이도는 기본 채보를 쓴다. */
    difficultyBmsFiles: (string | null)[];
    delay?: number | null;
    /** Android 전용 음악 delay. PC 'delay'는 PC 스트리밍 재생 경로에 맞춘 보정값이라 Android에선 기본으로 안 쓴다(아래 apply 참고). */
    androidDelay?: number | null;
    offset?: number | null;
    showGhostNotes?: boolean | null;
    fixDtToRecommended?: boolean | null;
    autoPlay?: boolean | null;
    cinema?: boolean | null;
    blockFever?: boolean | null;
    /** '크리스마스 배경 = 활성화': 이 곡의 scene_05를 scene_05_christmas로, 5번 보스를 크리스마스 보스로 (PC 1f6270e). */
    christmasScene?: boolean | null;
    unknownKeys: string[];
}

const MAX_DIFFICULTY = 5;
const BOM_RE = /^\uFEFF/;
const SEP_RE = /[:=：]/;
const KEY_STRIP_RE = /[\s\-_/·.()[\]]+/g;
const INT_RE = /^[+-]?\d+$/;

const DIFFICULTY_BMS_TOKENS: string[][] = Array.from({ length: MAX_DIFFICULTY + 1 }, (_, d) =>
    d === 0 ? [] : [`난이도${d}bms`, `난이도${d}채보`, `difficulty${d}bms`, `difficulty${d}chart`]
);
const TOK_GHOST = ["고스트노트보이기", "고스트보이기", "노트보이기", "ghostnote"];
const TOK_AUTO = ["오토플레이", "오토", "autoplay", "auto"];
const TOK_CINEMA = ["시네마", "bga", "video", "cinema", "배경영상"];
const TOK_BLOCK_FEVER = ["피버충전금지", "피버차단", "피버금지", "blockfever", "nofever"];
const TOK_FIX_DT = ["권장표", "권장dt", "dt보정", "recommendeddt", "fixdt"];
const TOK_CHRISTMAS = ["크리스마스", "christmas", "xmas"];
const TOK_ALBUM = ["가져올앨범", "앨범", "album"];
const TOK_UID = ["uid"];
const TOK_CUSTOM_ARTIST = ["커스텀아티스트", "customartist", "customauthor"];
const TOK_DESIGNER = ["레벨디자이너", "leveldesigner"];
const TOK_ARTIST = ["artist", "아티스트", "author"];
const TOK_CUSTOM_TITLE = ["커스텀곡제목", "커스텀곡이름", "커스텀곡명", "customsongtitle", "customsongname", "customtitle"];
const TOK_TITLE = ["곡이름", "곡명", "곡제목", "가져올곡", "song", "title", "music"];
const TOK_SCENE = ["씬번호", "scene"];
const TOK_DIFFS: [number, string[]][] = [
    [1, ["난이도1", "difficulty1"]],
    [2, ["난이도2", "difficulty2"]],
    [3, ["난이도3", "difficulty3"]],
    [4, ["난이도4", "difficulty4"]],
    [5, ["난이도5", "difficulty5"]]
];
const TOK_ANDROID_DELAY = ["androiddelay", "안드로이드delay", "안드로이드지연"];
const TOK_DELAY = ["delay", "지연"];
const TOK_OFFSET = ["offset", "오프셋", "싱크"];

export function parseManifest(text: string, sourcePath: string): HwaManifest {
    const m: HwaManifest = { sourcePath, difficultyBmsFiles: new Array(MAX_DIFFICULTY + 1).fill(null), unknownKeys: [] };
    for (const raw of text.split(/\r?\n/)) {
        const kv = parseLine(raw);
        if (kv) apply(m, kv[0], kv[1]);
    }
    return m;
}

function parseLine(raw: string): [string, string] | null {
    let line = raw.replace(BOM_RE, "").trim();
    if (!line || line.startsWith("//")) return null;
    line = stripTrailingComment(line);
    if (!line) return null;
    const at = line.search(SEP_RE);
    if (at < 0) return null;
    const key = line.slice(0, at).trim();
    const value = line.slice(at + 1).trim();
    return key && value ? [key, value] : null;
}

/** 앞에 공백이 있는 '//'부터 자른다(값 안의 URL 등 '//'는 보존). */
function stripTrailingComment(line: string): string {
    for (let i = 1; i < line.length - 1; i++) {
        if (line[i] === "/" && line[i + 1] === "/" && /\s/.test(line[i - 1])) return line.slice(0, i).trimEnd();
    }
    return line;
}

function normalizeKey(text: string): string {
    return text.replace(KEY_STRIP_RE, "").toLowerCase();
}

const has = (key: string, tokens: string[]) => tokens.some(t => key.includes(t));

function parseNullableInt(v: string): number | null {
    const trimmed = v.trim();
    if (!trimmed || trimmed.toLowerCase() === "null") return null;
    const n = parseInt(trimmed, 10);
    return isNaN(n) || !INT_RE.test(trimmed) ? null : n;
}

function parseNullableDouble(v: string): number | null {
    const trimmed = v.trim();
    if (!trimmed || trimmed.toLowerCase() === "null") return null;
    const n = parseFloat(trimmed);
    return isNaN(n) ? null : n;
}

function parseNullableBool(v: string): boolean | null {
    switch (normalizeKey(v)) {
        case "활성화": case "켜기": case "켜짐": case "true": case "on": case "yes": case "1": return true;
        case "비활성화": case "끄기": case "끔": case "false": case "off": case "no": case "0": return false;
        default: return null;
    }
}

function apply(m: HwaManifest, rawKey: string, value: string): void {
    const k = normalizeKey(rawKey);
    // '난이도1 bms'는 '난이도1'을 포함하므로 레벨 숫자 줄보다 먼저 본다.
    if (k.includes("난이도") || k.includes("difficulty")) {
        for (let d = 1; d <= MAX_DIFFICULTY; d++) {
            if (has(k, DIFFICULTY_BMS_TOKENS[d])) {
                const trimmed = value.trim();
                m.difficultyBmsFiles[d] = trimmed.toLowerCase() === "null" ? null : trimmed;
                return;
            }
        }
    }
    if (has(k, TOK_GHOST)) { m.showGhostNotes = parseNullableBool(value); return; }
    if (has(k, TOK_AUTO)) { m.autoPlay = parseNullableBool(value); return; }
    if (has(k, TOK_CINEMA)) { m.cinema = parseNullableBool(value); return; }
    if (has(k, TOK_BLOCK_FEVER)) { m.blockFever = parseNullableBool(value); return; }
    if (has(k, TOK_FIX_DT)) { m.fixDtToRecommended = parseNullableBool(value); return; }
    // 'christmas scene'처럼 scene이 들어간 키가 씬 번호로 가지 않게 씬 줄보다 먼저 본다(PC와 같은 자리).
    if (has(k, TOK_CHRISTMAS)) { m.christmasScene = parseNullableBool(value); return; }
    // 문자열 값은 PC TryApplyString처럼 영문 축약형 공백을 고친다(dc5e804).
    if (has(k, TOK_ALBUM)) { m.album = normalizeEnglishContractions(value); return; }
    if (has(k, TOK_UID)) { m.uid = normalizeEnglishContractions(value); return; }
    if (has(k, TOK_CUSTOM_ARTIST)) { m.customArtist = normalizeEnglishContractions(value); return; }
    if (has(k, TOK_DESIGNER)) { m.levelDesigner = normalizeEnglishContractions(value); return; }
    if (has(k, TOK_ARTIST)) { m.artist = normalizeEnglishContractions(value); return; }
    if (has(k, TOK_CUSTOM_TITLE)) { m.customTitle = normalizeEnglishContractions(value); return; }
    if (has(k, TOK_TITLE)) { m.title = normalizeEnglishContractions(value); return; }
    if (has(k, TOK_SCENE)) { m.scene = parseNullableInt(value); return; }
    for (const [d, tokens] of TOK_DIFFS) {
        if (has(k, tokens)) {
            const n = parseNullableInt(value);
            if (d === 1) m.difficulty1 = n;
            else if (d === 2) m.difficulty2 = n;
            else if (d === 3) m.difficulty3 = n;
            else if (d === 4) m.difficulty4 = n;
            else m.difficulty5 = n;
            return;
        }
    }
    // 'android delay'/'안드로이드 delay'가 그냥 delay보다 먼저 걸려야 한다(키에 delay가 들어 있음).
    if (has(k, TOK_ANDROID_DELAY)) { m.androidDelay = parseNullableDouble(value); return; }
    if (has(k, TOK_DELAY)) { m.delay = parseNullableDouble(value); return; }
    if (has(k, TOK_OFFSET)) { m.offset = parseNullableDouble(value); return; }
    m.unknownKeys.push(rawKey);
}
