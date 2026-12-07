// 커스텀 곡 오디오 클립 (미리듣기·본곡). PC 9ee7036(곡 선택 휠 렉)과 같은 문제를 안드로이드에서 고친 것.
// 파일 나눔(2026-11-13): ogg.ts(길이 읽기), clips.ts(클립 조립 부품), 여기(미리 훑기·미리듣기·본곡 정책).
import { log } from "../log.js";
import { onFrame } from "../frame.js";
import { perfMark } from "../perf.js";
import { currentCustomSong } from "../customChart.js";
import type { HwaSong } from "../hwa/library.js";
import { oggTotalSamples } from "./ogg.js";
import { AUDIO_LOADED, AUDIO_LOADING, createAudioApi } from "./clips.js";

const MAX_WARM_CACHED = 32;
const WARM_POLL_MS = 50;

export interface CustomAudio {
    /** 곡 목록에 들어왔을 때: 미리듣기 리더를 백그라운드로 미리 훑는다(한 번만). */
    warmAll(songs: HwaSong[]): void;
    /** 공식 곡 선택 등 커스텀 곡을 벗어났을 때 마지막 미리듣기 기억을 지운다. */
    clearLastPreview(): void;
    preview(song: HwaSong): Il2Cpp.Object | null;
    music(song: HwaSong): Il2Cpp.Object | null;
}

export function installCustomAudio(): CustomAudio {
    const {
        destroy, pin, unpin, isAlive, keepNative, fullDecode, streamLoad, clipLength, state,
        openVorbis, disposeVorbis, packetReaderOf, streamingClip, backgroundDecode,
        startThread, isThreadAlive, readAllPages, preparation
    } = createAudioApi();

    type Warm = {
        song: HwaSong; samples: number; vorbis: Il2Cpp.Object; vorbisHandle: Il2Cpp.GCHandle;
        thread: Il2Cpp.Object; threadHandle: Il2Cpp.GCHandle | null; started: number; done: boolean;
    };
    const warm = new Map<string, Warm>();
    const warmQueue: HwaSong[] = [];
    let warmRunning: Warm | null = null;
    let warmStartedAll = false;
    let nextWarmPoll = 0;

    const evictOldestWarmIfFull = () => {
        if (warm.size < MAX_WARM_CACHED) return;
        for (const [k, w] of warm) {
            if (!w.done) continue;   // 진행 중인 스레드의 리더는 건드리지 않는다
            warm.delete(k);
            disposeVorbis(w.vorbis);
            try { w.vorbisHandle.free(); } catch (_) { /* 무시 */ }
            break;
        }
    };

    const startWarm = (song: HwaSong): void => {
        const samples = song.musicPath ? oggTotalSamples(song.musicPath) : -1;
        if (samples <= 0) return;
        evictOldestWarmIfFull();
        const vorbis = openVorbis(song.musicPath!);
        const packets = packetReaderOf(vorbis);
        const vorbisHandle = vorbis.ref(true);
        const thread = startThread(packets, readAllPages);
        const threadHandle = thread.ref(true);
        warmRunning = { song, samples, vorbis, vorbisHandle, thread, threadHandle, started: Date.now(), done: false };
        warm.set(song.virtualUid, warmRunning);
    };

    onFrame("preview-warm", () => {
        if (!warmRunning && warmQueue.length === 0) return;
        if (warmRunning) {
            const now = Date.now();
            if (now < nextWarmPoll) return;
            nextWarmPoll = now + WARM_POLL_MS;
            if (isThreadAlive(warmRunning.thread)) return;
            warmRunning.done = true;
            if (warmRunning.threadHandle) {
                try { warmRunning.threadHandle.free(); } catch (_) { /* 무시 */ }
                warmRunning.threadHandle = null;
            }
            log({ t: "preview-warm", uid: warmRunning.song.virtualUid, ms: now - warmRunning.started });
            warmRunning = null;
        }
        const next = warmQueue.shift();
        if (next && !previews.has(next.virtualUid) && !warm.has(next.virtualUid)) startWarm(next);
    });

    const warmAll = (songs: HwaSong[]) => {
        if (warmStartedAll) return;
        warmStartedAll = true;
        warmQueue.push(...songs);
    };

    const previews = new Map<string, Il2Cpp.Object>();
    let full: { uid: string; clip: Il2Cpp.Object; background: boolean } | null = null;
    const retired: Il2Cpp.Object[] = [];
    let lastPreview: HwaSong | null = null;

    // 밀려난 전체 디코드 클립은 백그라운드 디코드가 끝난 뒤에만 지운다(풀리는 중에 지우면 Manager.Update가 지워진 클립에 SetData).
    const setFull = (next: NonNullable<typeof full>) => {
        if (full && !full.clip.handle.equals(next.clip.handle)) retired.push(full.clip);
        full = next;
    };

    let nextSweep = 0;
    onFrame("custom-audio", () => {
        if (retired.length === 0) return;
        const now = Date.now();
        if (now < nextSweep) return;
        nextSweep = now + 1000;
        for (let i = retired.length - 1; i >= 0; i--) {
            const clip = retired[i];
            if (isAlive(clip) && state(clip) === AUDIO_LOADING) continue;
            retired.splice(i, 1);
            if (isAlive(clip)) destroy(clip);
            unpin(clip);
        }
    });

    const predecode = (song: HwaSong, why: string) => {
        if ((full?.uid === song.virtualUid && isAlive(full.clip)) || !song.musicPath) return;
        const started = Date.now();
        let how = "direct";
        let clip: Il2Cpp.Object | null = null;
        try {
            clip = backgroundDecode(song.musicPath, `hwa_music_${song.virtualUid}`);
        } catch (e) {
            log({ t: "predecode-direct-error", uid: song.virtualUid, error: `${e}` });
        }
        if (!clip) { how = "manager"; clip = fullDecode(song.musicPath, true); }
        if (!clip) { log({ t: "predecode-fail", uid: song.virtualUid }); return; }
        setFull({ uid: song.virtualUid, clip, background: true });
        const ms = Date.now() - started;
        perfMark(`predecode:${ms}`);
        log({ t: "predecode-start", uid: song.virtualUid, why, how, ms });
    };

    if (preparation) {
        Interceptor.attach(preparation.method("OnEnable", 0).virtualAddress, {
            onLeave() {
                try {
                    const selected = currentCustomSong();
                    if (!selected) {
                        lastPreview = null;
                        return;
                    }
                    const target = lastPreview && lastPreview.virtualUid === selected.virtualUid ? lastPreview : selected;
                    predecode(target, "preparation");
                } catch (e) {
                    log({ t: "predecode-error", error: `${e}` });
                }
            }
        });
    }

    return {
        warmAll,
        clearLastPreview() {
            lastPreview = null;
        },
        preview(song) {
            lastPreview = song;
            let clip = previews.get(song.virtualUid) ?? null;
            if (isAlive(clip)) return clip;
            if (clip) {
                unpin(clip);
                previews.delete(song.virtualUid);
            }
            const started = Date.now();
            let how = "cold";
            try {
                const w = warm.get(song.virtualUid);
                if (w?.done) {
                    how = "warm";
                    warm.delete(song.virtualUid);
                    clip = streamingClip(w.vorbis, w.samples, `hwa_preview_${song.virtualUid}`);
                    try { w.vorbisHandle.free(); } catch (_) { /* 무시 */ }
                } else {
                    const i = warmQueue.indexOf(song);
                    if (i >= 0) warmQueue.splice(i, 1);
                    const samples = oggTotalSamples(song.musicPath!);
                    if (samples > 0) clip = streamingClip(openVorbis(song.musicPath!), samples, `hwa_preview_${song.virtualUid}`);
                }
            } catch (e) {
                log({ t: "preview-stream-error", uid: song.virtualUid, how, error: `${e}` });
                clip = null;
            }
            if (!clip) {   // granule을 못 읽는 등: Manager 스트리밍(길이 스캔 포함)으로
                how = "manager-stream";
                clip = streamLoad(song.musicPath!);
            }
            if (!clip) return null;
            keepNative(clip);
            previews.set(song.virtualUid, clip);
            const ms = Date.now() - started;
            perfMark(`preview-${how}:${ms}`);
            log({ t: "asset-made", key: `hwa_demo_${song.virtualUid}`, kind: "demo", how, ms, length: clipLength(clip) });
            return clip;
        },
        music(song) {
            if (full?.uid === song.virtualUid && isAlive(full.clip)) {
                const ready = !full.background || state(full.clip) === AUDIO_LOADED;
                log({ t: "music-from-predecode", uid: song.virtualUid, ready });
                if (ready) return full.clip;
            }
            const started = Date.now();
            const clip = fullDecode(song.musicPath!, false);
            if (!clip) return null;
            setFull({ uid: song.virtualUid, clip, background: false });
            log({ t: "asset-made", key: `hwa_music_${song.virtualUid}`, kind: "music", ms: Date.now() - started });
            return clip;
        }
    };
}
