// 사용자가 만든 텍스트 파일(info.txt, BMS, config.txt)을 인코딩을 가려 읽는다. 규칙은 textDecode.ts(PC TextFileDecoder 이식).
// UTF-8은 JS로 바로 풀고, UTF-8이 아닐 때만 Java Charset(엄격 모드)으로 CP949·Shift-JIS를 시도한다.
// Android의 charset 이름은 ICU 별칭이라 기기마다 다를 수 있어 후보를 차례로 본다(처음 고른 이름을 한 번 로그로 남김).
import Java from "frida-java-bridge";
import { log } from "../log.js";
import { decodeTextBytes, isLegacyEncoding } from "./textDecode.js";
import type { DecodedText } from "./textDecode.js";

// windows-949(UHC)를 먼저 찾는다. EUC-KR은 KS X 1001 2,350자만 있어 확장 한글(똠·쀍 등)이 든 파일은 못 푼다.
const CP949_CANDIDATES = ["x-windows-949", "windows-949", "MS949", "EUC-KR"];
const SHIFT_JIS_CANDIDATES = ["windows-31j", "MS932", "Shift_JIS"];

let charsets: { cp949: string | null; shiftJis: string | null } | null = null;

function pickCharset(Charset: Java.Wrapper, candidates: string[]): string | null {
    for (const name of candidates) {
        try {
            if (Charset.isSupported(name)) return name;
        } catch (_) {
            // IllegalCharsetNameException 등: 다음 후보
        }
    }
    return null;
}

/** path를 Java로 다시 읽어 charset으로 엄격하게 푼다. 잘못된 바이트가 있거나 Java를 못 쓰면 null. */
function javaStrictDecode(path: string, which: "cp949" | "shiftJis"): string | null {
    if (!Java.available) return null;
    let result: string | null = null;
    Java.performNow(() => {
        const Charset = Java.use("java.nio.charset.Charset");
        if (charsets === null) {
            charsets = { cp949: pickCharset(Charset, CP949_CANDIDATES), shiftJis: pickCharset(Charset, SHIFT_JIS_CANDIDATES) };
            log({ t: "text-charsets", cp949: charsets.cp949, shiftJis: charsets.shiftJis });
        }
        const name = charsets[which];
        if (name === null) return;
        const CodingErrorAction = Java.use("java.nio.charset.CodingErrorAction");
        const bytes = Java.use("java.nio.file.Files").readAllBytes(Java.use("java.io.File").$new(path).toPath());
        const decoder = Charset.forName(name).newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT.value)
            .onUnmappableCharacter(CodingErrorAction.REPORT.value);
        try {
            result = `${decoder.decode(Java.use("java.nio.ByteBuffer").wrap(bytes)).toString()}`;
        } catch (_) {
            // CharacterCodingException: 이 인코딩이 아니다
        }
    });
    return result;
}

function safeLegacy(path: string, which: "cp949" | "shiftJis"): string | null {
    try {
        return javaStrictDecode(path, which);
    } catch (e) {
        log({ t: "text-legacy-error", path, which, error: `${e}` });
        return null;
    }
}

export function readUserTextDetailed(path: string): DecodedText {
    const bytes = new Uint8Array(File.readAllBytes(path));
    const decoded = decodeTextBytes(bytes, {
        cp949: () => safeLegacy(path, "cp949"),
        shiftJis: () => safeLegacy(path, "shiftJis")
    });
    if (isLegacyEncoding(decoded.encoding)) log({ t: "text-encoding", path, encoding: decoded.encoding });
    return decoded;
}

/** 사용자 텍스트 파일을 문자열로. BOM은 떼고 돌려준다. 파일을 못 열면 예외(File.readAllText와 같다). */
export function readUserText(path: string): string {
    return readUserTextDetailed(path).text;
}
