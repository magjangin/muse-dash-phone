// 비서 앱 곡 동기화의 순수 규칙 (assistant.ts가 쓴다). Frida에 기대지 않아 test/rules.test.mjs로 검사한다.
// 마지막으로 복사한 원본의 크기·수정 시각을 곡 폴더의 .from_assistant 에 적어 두고 다음 부팅 때 비교한다.
// Android/data는 기기에 따라 setLastModified가 안 먹을 수 있어, 복사본의 수정 시각을 원본에 맞추는 방식은 쓰지 않는다.

export interface FileStat { size: number; mtime: number; }   // mtime: ms, 0 = 모름

export interface RemoteFile extends FileStat { path: string; }   // path: hwa/ 기준 상대 경로

/** 곡 폴더 안 상대 경로 → 마지막으로 복사한 원본의 크기·수정 시각 */
export type SyncRecord = Map<string, FileStat>;

/** 표시 파일 내용을 읽는다. 옛 버전이 만든 빈 표시 파일이거나 깨졌으면 null(기록 없음). */
export function parseSyncRecord(text: string): SyncRecord | null {
    if (text.trim() === "") return null;
    try {
        const files = JSON.parse(text)?.files;
        if (files === null || typeof files !== "object" || Array.isArray(files)) return null;
        const record: SyncRecord = new Map();
        for (const [name, value] of Object.entries(files)) {
            if (!Array.isArray(value) || !Number.isFinite(value[0]) || !Number.isFinite(value[1])) continue;
            record.set(name, { size: value[0], mtime: value[1] });
        }
        return record;
    } catch (_) {
        return null;
    }
}

export function formatSyncRecord(record: SyncRecord): string {
    const files: Record<string, [number, number]> = {};
    for (const name of [...record.keys()].sort()) {
        const { size, mtime } = record.get(name)!;
        files[name] = [size, mtime];
    }
    return JSON.stringify({ v: 1, files });
}

/**
 * 원본을 다시 복사해야 하는지. 크기가 같아도 원본 수정 시각이 기록과 다르면 복사한다.
 * 기록이 없으면(옛 버전이 복사한 파일) 복사한 뒤에 원본이 바뀐 경우만 복사해, 업데이트 직후 전곡을 다시 받지 않게 한다.
 */
export function needsCopy(remote: FileStat, local: FileStat | null, recorded: FileStat | undefined): boolean {
    if (local === null || local.size !== remote.size) return true;
    if (remote.mtime <= 0) return false;
    if (recorded !== undefined && recorded.mtime > 0) return recorded.mtime !== remote.mtime || recorded.size !== remote.size;
    return local.mtime > 0 && remote.mtime > local.mtime;
}

/**
 * 우리가 복사했다고 적어 둔 파일 중 원본 목록에서 사라진 것. 사용자가 직접 넣은 파일은 기록에 없어 건드리지 않는다.
 * 안드로이드 공용 저장소는 대소문자를 구분하지 않아 Music.ogg와 music.ogg가 같은 파일이다 → 대소문자만 바뀐 이름은 지우지 않는다.
 */
export function staleFiles(record: SyncRecord | null, remoteNames: ReadonlySet<string>): string[] {
    if (record === null) return [];
    const kept = new Set([...remoteNames].map(name => name.toLowerCase()));
    return [...record.keys()].filter(name => !kept.has(name.toLowerCase())).sort();
}

/**
 * 사라진 곡 폴더를 지워도 되는지. 비서 앱은 /MuseDash/hwa를 못 읽을 때도(권한 해제 등) 오류 대신 빈 목록을 주므로,
 * 목록이 비었으면 곡을 모두 지운 것인지 알 수 없다 → 지우지 않는다.
 */
export function canRemoveMissingSongs(remoteCount: number): boolean {
    return remoteCount > 0;
}
