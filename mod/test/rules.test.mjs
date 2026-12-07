// 순수 규칙 오프라인 검사 (PC LogicTests 대응): textDecode / recordArchive / tag/refreshRules / battle/apRule / saveCleanRules.
// 실행: tools/frida/mod 에서 `node test/rules.test.mjs [곡 폴더 사본]` (node 22.6+ 타입 제거 필요, 24는 기본).
// 곡 폴더 사본을 주면 그 안의 .txt/.bms가 예전(UTF-8 고정)과 같게 읽히는지도 본다.
// 레거시 해석 기준값은 fixtures의 python cp949(UHC)·cp932 엄격 모드 값(= 기기 Java x-windows-949·windows-31j). node의 euc-kr은 UHC가 없다.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const src = fileURLToPath(new URL("../src", import.meta.url));
const dir = new URL(".", import.meta.url);
const td = await import(pathToFileURL(join(src, "hwa", "textDecode.ts")).href);
const ra = await import(pathToFileURL(join(src, "recordArchive.ts")).href);
const rr = await import(pathToFileURL(join(src, "tag", "refreshRules.ts")).href);
const ap = await import(pathToFileURL(join(src, "battle", "apRule.ts")).href);
const sc = await import(pathToFileURL(join(src, "saveCleanRules.ts")).href);

let fails = 0, passes = 0;
function eq(a, b, msg) {
    if (a === b) { passes++; return; }
    fails++;
    console.log(`FAIL ${msg}\n  expected ${JSON.stringify(b)}\n  actual   ${JSON.stringify(a)}`);
}
function legacy(bytes) {
    const strict = (label) => () => { try { return new TextDecoder(label, { fatal: true }).decode(bytes); } catch { return null; } };
    return { cp949: strict("euc-kr"), shiftJis: strict("shift_jis") };
}
const decode = (bytes) => td.decodeTextBytes(bytes, legacy(bytes));

const fx = JSON.parse(readFileSync(new URL("textDecode.fixtures.json", dir), "utf8"));
const expectEnc = {
    cp949_manifest: "cp949", sjis_0: "shift_jis", sjis_1: "shift_jis", sjis_2: "shift_jis", cp949_hanja: "cp949", cp949_uhc: "cp949",
    utf16le: "utf-16le", utf16be: "utf-16be", utf8bom: "utf-8-bom", utf8: "utf-8"
};
const fromFixture = (f) => ({ cp949: () => f.cp949, shiftJis: () => f.sjis });
for (const [name, f] of Object.entries(fx)) {
    if (name === "invalid") continue;
    const r = td.decodeTextBytes(Uint8Array.from(f.bytes), fromFixture(f));
    eq(r.text, f.text, `${name} text`);
    eq(r.encoding, expectEnc[name], `${name} encoding`);
}

// 잘린 선행 바이트 → 셋 다 실패 → lossy
{
    const r = td.decodeTextBytes(Uint8Array.from(fx.invalid.bytes), fromFixture(fx.invalid));
    eq(r.encoding, "utf-8-lossy", "invalid → lossy");
    eq(r.text.startsWith("AB"), true, "lossy keeps prefix");
    eq(td.isLegacyEncoding(r.encoding), true, "lossy is legacy");
}
eq(decode(new Uint8Array(0)).encoding, "empty", "empty");
eq(decode(new TextEncoder().encode("#TITLE abc")).text, "#TITLE abc", "ascii");
eq(td.isLegacyEncoding("utf-8"), false, "utf-8 not legacy");

// 엄격한 UTF-8: 과잉 길이·서로게이트·범위 초과·끊김은 null
for (const [bad, why] of [[[0xC0, 0x80], "overlong C0"], [[0xC1, 0xBF], "overlong C1"], [[0xE0, 0x80, 0x80], "overlong E0"],
    [[0xED, 0xA0, 0x80], "surrogate"], [[0xF4, 0x90, 0x80, 0x80], "> U+10FFFF"], [[0xF5, 0x80, 0x80, 0x80], "F5"],
    [[0xE3, 0x81], "truncated"], [[0x80], "lone continuation"], [[0xF0, 0x8F, 0xBF, 0xBF], "overlong F0"]]) {
    eq(td.decodeUtf8(Uint8Array.from(bad), 0, true), null, `strict rejects ${why}`);
}
// 경계값은 통과
for (const cp of [0x7F, 0x80, 0x7FF, 0x800, 0xD7FF, 0xE000, 0xFFFF, 0x10000, 0x10FFFF]) {
    const s = String.fromCodePoint(cp);
    eq(td.decodeUtf8(new TextEncoder().encode(s), 0, true), s, `strict accepts U+${cp.toString(16)}`);
}
// 무작위 유효 UTF-8 왕복 + lossy가 node와 같은 길이 규칙인지(유효 입력에선 동일)
let seed = 12345;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
for (let t = 0; t < 300; t++) {
    let s = "";
    const len = Math.floor(rnd() * 400);
    for (let i = 0; i < len; i++) {
        const k = rnd();
        let cp = k < 0.5 ? Math.floor(rnd() * 0x80) : k < 0.8 ? 0xAC00 + Math.floor(rnd() * 11172) : k < 0.95 ? 0x3040 + Math.floor(rnd() * 0x60) : 0x1F600 + Math.floor(rnd() * 0x40);
        s += String.fromCodePoint(cp);
    }
    const b = new TextEncoder().encode(s);
    eq(td.decodeUtf8(b, 0, true), s, `roundtrip #${t}`);
}
// 큰 파일(청크 경계) 왕복
{
    const big = "가나다라#WAV01 a.wav\r\n".repeat(20000);
    const b = new TextEncoder().encode(big);
    const t0 = performance.now();
    eq(td.decodeUtf8(b, 0, true), big, "big roundtrip");
    console.log(`big utf-8 ${b.length} B decode ${(performance.now() - t0).toFixed(1)} ms (node)`);
}

// recordArchive
eq(ra.archivePathFor("record", "neon_2", "ab12cd34ef56ab78"), "record/archive/neon_2.ab12cd34ef56ab78.json", "archive path");
eq(ra.archivePathFor("record", "neon_2", ""), null, "archive path empty fp");
eq(ra.archivePathFor("record", "neon_2", null), null, "archive path null fp");
eq(ra.archivePathFor("record", "neon_2", " a/b:c "), "record/archive/neon_2.a_b_c.json", "archive path sanitizes");
eq(ra.shouldArchive("aaaa", "bbbb"), true, "archive differ");
eq(ra.shouldArchive("aaaa", "AAAA"), false, "archive same (case)");
eq(ra.shouldArchive("", "bbbb"), false, "archive old empty");
eq(ra.shouldArchive("aaaa", null), false, "archive new null");

// refreshRules (PC TagRefreshRulesTests 대응)
eq(rr.shouldSkipTagRefresh(1999, null, 1999), true, "refresh custom tag skipped");
eq(rr.shouldSkipTagRefresh(1999, 0, 1999), true, "refresh custom tag skipped even if current ALL");
eq(rr.shouldSkipTagRefresh(-1, 0, 1999), false, "refresh -1 on ALL runs (was the 0-song bug)");
eq(rr.shouldSkipTagRefresh(-1, 3, 1999), false, "refresh -1 on other tag runs");
eq(rr.shouldSkipTagRefresh(-1, 1999, 1999), true, "refresh -1 on custom tag skipped");
eq(rr.shouldSkipTagRefresh(-1, null, 1999), true, "refresh -1 unknown current skipped (safe)");
eq(rr.shouldSkipTagRefresh(0, null, 1999), false, "refresh explicit ALL runs");
eq(rr.shouldSkipTagRefresh(5, 1999, 1999), false, "refresh explicit other tag runs");

// apRule (PC AccuracyMath.IsAllPerfect)
eq(ap.isAllPerfectResult(true, 0, 0, 0, 1), true, "AP real");
eq(ap.isAllPerfectResult(true, 0, 0, 0, 0.999995), true, "AP float tolerance");
eq(ap.isAllPerfectResult(true, 0, 0, 0, 0), false, "AP no-input play (2026-12-07 device)");
eq(ap.isAllPerfectResult(true, 0, 0, 1, 1), false, "AP cool breaks");
eq(ap.isAllPerfectResult(true, 1, 0, 0, 1), false, "AP great breaks");
eq(ap.isAllPerfectResult(false, 0, 0, 0, 1), false, "AP needs FC");
eq(ap.isAllPerfectResult(true, 0, 0, 0, NaN), false, "AP NaN accuracy");

// saveCleanRules (PC DataManagerSavePatch / CustomContentIds.IsVirtualContent)
eq(sc.isVirtualContentId("1999-3"), true, "virtual song uid");
eq(sc.isVirtualContentId("1999-0"), true, "virtual album uid");
eq(sc.isVirtualContentId("1998-2"), true, "old virtual prefix");
eq(sc.isVirtualContentId("x_1999-3"), true, "field key containing virtual uid");
eq(sc.isVirtualContentId("41-5"), false, "real song uid");
eq(sc.isVirtualContentId("0-0"), false, "fallback host uid");
eq(sc.isVirtualContentId(""), false, "empty");
eq(sc.isVirtualContentId(null), false, "null");
eq(sc.shouldCleanOnSave(0, null), true, "session first save cleans old pollution");
eq(sc.shouldCleanOnSave(0, 0), false, "no custom battle since");
eq(sc.shouldCleanOnSave(1, 0), true, "new custom battle");
eq(sc.shouldCleanOnSave(1, 1), false, "same battle already cleaned");
eq(sc.ACHIEVEMENT_STRING_LISTS.includes("full_combo_music"), true, "PC list keys ported");
eq(sc.ACCOUNT_DATA_LISTS.length + sc.ACCOUNT_STRING_LISTS.length, 9, "PC account keys ported");

// 기기 곡 폴더 사본이 있으면: 모든 .txt/.bms가 예전(UTF-8 고정)과 같게 읽히는지
const songs = process.argv[2];
if (songs) {
    let n = 0;
    const walk = (p) => {
        for (const e of readdirSync(p)) {
            const f = join(p, e);
            if (statSync(f).isDirectory()) { walk(f); continue; }
            if (!/\.(txt|bms|bme|bml)$/i.test(e)) continue;
            const bytes = readFileSync(f);
            const r = decode(new Uint8Array(bytes));
            n++;
            const old = bytes.toString("utf8").replace(/^﻿/, "");
            if (r.encoding === "utf-8" || r.encoding === "utf-8-bom") eq(r.text, old, `same as before: ${f}`);
            else console.log(`legacy ${r.encoding}: ${f}`);
        }
    };
    walk(songs);
    console.log(`song files checked: ${n}`);
}

console.log(`${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
