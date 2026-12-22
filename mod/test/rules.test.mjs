// 순수 규칙 오프라인 검사 (PC LogicTests 대응): textDecode / recordArchive / tag/refreshRules / battle/apRule / saveCleanRules / saveSelectionRules / bms parser / hiddenUnlockText.
// 실행: tools/frida/mod 에서 `node test/rules.test.mjs [곡 폴더 사본]` (node 22.6+ 타입 제거 필요, 24는 기본).
// 곡 폴더 사본을 주면 그 안의 .txt/.bms가 예전(UTF-8 고정)과 같게 읽히는지도 본다.
// 레거시 해석 기준값은 fixtures의 python cp949(UHC)·cp932 엄격 모드 값(= 기기 Java x-windows-949·windows-31j). node의 euc-kr은 UHC가 없다.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// 소스는 빌드용으로 "./x.js"를 import한다. node가 .ts를 바로 읽을 때는 그 자리의 .ts로 잇는다(Frida에 기대지 않는 모듈만).
registerHooks({
    resolve(specifier, context, next) {
        if (specifier.endsWith(".js") && context.parentURL?.endsWith(".ts")) {
            const ts = new URL(specifier.replace(/\.js$/, ".ts"), context.parentURL);
            if (existsSync(ts)) return next(ts.href, context);
        }
        return next(specifier, context);
    }
});

const src = fileURLToPath(new URL("../src", import.meta.url));
const dir = new URL(".", import.meta.url);
const td = await import(pathToFileURL(join(src, "hwa", "textDecode.ts")).href);
const ra = await import(pathToFileURL(join(src, "recordArchive.ts")).href);
const rr = await import(pathToFileURL(join(src, "tag", "refreshRules.ts")).href);
const ap = await import(pathToFileURL(join(src, "battle", "apRule.ts")).href);
const sc = await import(pathToFileURL(join(src, "saveCleanRules.ts")).href);
const ss = await import(pathToFileURL(join(src, "saveSelectionRules.ts")).href);
const bp = await import(pathToFileURL(join(src, "bms", "parser.ts")).href);
const hu = await import(pathToFileURL(join(src, "hiddenUnlockText.ts")).href);
const ar = await import(pathToFileURL(join(src, "hwa", "assistantRules.ts")).href);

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

// 비서 앱 동기화 규칙
{
    const st = (size, mtime) => ({ size, mtime });
    eq(ar.needsCopy(st(10, 500), null, undefined), true, "sync: 새 파일은 복사");
    eq(ar.needsCopy(st(10, 500), st(9, 900), st(9, 400)), true, "sync: 크기가 다르면 복사");
    eq(ar.needsCopy(st(10, 500), st(10, 900), st(10, 500)), false, "sync: 기록과 같으면 건너뜀");
    eq(ar.needsCopy(st(10, 600), st(10, 900), st(10, 500)), true, "sync: 같은 크기로 고친 파일은 복사");
    eq(ar.needsCopy(st(10, 400), st(10, 900), st(10, 500)), true, "sync: 더 옛날 시각의 파일로 바꿔도 복사");
    eq(ar.needsCopy(st(10, 500), st(10, 900), undefined), false, "sync: 기록 없고 복사 뒤 안 바뀌었으면 건너뜀");
    eq(ar.needsCopy(st(10, 950), st(10, 900), undefined), true, "sync: 기록 없어도 복사 뒤에 바뀌었으면 복사");
    eq(ar.needsCopy(st(10, 0), st(10, 900), st(10, 500)), false, "sync: 원본 시각을 모르면 크기만 비교");

    const record = new Map([["old.bms", st(3, 30)], ["info.txt", st(1, 10)], ["sub/a.wav", st(2, 20)]]);
    const text = ar.formatSyncRecord(record);
    eq(ar.formatSyncRecord(ar.parseSyncRecord(text)), text, "sync: 기록 왕복");
    eq(ar.formatSyncRecord(new Map([...record].reverse())), text, "sync: 기록은 순서와 무관하게 같은 글");
    eq(ar.staleFiles(record, new Set(["info.txt", "new.bms", "sub/a.wav"])).join(), "old.bms", "sync: 이름 바꾼 옛 파일만 지움");
    eq(ar.staleFiles(record, new Set(["Info.txt", "OLD.bms", "sub/A.wav"])).length, 0, "sync: 대소문자만 바뀐 이름은 같은 파일이라 안 지움");
    eq(ar.staleFiles(null, new Set()).length, 0, "sync: 기록이 없으면 아무것도 안 지움");
    for (const bad of ["", "  \n", "{", "[]", "null", '{"files":[]}', '{"v":1}']) eq(ar.parseSyncRecord(bad), null, `sync: 깨진 기록 ${JSON.stringify(bad)}`);
    eq(ar.parseSyncRecord('{"files":{"a":[1,2],"b":["x",2],"c":3}}').size, 1, "sync: 잘못된 항목만 버림");
    eq(ar.canRemoveMissingSongs(0), false, "sync: 빈 목록이면 곡을 지우지 않음");
    eq(ar.canRemoveMissingSongs(1), true, "sync: 목록이 있으면 사라진 곡을 정리");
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

// saveSelectionRules (PC SaveSelectionRules)
{
    const T = 1999, K = ss.TAG_INDEX_KEY, A = ss.ALBUM_UID_KEY, M = ss.MUSIC_UID_KEY;
    const mod = { [K]: "1999", [A]: "1999-0", [M]: "1999-15" };
    const van = { [K]: "3", [A]: "music_package_12", [M]: "12-4" };
    eq(ss.anyPointsToModContent(mod, T), true, "mod selection");
    eq(ss.pointsToModContent(K, "1999", T), true, "custom tag index");
    eq(ss.pointsToModContent(K, " 1999 ", T), true, "custom tag index trimmed");
    eq(ss.pointsToModContent(K, "19990", T), false, "other tag index");
    eq(ss.pointsToModContent(K, "0", T), false, "vanilla tag index");
    eq(ss.pointsToModContent(A, "1999-0", T), true, "virtual album");
    eq(ss.pointsToModContent(M, "1999-15", T), true, "virtual song");
    eq(ss.pointsToModContent(M, "12-4", T), false, "real song");
    eq(ss.pointsToModContent(M, null, T), false, "unread value");
    eq(ss.pointsToModContent("Other", "1999-1", T), false, "unknown key");
    eq(ss.anyPointsToModContent({ [K]: "0", [A]: "music_package_0", [M]: "1999-2" }, T), true, "one mod value is enough");
    eq(ss.anyPointsToModContent(van, T), false, "all vanilla");
    eq(ss.isCompleteVanilla(van, T), true, "complete vanilla");
    eq(ss.isCompleteVanilla({ [K]: "3", [A]: "music_package_12" }, T), false, "missing key is not complete");
    eq(ss.isCompleteVanilla({ ...van, [M]: "" }, T), false, "empty value is not complete");
    eq(ss.replacementFor(M, null, T), "0-0", "default song");
    eq(ss.replacementFor(A, null, T), "music_package_0", "default album");
    eq(ss.replacementFor(K, null, T), "1", "default tag is ALL (0 is favorites on this build)");
    eq(ss.replacementFor(M, van, T), "12-4", "last vanilla song");
    eq(ss.replacementFor(M, { [M]: "1999-3" }, T), "0-0", "remembered mod value is not used");
}

// bms/parser (PC c83a301: 36진·3자리 BPM 별칭, 고정 BPM 빠른 경로, 경고)
{
    const near = (a, b, msg) => eq(Math.abs(a - b) < 1e-9, true, `${msg} (${a} vs ${b})`);
    const chart = (lines) => bp.parseBms(lines.join("\n"), "t.bms");
    let c = chart(["#BPM 120", "#BPM01 240", "#00108:01", "#00213:01"]);
    eq(c.hasVariableBpm, true, "hex alias changes bpm");
    near(c.notes[0].time, 3, "2 s at 120 then 1 s at 240");
    c = chart(["#BPM 120", "#BPMZZ 240", "#00108:ZZ", "#00213:01"]);
    eq(c.bpmDefinitions.get("ZZ"), 240, "base36 alias declared");
    near(c.notes[0].time, 3, "base36 alias applied (was ignored before)");
    c = chart(["#BPM 120", "#BPMzz:240", "#00108:zz", "#00213:01"]);
    near(c.notes[0].time, 3, "lower-case alias with colon");
    c = chart(["#BPM 120", "#BPM001 240", "#00108:001", "#00213:01"]);
    eq(c.bpmDefinitions.get("001"), 240, "3-char alias declared");
    near(c.notes[0].time, 3, "3-char alias applied");
    c = chart(["#BPM 120", "#BPM001 240", "#00108:001000", "#00213:01"]);
    near(c.notes[0].time, 3, "length-6 line read as 3-char cells when the first cell is a 3-char alias");
    eq(bp.bpmCellWidth("000001", new Map([["001", 240]])), 2, "length-6 line with unknown first cell stays 2-char (PC rule)");
    eq(bp.bpmCellWidth("00100", new Map([["001", 240]])), 2, "length not multiple of 3");
    eq(bp.bpmCellWidth("001", new Map([["01", 240]])), 2, "no 3-char alias declared");
    c = chart(["#BPM 120", "#BPMCMD 150", "#00213:01"]);
    eq(c.bpmDefinitions.size, 0, "#BPMCMD is not an alias");
    eq(c.metadata.get("BPMCMD"), "150", "#BPMCMD stays metadata");
    c = chart(["#BPM 120", "#BPM02 0", "#00108:02", "#00213:01"]);
    eq(c.bpmDefinitions.has("02"), false, "zero alias dropped");
    eq(c.warnings.some(w => w.includes("0 이하인 #BPMxx")), true, "zero alias warned");
    eq(c.warnings.some(w => w.includes("선언되지 않은 BPM 별칭") && w.includes("02")), true, "undefined alias warned");
    near(c.notes[0].time, 4, "dropped alias keeps 120");
    c = chart(["#BPM -5", "#00213:01"]);
    eq(c.defaultBpm, 120, "negative header ignored");
    eq(c.warnings.some(w => w.includes("0 이하인 #BPM 줄")), true, "negative header warned");
    c = chart(["#BPM 150", "#BPM01 150", "#00108:01", "#00313:0001"]);
    eq(c.hasVariableBpm, false, "same-value alias is not a bpm change");
    near(c.notes[0].time, 3.5 * 240 / 150, "constant formula tick * 240 / bpm");
    c = chart(["#BPM 120", "#00102:0.75", "#00213:01"]);
    eq(c.warnings.some(w => w.includes("채널 02")), true, "measure length line warned");
    near(c.notes[0].time, 4, "measure length ignored (4/4)");
    eq(bp.constantBpmOf([]), 120, "no changes → 120");
    eq(chart(["#BPM 120", "#WAVETABLE x", "#WAV01 a.wav", "#00113:01000100"]).notes.map(n => `${n.rawValue}@${n.time}`).join(), "01@2,01@3", "#WAVETABLE is not a WAV id (cell width stays 2)");
    eq(chart(["#BPM 120", "#WAV001 a.wav", "#00113:001000001000"]).notes.map(n => `${n.rawValue}@${n.time}`).join(), "001@2,001@3", "3-char WAV ids still use width 3");
}

// hiddenUnlockText (PC HiddenUnlockTextTests와 같은 입력: 게임 hideMusic에 실제로 나온 조합)
eq(hu.describeHiddenUnlock(3, 3), "히든 해금: Master 버튼 여러 번 연타", "multi click on master");
eq(hu.describeHiddenUnlock(1, 2), "히든 해금: Hard 버튼 길게 누르기", "long press on hard");
eq(hu.describeHiddenUnlock(1, -1), "히든 해금: 길게 누르기 (난이도 버튼 아님)", "non-difficulty target");
eq(hu.describeHiddenUnlock(4, 3), "히든 해금: 특수 조건 (곡마다 다름)", "other does not invent details");
eq(hu.describeHiddenUnlock(4, -1), "히든 해금: 특수 조건 (곡마다 다름)", "other without button");
eq(hu.describeHiddenUnlock(2, 3), "히든 해금: 난이도 전환 조작 (Master 버튼)", "difficulty switch names the button");
eq(hu.describeHiddenUnlock(0, 3), null, "none shows nothing");
eq(hu.describeHiddenUnlock(9, 3), "히든 해금: 알 수 없는 방식 (invokeType=9)", "unknown invoke type still shows");
for (const it of [1, 2, 3, 4]) for (const d of [-1, 2, 3]) eq(hu.describeHiddenUnlock(it, d)?.startsWith("히든 해금: "), true, `combination ${it}/${d}`);
eq(hu.describeButton(1), "Easy", "button 1");
eq(hu.describeButton(5), "5번 난이도", "button 5");
eq(hu.describeButton(0), null, "button 0");
eq(hu.isGuideCandidate("41-5"), true, "official song");
eq(hu.isGuideCandidate("1999-3"), false, "virtual song");
eq(hu.isGuideCandidate(null), false, "no uid");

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
