// 곡 폴더에서 채보 파일을 고르는 순수 규칙. 게임·Frida에 의존하지 않아 node로 바로 검사할 수 있다.
// PC 모드 Bms/BmsFileNames.cs + HwaResourceManager.Bms.cs(FindPreferredBmsFile) 이식본.

const EXT_RE = /\.[^.]*$/;
const LETTER_RE = /\p{L}/u;
const BMS_RE = /\.bms$/i;
const PREFERRED_BMS_RE = /^(chart|main|test)\.bms$/i;
const WIN_DRIVE_RE = /^[a-zA-Z]:/;
const TEMP_WORDS = ["temp", "tmp"];

/** 편집기·동기화 도구 임시본만 거른다(tempo.bms 같은 정상 채보는 남긴다). PC BmsFileNames.IsTempFile 이식. */
function isTempFile(fileName: string): boolean {
    if (!fileName.trim()) return true;
    if (fileName.startsWith("~") || fileName.startsWith("___") || fileName.startsWith(".")) return true;
    if (fileName.endsWith("~")) return true;
    const base = fileName.replace(EXT_RE, "");
    if (!base.trim()) return true;
    const lower = base.toLowerCase();
    for (const word of TEMP_WORDS) {
        if (lower === word) return true;
        if (lower.length > word.length && lower.startsWith(word) && !LETTER_RE.test(base[word.length])) return true;
    }
    return false;
}

/** 게임의 난이도 문자열로 그 난이도 에셋이 있는지 본다. 없는 난이도는 "0"이나 빈 값이고, "?" 같은 표기는 있는 것이다. */
export function hasMapForLevel(level: string | null | undefined): boolean {
    const text = (level ?? "").trim();
    return text !== "" && text !== "0";
}

/**
 * 숙주 곡에서 불러올 차트 에셋의 난이도 번호. 숙주 차트는 노트를 복제할 틀로만 쓰이므로 어느 난이도여도 된다.
 * 고른 난이도가 있으면 그대로, 없으면 그보다 낮은 것 중 가장 높은 것, 그것도 없으면 가장 낮은 것.
 */
export function pickHostMap(available: number[], difficulty: number): number {
    if (available.length === 0 || available.includes(difficulty)) return difficulty;
    const lower = available.filter(d => d < difficulty);
    return lower.length > 0 ? Math.max(...lower) : Math.min(...available);
}

function sameName(a: string, b: string): boolean {
    return a.toLowerCase() === b.toLowerCase();
}

/**
 * 기본 채보(난이도별 지정이 없는 난이도가 쓰는 채보)를 고른다.
 * 난이도에 지정된 파일은 먼저 빼고 고른다. 전부 지정됐으면 그중에서 고른다.
 */
export function pickDefaultBms(names: string[], claimedNames: string[] = []): string | null {
    const bms = names.filter(n => BMS_RE.test(n) && !isTempFile(n)).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
    const pick = (list: string[]) => list.find(n => PREFERRED_BMS_RE.test(n)) ?? list[0] ?? null;
    if (claimedNames.length === 0) return pick(bms);
    const claimedSet = new Set(claimedNames.map(c => c.toLowerCase()));
    return pick(bms.filter(n => !claimedSet.has(n.toLowerCase()))) ?? pick(bms);
}

/**
 * info.txt의 '난이도N bms' 값을 곡 폴더 기준 상대 경로로 바꾼다. 쓸 수 없는 값이면 null.
 */
export function resolveChartName(configured: string | null | undefined, names: string[]): string | null {
    if (!configured || !configured.trim()) return null;
    const name = configured.trim().replace(/\\/g, "/");
    if (name.startsWith("/") || WIN_DRIVE_RE.test(name)) return null;
    if (!BMS_RE.test(name)) return null;
    const segments = name.split("/");
    if (segments.some(s => s === "" || s === "." || s === "..")) return null;
    if (segments.length > 1) return name;
    return names.find(n => sameName(n, name)) ?? null;
}
