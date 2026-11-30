// 뮤즈대시 모드 비서 앱(com.hwa.musedash.assistant)이 받은 곡을 앱 전용 폴더(HWA_DIR)로 가져온다.
// Android 11+에서 게임은 공용 /MuseDash/hwa 안의 남이 만든 파일(.bms/.txt/.ogg)을 못 읽고,
// 비서 앱은 게임의 Android/data 에 못 쓴다. 그래서 비서 앱이 읽기 전용 ContentProvider(SongProvider)를 열고
// 게임에만 URI 읽기 권한을 주며, 여기서 Java로 그 목록을 받아 크기가 다른 파일만 복사한다.
// 비서 앱에서 지운 곡은 우리가 가져온 폴더(MARKER 있는 폴더)만 지운다. adb로 직접 넣은 곡은 건드리지 않는다.
import Java from "frida-java-bridge";
import { MOD_DIR, log } from "../log.js";
import { regularFileSize } from "../native.js";

const AUTHORITY = "content://com.hwa.musedash.assistant.songs";
const MARKER = ".from_assistant";

interface RemoteFile { path: string; size: number; }

function isSafeRelPath(p: string | null | undefined): p is string {
    if (!p || p.startsWith("/") || p.includes("\\")) return false;
    const segs = p.split("/");
    return segs.length >= 1 && segs.every(s => s !== "" && s !== "." && s !== "..");
}

function fileUri(path: string): string {
    return `${AUTHORITY}/file/${path.split("/").map(encodeURIComponent).join("/")}`;
}

export function pullFromAssistant(destRoot: string): void {
    if (!Java.available) {
        log({ t: "assistant-sync-skip", reason: "java unavailable" });
        return;
    }
    // 어디서 멈췄는지 남기려고 시작을 먼저 찍는다(2026-11-07 21:57 이 함수 안에서 돌아오지 않은 판이 있었다).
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

        // 비서 앱에서 요청한 커스텀 로컬 기록 초기화 처리
        processRecordResets(resolver, Uri, JFile);

        // 비서 앱이 없거나 권한을 아직 안 줬으면(재부팅 후 비서 앱을 안 열었을 때) 예외/null → 기존 곡으로 그대로 진행.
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
        try {
            const pathCol = cursor.getColumnIndexOrThrow("path");
            const sizeCol = cursor.getColumnIndexOrThrow("size");
            while (cursor.moveToNext()) {
                const p = cursor.getString(pathCol);
                if (!isSafeRelPath(p)) {
                    log({ t: "assistant-sync-skip-unsafe", path: p ?? null });
                    continue;
                }
                remote.push({ path: p, size: Number(cursor.getLong(sizeCol)) });
            }
        } finally {
            cursor.close();
        }

        const folders = new Set(remote.map(f => f.path.split("/")[0]));
        const buffer = Java.array("byte", new Array(65536).fill(0));
        let copied = 0;
        let failed = 0;
        const read = Date.now();
        for (const f of remote) {
            // 크기 비교는 libc stat으로 (Java File 호출 2번 × 3천 개가 동기화 시간 대부분이었다)
            if (regularFileSize(`${destRoot}/${f.path}`) === f.size) continue;
            const local = JFile.$new(`${destRoot}/${f.path}`);
            try {
                local.getParentFile()?.mkdirs();
                const input = resolver.openInputStream(Uri.parse(fileUri(f.path)));
                if (input === null) {
                    failed++;
                    log({ t: "assistant-sync-error", path: f.path, error: "openInputStream returned null" });
                    continue;
                }
                try {
                    const output = FileOutputStream.$new(local, false);
                    try {
                        for (;;) {
                            const n = input.read(buffer);
                            if (n <= 0) break;
                            output.write(buffer, 0, n);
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
                log({ t: "assistant-sync-error", path: f.path, error: `${e}` });
            }
        }
        for (const folder of folders) {
            try {
                JFile.$new(`${destRoot}/${folder}/${MARKER}`).createNewFile();
            } catch (e) {
                log({ t: "assistant-marker-error", folder, error: `${e}` });
            }
        }

        let removed = 0;
        const localDirs = JFile.$new(destRoot).listFiles();
        if (localDirs !== null) {
            for (const dir of localDirs) {
                if (!dir.isDirectory() || folders.has(dir.getName())) continue;
                if (!JFile.$new(dir, MARKER).exists()) continue;
                deleteRecursive(dir);
                removed++;
            }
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

function safeName(name: string): string {
    return name.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_");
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

    const files = recordDir.listFiles();
    let deletedCount = 0;
    const isAll = targets.includes("ALL");
    const prefixes = targets.filter(t => t !== "ALL").map(t => `${safeName(t)}_`);

    if (files !== null) {
        for (const file of files) {
            if (!file.isFile()) continue;
            const fname = file.getName();
            let shouldDelete = false;

            if (isAll) {
                if (fname.endsWith(".json") || fname.endsWith(".bak") || fname.endsWith(".tmp")) {
                    shouldDelete = true;
                }
            } else {
                for (const pfx of prefixes) {
                    if (fname.startsWith(pfx) && (fname.endsWith(".json") || fname.endsWith(".bak") || fname.endsWith(".tmp"))) {
                        shouldDelete = true;
                        break;
                    }
                }
            }

            if (shouldDelete) {
                if (file.delete()) {
                    deletedCount++;
                }
            }
        }
    }

    ackRecordResets(resolver, Uri);
    log({ t: "record-resets-completed", targets, isAll, deleted: deletedCount });
}

function ackRecordResets(resolver: Java.Wrapper, Uri: Java.Wrapper): void {
    try {
        const ack = resolver.query(Uri.parse(`${AUTHORITY}/record_resets_ack`), null, null, null, null);
        if (ack !== null) ack.close();
    } catch (e) {
        log({ t: "record-reset-ack-error", error: `${e}` });
    }
}
