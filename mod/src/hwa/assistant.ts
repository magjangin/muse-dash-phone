// 뮤즈대시 모드 비서 앱(com.hwa.musedash.assistant)이 받은 곡을 앱 전용 폴더(HWA_DIR)로 가져온다.
// Android 11+에서 게임은 공용 /MuseDash/hwa 안의 남이 만든 파일(.bms/.txt/.ogg)을 못 읽고,
// 비서 앱은 게임의 Android/data 에 못 쓴다. 그래서 비서 앱이 읽기 전용 ContentProvider(SongProvider)를 열고
// 게임에만 URI 읽기 권한을 주며, 여기서 Java로 그 목록을 받아 크기가 다른 파일만 복사한다.
import Java from "frida-java-bridge";
import { MOD_DIR, log } from "../log.js";
import { fileExists, listDir, regularFileSize, safeFileName } from "../native.js";

const AUTHORITY = "content://com.hwa.musedash.assistant.songs";
const MARKER = ".from_assistant";

interface RemoteFile { path: string; size: number; }

function fileUri(path: string): string {
    return `${AUTHORITY}/file/${path.split("/").map(encodeURIComponent).join("/")}`;
}

function isSafeRelativePath(path: string): boolean {
    if (!path || path.startsWith("/") || path.startsWith("\\")) return false;
    const segments = path.split("/");
    return !segments.some(s => s === "" || s === "." || s === "..");
}

export function pullFromAssistant(destRoot: string): void {
    if (!Java.available) {
        log({ t: "assistant-sync-skip", reason: "java unavailable" });
        return;
    }
    const started = Date.now();
    log({ t: "assistant-sync-start" });
    Java.performNow(() => {
        const app = Java.use("android.app.ActivityThread").currentApplication();
        if (app === null) {
            log({ t: "assistant-sync-skip", reason: "no application" });
            return;
        }
        const resolver = app.getContentResolver();
        const Uri = Java.use("android.net.Uri");
        const JFile = Java.use("java.io.File");
        const FileOutputStream = Java.use("java.io.FileOutputStream");

        processRecordResets(resolver, Uri, JFile);

        let cursor;
        try {
            cursor = resolver.query(Uri.parse(`${AUTHORITY}/list`), null, null, null, null);
        } catch (e) {
            log({ t: "assistant-sync-skip", reason: `${e}` });
            return;
        }
        if (cursor === null) {
            log({ t: "assistant-sync-skip", reason: "provider not found" });
            return;
        }
        const listed = Date.now();
        const remote: RemoteFile[] = [];
        const folders = new Set<string>();
        try {
            const pathCol = cursor.getColumnIndexOrThrow("path");
            const sizeCol = cursor.getColumnIndexOrThrow("size");
            while (cursor.moveToNext()) {
                const rel = cursor.getString(pathCol) as string;
                if (!isSafeRelativePath(rel)) {
                    log({ t: "assistant-sync-skip-path", path: rel });
                    continue;
                }
                const slash = rel.indexOf("/");
                if (slash > 0) folders.add(rel.slice(0, slash));
                remote.push({ path: rel, size: Number(cursor.getLong(sizeCol)) });
            }
        } finally {
            cursor.close();
        }

        // 64KB 버퍼와 FileUtils는 실제로 복사할 파일이 있을 때만 지연 준비한다 (변경 0건 부팅 시 JNI 왕복 0회).
        let buffer: any = null;
        let fileUtils: any = null;
        let fileUtilsChecked = false;
        const createdDirs = new Set<string>();
        let copied = 0;
        let failed = 0;
        const read = Date.now();

        for (const f of remote) {
            const destPath = `${destRoot}/${f.path}`;
            if (regularFileSize(destPath) === f.size) continue;
            const local = JFile.$new(destPath);
            try {
                const parent = local.getParentFile();
                if (parent) {
                    const parentPath = parent.getPath() as string;
                    if (!createdDirs.has(parentPath)) {
                        parent.mkdirs();
                        createdDirs.add(parentPath);
                    }
                }
                const input = resolver.openInputStream(Uri.parse(fileUri(f.path)));
                if (input === null) throw new Error("openInputStream returned null");
                try {
                    const output = FileOutputStream.$new(local, false);
                    try {
                        if (!fileUtilsChecked) {
                            fileUtilsChecked = true;
                            try {
                                const fu = Java.use("android.os.FileUtils");
                                if (fu.copy) fileUtils = fu;
                            } catch (_) { /* API < 29 */ }
                        }
                        if (fileUtils) {
                            fileUtils.copy(input, output);
                        } else {
                            if (buffer === null) {
                                const Byte = Java.use("java.lang.Byte");
                                buffer = Java.use("java.lang.reflect.Array").newInstance(Byte.TYPE.value, 65536);
                            }
                            for (;;) {
                                const n = input.read(buffer);
                                if (n <= 0) break;
                                output.write(buffer, 0, n);
                            }
                        }
                    } finally {
                        output.close();
                    }
                } finally {
                    input.close();
                }
                copied++;
            } catch (e) {
                failed++;
                try { if (local.exists()) local.delete(); } catch (_) { /* 무시 */ }
                log({ t: "assistant-sync-error", path: f.path, error: `${e}` });
            }
        }

        for (const folder of folders) {
            const folderPath = `${destRoot}/${folder}`;
            const markerPath = `${folderPath}/${MARKER}`;
            if (fileExists(markerPath) || !fileExists(folderPath)) continue;
            try {
                JFile.$new(markerPath).createNewFile();
            } catch (e) {
                log({ t: "assistant-marker-error", folder, error: `${e}` });
            }
        }

        let removed = 0;
        for (const entry of listDir(destRoot)) {
            if (!entry.isDir || folders.has(entry.name)) continue;
            if (!fileExists(`${destRoot}/${entry.name}/${MARKER}`)) continue;
            deleteRecursive(JFile.$new(`${destRoot}/${entry.name}`));
            removed++;
        }
        log({
            t: "assistant-sync", songs: folders.size, files: remote.length, copied, failed, removed,
            ms: Date.now() - started, queryMs: listed - started, listMs: read - listed
        });
    });
}

function deleteRecursive(f: Java.Wrapper): void {
    if (f.isDirectory()) {
        const children = f.listFiles();
        if (children !== null) {
            for (const child of children) deleteRecursive(child);
        }
    }
    f.delete();
}

function processRecordResets(resolver: Java.Wrapper, Uri: Java.Wrapper, JFile: Java.Wrapper): void {
    let resetCursor;
    try {
        resetCursor = resolver.query(Uri.parse(`${AUTHORITY}/record_resets`), null, null, null, null);
    } catch (e) {
        return;
    }
    if (resetCursor === null) return;

    const targets: string[] = [];
    try {
        const targetCol = resetCursor.getColumnIndexOrThrow("target");
        while (resetCursor.moveToNext()) {
            const t = resetCursor.getString(targetCol);
            if (t) targets.push(t);
        }
    } catch (e) {
        log({ t: "record-reset-read-error", error: `${e}` });
    } finally {
        resetCursor.close();
    }

    if (targets.length === 0) return;

    const recordDir = JFile.$new(`${MOD_DIR}/record`);
    if (!recordDir.exists() || !recordDir.isDirectory()) {
        ackRecordResets(resolver, Uri);
        return;
    }

    const isAll = targets.includes("ALL");
    const prefixes = targets.filter(t => t !== "ALL").map(t => `${safeFileName(t)}_`);
    // 채보별 보관본(record/archive/<슬롯>.<지문>.json, records.ts)도 같이 지운다. 남기면 초기화한 곡의 옛 기록이
    // 그 채보로 다시 플레이할 때 되살아난다.
    let deletedCount = deleteRecordFiles(recordDir, isAll, prefixes);
    const archiveDir = JFile.$new(`${MOD_DIR}/record/archive`);
    if (archiveDir.exists() && archiveDir.isDirectory()) deletedCount += deleteRecordFiles(archiveDir, isAll, prefixes);

    ackRecordResets(resolver, Uri);
    log({ t: "record-resets-completed", targets, isAll, deleted: deletedCount });
}

function deleteRecordFiles(dir: Java.Wrapper, isAll: boolean, prefixes: string[]): number {
    const files = dir.listFiles();
    if (files === null) return 0;
    let deleted = 0;
    for (const file of files) {
        if (!file.isFile()) continue;
        const fname: string = file.getName();
        if (!(fname.endsWith(".json") || fname.endsWith(".bak") || fname.endsWith(".tmp"))) continue;
        if ((isAll || prefixes.some(pfx => fname.startsWith(pfx))) && file.delete()) deleted++;
    }
    return deleted;
}

function ackRecordResets(resolver: Java.Wrapper, Uri: Java.Wrapper): void {
    try {
        const ack = resolver.query(Uri.parse(`${AUTHORITY}/record_resets_ack`), null, null, null, null);
        if (ack !== null) ack.close();
    } catch (e) {
        log({ t: "record-reset-ack-error", error: `${e}` });
    }
}
