// 사용자가 만든 텍스트 파일(BMS 채보, 곡 폴더의 info.txt, config.txt)의 인코딩을 가려 읽는 규칙
// (PC 모드 Core/TextFileDecoder.cs 이식).
//
// 왜 필요한가: 예전엔 Frida File.readAllText(UTF-8 전용)로만 읽었다. 윈도우 메모장에서 'ANSI'로 저장하거나 한국어 BMS 에디터가
// CP949로 저장한 파일, 일본 BMS(Shift-JIS)는 UTF-8이 아니라서 한글 키(난이도N bms 등)가 무시되거나 곡이 통째로 빠졌다.
//
// 판정 순서: BOM(UTF-8/UTF-16) → 엄격한 UTF-8(잘못된 바이트가 하나라도 있으면 실패) → CP949와 Shift-JIS
// (둘 다 풀리면 문자군 점수로 고른다) → 마지막으로 관대한 UTF-8. 올바른 UTF-8 파일(ASCII 포함)은 예전과 똑같이 읽힌다.
//
// CP949·Shift-JIS 해석 자체는 바깥에서 받는다(기기에선 Java Charset, 검사에선 node TextDecoder).
// 이 파일은 게임·Frida에 의존하지 않는다(node로 검사 가능).

export type TextEncodingName = "empty" | "utf-8-bom" | "utf-16le" | "utf-16be" | "utf-8" | "cp949" | "shift_jis" | "utf-8-lossy";

/** 엄격한 레거시 해석기. 잘못된 바이트·대응 없는 문자가 있으면 null. 해석기가 없으면(기기에 charset이 없음) null. */
export interface LegacyDecoders {
    cp949(): string | null;
    shiftJis(): string | null;
}

export interface DecodedText {
    text: string;
    encoding: TextEncodingName;
}

const CHUNK = 8192;

function codeUnitsToString(units: number[]): string {
    let s = "";
    for (let i = 0; i < units.length; i += CHUNK) {
        s += String.fromCharCode.apply(null, units.slice(i, i + CHUNK));
    }
    return s;
}

/**
 * UTF-8 → 문자열. strict면 잘못된 바이트(과잉 길이, 서로게이트, U+10FFFF 초과, 끊긴 시퀀스)에서 null,
 * 아니면 그 바이트를 U+FFFD로 바꾸고 계속한다.
 */
export function decodeUtf8(bytes: Uint8Array, start: number, strict: true): string | null;
export function decodeUtf8(bytes: Uint8Array, start: number, strict: false): string;
export function decodeUtf8(bytes: Uint8Array, start: number, strict: boolean): string | null {
    const out: number[] = [];
    let s = "";
    const n = bytes.length;
    let i = start;
    while (i < n) {
        const b0 = bytes[i];
        if (b0 < 0x80) {
            out.push(b0);
            i++;
        } else {
            let cp = -1;
            let len = 0;
            let lo = 0x80, hi = 0xBF;
            if (b0 >= 0xC2 && b0 <= 0xDF) { len = 2; cp = b0 & 0x1F; }
            else if (b0 >= 0xE0 && b0 <= 0xEF) {
                len = 3; cp = b0 & 0x0F;
                if (b0 === 0xE0) lo = 0xA0;
                else if (b0 === 0xED) hi = 0x9F;
            } else if (b0 >= 0xF0 && b0 <= 0xF4) {
                len = 4; cp = b0 & 0x07;
                if (b0 === 0xF0) lo = 0x90;
                else if (b0 === 0xF4) hi = 0x8F;
            }
            let ok = len > 0 && i + len <= n;
            if (ok) {
                const b1 = bytes[i + 1];
                ok = b1 >= lo && b1 <= hi;
                if (ok) cp = (cp << 6) | (b1 & 0x3F);
                for (let k = 2; ok && k < len; k++) {
                    const bk = bytes[i + k];
                    ok = bk >= 0x80 && bk <= 0xBF;
                    cp = (cp << 6) | (bk & 0x3F);
                }
            }
            if (!ok) {
                if (strict) return null;
                out.push(0xFFFD);
                i++;
            } else {
                if (cp >= 0x10000) {
                    const v = cp - 0x10000;
                    out.push(0xD800 | (v >> 10), 0xDC00 | (v & 0x3FF));
                } else {
                    out.push(cp);
                }
                i += len;
            }
        }
        if (out.length >= CHUNK) {
            s += codeUnitsToString(out);
            out.length = 0;
        }
    }
    return s + codeUnitsToString(out);
}

function decodeUtf16(bytes: Uint8Array, start: number, littleEndian: boolean): string {
    const out: number[] = [];
    let s = "";
    for (let i = start; i + 1 < bytes.length; i += 2) {
        out.push(littleEndian ? bytes[i] | (bytes[i + 1] << 8) : (bytes[i] << 8) | bytes[i + 1]);
        if (out.length >= CHUNK) {
            s += codeUnitsToString(out);
            out.length = 0;
        }
    }
    return s + codeUnitsToString(out);
}

/** 바이트를 위 순서대로 해석한다. */
export function decodeTextBytes(bytes: Uint8Array, legacy: LegacyDecoders): DecodedText {
    const n = bytes.length;
    if (n === 0) return { text: "", encoding: "empty" };
    if (n >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
        return { text: decodeUtf8(bytes, 3, false), encoding: "utf-8-bom" };
    }
    if (n >= 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) return { text: decodeUtf16(bytes, 2, true), encoding: "utf-16le" };
    if (n >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) return { text: decodeUtf16(bytes, 2, false), encoding: "utf-16be" };

    const utf8 = decodeUtf8(bytes, 0, true);
    if (utf8 !== null) return { text: utf8, encoding: "utf-8" };

    const cp949 = legacy.cp949();
    const shiftJis = legacy.shiftJis();
    if (cp949 !== null && shiftJis !== null) {
        // CP949(통합완성형 UHC)의 선행·후행 바이트 범위는 Shift-JIS 히라가나·가타카나·1수준 한자 대부분을 희귀 확장 한글
        // 음절로 품는다. 그래서 순서만으로 CP949를 먼저 고르면 일본어 BMS가 깨진 희귀 한글("긡긚긣" 등)로 읽힌다.
        // 둘 다 풀리면 실제 문자군 점수로 가린다.
        return preferShiftJisOverCp949(bytes, cp949, shiftJis)
            ? { text: shiftJis, encoding: "shift_jis" }
            : { text: cp949, encoding: "cp949" };
    }
    if (cp949 !== null) return { text: cp949, encoding: "cp949" };
    if (shiftJis !== null) return { text: shiftJis, encoding: "shift_jis" };
    return { text: decodeUtf8(bytes, 0, false), encoding: "utf-8-lossy" };
}

/** UTF-8이 아닌 인코딩으로 읽었는지(로그에 한 줄 남길 만한지). */
export function isLegacyEncoding(encoding: TextEncodingName): boolean {
    return encoding === "cp949" || encoding === "shift_jis" || encoding === "utf-8-lossy";
}

/**
 * CP949와 Shift-JIS가 모두 풀렸을 때 어느 쪽이 자연스러운 한·일 텍스트인지.
 * - CP949 KS X 1001 상용 한글 음절(0xB0..0xC8, 0xA1..0xFE)은 Shift-JIS에서 반각 가타카나 쌍으로 깨진다.
 * - Shift-JIS 히라가나·전각 가타카나·1수준 한자(0x81..0x9F)는 CP949에서 비KS 확장 희귀 한글로 깨진다.
 * 동점이면 한국어 메모장 ANSI 관행대로 CP949.
 */
export function preferShiftJisOverCp949(bytes: Uint8Array, cp949Text: string, shiftJisText: string): boolean {
    return scoreShiftJisText(shiftJisText) > scoreCp949(bytes, cp949Text);
}

function scoreCp949(bytes: Uint8Array, text: string): number {
    let score = 0;
    for (let i = 0; i < bytes.length; i++) {
        const lead = bytes[i];
        if (lead < 0x80) continue;
        if (i + 1 >= bytes.length) break;
        const trail = bytes[++i];
        if (lead >= 0xB0 && lead <= 0xC8 && trail >= 0xA1 && trail <= 0xFE) score += 3;   // KS X 1001 상용 한글
        else if (lead <= 0xA0 || (lead <= 0xC8 && trail < 0xA1)) score -= 1;              // UHC 확장 희귀 한글
    }
    for (let i = 0; i < text.length; i++) {
        const ch = text.charCodeAt(i);
        if (ch >= 0x3131 && ch <= 0x3163) score += 2;        // 한글 호환 자모
        else if (ch >= 0x4E00 && ch <= 0x9FFF) score += 2;   // KS X 1001 한자
    }
    return score;
}

function scoreShiftJisText(text: string): number {
    let score = 0;
    for (let i = 0; i < text.length; i++) {
        const ch = text.charCodeAt(i);
        if (ch >= 0x3041 && ch <= 0x3096) score += 3;                                 // 히라가나
        else if ((ch >= 0x30A1 && ch <= 0x30FA) || ch === 0x30FC) score += 3;         // 가타카나·장음부
        else if (ch >= 0x3000 && ch <= 0x303F) score += 2;                            // 전각 문장부호
        else if (ch >= 0x4E00 && ch <= 0x9FFF) score += 2;                            // CJK 한자
        else if (ch >= 0xFF61 && ch <= 0xFF9F) score -= 2;                            // 반각 가타카나(CP949 한글 오독)
    }
    return score;
}
