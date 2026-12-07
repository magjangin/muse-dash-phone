// 1단계 커스텀 차트: 곡 폴더 info.txt의 '가져올 uid'(숙주 곡)를 플레이하면 그 곡의 차트·음악·delay를 곡 폴더 것으로 바꾼다.
// 커스텀 태그·가상 곡(1999-N)은 다음 단계. 근거: docs/custom_chart.md 2~6절.
import { guard, log } from "./log.js";
import { pinnedString, readIl2CppString, writeDecimal } from "./native.js";
import { pickHostMap } from "./hwa/chartFiles.js";
import { battleDifficulty } from "./hwa/difficulty.js";
import { loadLibrary, reloadManifest, songForUid } from "./hwa/library.js";
import type { HwaSong } from "./hwa/library.js";
import { DB_STAGE_INFO_MUSIC_LIST, injectChart, readListSample } from "./chart/inject.js";
import { applyAutoPlay, shouldAutoPlay } from "./autoplay.js";
import { currentConfig } from "./config.js";
import { dbBattleStage, dbMusicTag, gameClass } from "./il2cpp.js";

const RVA = {
    SetRuntimeMusicData: 0x20D29D4,   // DBStageInfo.SetRuntimeMusicData(List<MusicData>) = this.musicList = data
    get_delay: 0x20D2860              // DBStageInfo.get_delay → Decimal (x0:x1로 반환)
};

let activeSong: HwaSong | null = null;
let serial = 0;          // SetRuntimeMusicData(=새 배틀·재시작)마다 1씩
export function battleSerial(): number { return serial; }
let customBattles = 0;   // 이 프로세스에서 커스텀 곡으로 시작한 배틀 수 (세이브 청소를 할지 정할 때 씀)
export function customBattleCount(): number { return customBattles; }
const audioLengths = new Map<string, number>();

export function setBattleAudioLength(seconds: number, uid?: string): void {
    const key = uid ?? activeSong?.virtualUid;
    if (key && seconds > 0) audioLengths.set(key, seconds);
}

/** 이번 배틀에 적용 중인 커스텀 곡 (SetRuntimeMusicData에서 정해짐). 노트마다 불리는 훅은 이걸 쓴다. */
export function battleSong(): HwaSong | null { return activeSong; }

function currentAudioLength(): number {
    return activeSong ? (audioLengths.get(activeSong.virtualUid) ?? 0) : 0;
}

/** 커스텀 곡의 실제 길이: OGG 길이와 마지막 노트 끝 중 큰 값 (PC ProgressBarPatch.GetEffectiveDuration). */
export function battleDuration(): number {
    const chartEnd = activeSong ? lastChartEnd : 0;
    return Math.max(currentAudioLength(), chartEnd);
}

/**
 * 진행바 분모: 커스텀 음원이 있으면 그 길이만 쓴다 (PC ProgressBarPatch.GetEffectiveDuration, 2026-11-21).
 */
export function progressDuration(): number {
    const len = currentAudioLength();
    if (len > 1) return len;
    return activeSong ? lastChartEnd : 0;
}
let lastChartEnd = 0;

/** 지금 고른 곡이 커스텀 곡이면 그 곡 (배틀 전 단계 훅용). */
export function currentCustomSong(): HwaSong | null { return songForUid(currentMusicUid()); }

let musicUidOffset = -1;
/** GlobalDataBase.s_DbBattleStage.m_MusicUid — 지금 고른 곡 uid(예 "0-4"). */
function currentMusicUid(): string | null {
    const stage = dbBattleStage();
    if (!stage) return null;
    if (musicUidOffset < 0) musicUidOffset = stage.class.field("m_MusicUid").offset;
    return readIl2CppString(stage.handle.add(musicUidOffset).readPointer());
}

/** 숙주 uid의 실제 곡 이름(현재 언어). 게임 DB가 아직 안 만들어졌으면 null. */
function hostSongName(uid: string): string | null {
    const tag = dbMusicTag();
    if (!tag) return null;
    const info = tag.method<Il2Cpp.Object>("GetMusicInfoFromAll").invoke(Il2Cpp.string(uid));
    if (!info || info.isNull()) return null;
    const local = info.method<Il2Cpp.Object>("GetLocal").invoke(0);
    const name = local && !local.isNull() ? local.field<Il2Cpp.String>("name").value : null;
    return name && !name.isNull() ? name.content : info.field<Il2Cpp.String>("name").value?.content ?? null;
}

export function installCustomChart(): void {
    const songs = loadLibrary();
    if (songs.length === 0) {
        log({ t: "custom-chart-idle", reason: "곡 폴더 없음" });
        return;
    }
    const base = Il2Cpp.module.base;
    const musicDataClass = gameClass("GameLogic.MusicData");
    log({ t: "custom-chart-classes", musicDataSize: musicDataClass.valueTypeSize });

    const STAGE_MAP_NAME = 0x50;   // DBBattleStage.m_StageMapName (dump.cs)
    const stageBattle = gameClass("FormulaBase.StageBattleComponent");
    Interceptor.attach(stageBattle.method("GetMusicDataFromStageInfo").virtualAddress, {
        onEnter() {
            const song = currentCustomSong();
            if (!song) return;
            guard("host-map", () => {
                const difficulty = battleDifficulty();
                const map = pickHostMap(song.hostMaps, difficulty);
                if (map === difficulty) return;
                const stage = dbBattleStage();
                if (!stage) return;
                const slot = stage.handle.add(STAGE_MAP_NAME);
                const from = readIl2CppString(slot.readPointer());
                if (!from) return;
                const to = from.replace(/\d+$/, String(map));
                slot.writePointer(pinnedString(to));
                log({ t: "host-map-redirect", song: song.name, difficulty, hostMaps: song.hostMaps, from, to });
            });
        }
    });

    let delayLogged = false;
    Interceptor.attach(base.add(RVA.SetRuntimeMusicData), {
        onEnter(args) { (this as any).self = args[0]; },
        onLeave() {
            guard("chart-inject", () => {
                const uid = currentMusicUid();
                const song = songForUid(uid);
                activeSong = song;
                serial++;
                delayLogged = false;
                if (song) reloadManifest(song);
                if (!song) {
                    lastChartEnd = 0;
                    applyAutoPlay(false);
                    return;
                }
                customBattles++;
                applyAutoPlay(shouldAutoPlay());
                const list = ((this as any).self as NativePointer).add(DB_STAGE_INFO_MUSIC_LIST).readPointer();
                log({ t: "chart-target", uid, song: song.name, before: readListSample(list, 3, musicDataClass.valueTypeSize) });
                lastChartEnd = injectChart(list, song, musicDataClass);
                log({ t: "chart-after", sample: readListSample(list, 4, musicDataClass.valueTypeSize) });
            });
        }
    });

    const scratch = Memory.alloc(16);
    let cachedDelayVal = Number.NaN;
    let cachedX0: NativePointer = NULL;
    let cachedX1: NativePointer = NULL;
    let delayCalls = 0;
    Interceptor.attach(base.add(RVA.get_delay), {
        onLeave() {
            if (delayCalls++ < 5) log({ t: "delay-call", active: activeSong?.name ?? null, x0: (this.context as Arm64CpuContext).x0.toString(), x1: (this.context as Arm64CpuContext).x1.toString() });
            if (activeSong === null) return;
            const d = activeSong.manifest.androidDelay ?? 0;
            if (d !== cachedDelayVal) {
                cachedDelayVal = d;
                writeDecimal(scratch, d);
                cachedX0 = scratch.readPointer();
                cachedX1 = scratch.add(8).readPointer();
            }
            const ctx = this.context as Arm64CpuContext;
            ctx.x0 = cachedX0;
            ctx.x1 = cachedX1;
            if (!delayLogged) { delayLogged = true; log({ t: "delay-override", song: activeSong.name, delay: d }); }
        }
    });

    log({ t: "custom-chart-ready", songs: songs.map(s => `${s.name} → ${s.manifest.uid}`) });
    guard("host-names", () => {
        log({ t: "host-songs", hosts: songs.map(s => ({ song: s.name, uid: s.manifest.uid, host: s.manifest.uid ? hostSongName(s.manifest.uid) : null })) });
    });
}
