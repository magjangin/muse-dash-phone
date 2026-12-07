// 채보가 바뀐 기록 슬롯의 옛 기록을 채보 지문별로 보관하는 규칙 (PC 모드 Core/RecordArchive.cs 이식).
//
// 왜 필요한가: 기록 파일(record/<곡 폴더>_<난이도>.json)은 슬롯마다 하나라서, 곡 폴더의 BMS를 갈아끼우고 한 판 하면
// 새 채보의 기록이 옛 기록을 덮는다. 예전에는 처음 덮을 때의 원본만 .bak으로 남아서 A → B → C로 바꾸면 B의 최고 기록이
// 사라졌고, A로 되돌려도 A의 기록이 돌아오지 않았다(지문이 달라 새 채보 취급).
//
// 그래서 덮기 직전 파일의 지문이 새 기록의 지문과 다르면 그 파일을 record/archive/<파일 이름>.<지문>.json 으로 복사해 두고,
// 읽을 때 본 파일이 지금 채보의 것이 아니면 지금 지문의 보관본을 찾는다. 같은 지문은 한 파일만 두고 나중 것이 덮는다
// (그 지문의 최신 기록은 본 파일에서 내려온 것이므로).
//
// 게임·Frida에 의존하지 않는다(node로 검사 가능).

export const ARCHIVE_FOLDER = "archive";

const INVALID_FILE_CHARS = /[\\/:*?"<>|\u0000-\u001f]/g;

function sanitizeFingerprint(fingerprint: string): string {
    return fingerprint.trim().replace(INVALID_FILE_CHARS, "_");
}

/**
 * 기록 폴더·슬롯 키·지문으로 보관본 경로를 만든다. 지문이 비었으면(지문 없는 옛 기록) null.
 * 예: record + neon_2 + android-970-ab12cd34 → record/archive/neon_2.android-970-ab12cd34.json
 */
export function archivePathFor(recordDir: string, key: string, fingerprint: string | null | undefined): string | null {
    if (!recordDir || !key || !fingerprint || !fingerprint.trim()) return null;
    return `${recordDir}/${ARCHIVE_FOLDER}/${key}.${sanitizeFingerprint(fingerprint)}.json`;
}

/**
 * 덮을 파일을 보관해야 하는지. 두 지문이 모두 있고 서로 다를 때만 참이다.
 * 지문 없는 옛 기록(빈 값)은 기존 .bak 백업이 맡는다.
 */
export function shouldArchive(existingFingerprint: string | null | undefined, newFingerprint: string | null | undefined): boolean {
    if (!existingFingerprint || !existingFingerprint.trim() || !newFingerprint || !newFingerprint.trim()) return false;
    return existingFingerprint.trim().toLowerCase() !== newFingerprint.trim().toLowerCase();
}
