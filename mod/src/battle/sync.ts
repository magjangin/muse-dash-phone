// 싱크: info.txt offset 덮기·음악/게임 시계 표본, 늦게 스폰된 노트 애니메이션 보정 (battle.ts에서 분리, 2026-11-13).
import { log } from "../log.js";
import { isIl2CppStringIn, readDecimal } from "../native.js";
import { gameClass, unityClass } from "../il2cpp.js";
import { battleSerial, battleSong } from "../customChart.js";
import { onFrame } from "../frame.js";

// SpineActionController.m_MusicData(struct) 0xF0 + MusicData.dt 0x138 / showTick 0x14C
const SPINE_MUSIC_DATA = 0xF0, MD_DT = 0x138, MD_SHOW_TICK = 0x14C;

// StageBattleComponent.<offset>k__BackingField. 음악 위치 = (경과 + delay − offset) × 샘플레이트 (get_getMusicOffset 0x1D602BC).
const STAGE_OFFSET = 0xA8;

// SpineActionController.PlayByKey("in") 단일 훅 디스패처 (battle/sync.ts + ghost.ts 공유)
type SpineInListener = (self: NativePointer) => void;
const spineInListeners: SpineInListener[] = [];
let spineHookInstalled = false;

export function onSpinePlayIn(cb: SpineInListener): void {
    spineInListeners.push(cb);
    if (spineHookInstalled) return;
    spineHookInstalled = true;
    const Spine = gameClass("SpineActionController");
    Interceptor.attach(Spine.method("PlayByKey", 2).virtualAddress, {
        onEnter(args) { (this as any).self = args[0]; (this as any).key = args[1]; },
        onLeave() {
            const keyPtr: NativePointer = (this as any).key;
            if (!isIl2CppStringIn(keyPtr)) return;
            const self: NativePointer = (this as any).self;
            for (const fn of spineInListeners) fn(self);
        }
    });
}

export function installOffset(): void {
    const Stage = gameClass("FormulaBase.StageBattleComponent");
    const AudioSettings = unityClass("UnityEngine.AudioModule", "UnityEngine.AudioSettings");
    const dspMethod = AudioSettings.tryMethod("GetDSPBufferSize", 2);
    const getDspBufferSize = dspMethod ? new NativeFunction(dspMethod.virtualAddress, "void", ["pointer", "pointer", "pointer"]) : null;
    const lenNum = Memory.alloc(8);
    // Singleton<StageBattleComponent>.get_instance는 공유 제네릭 본체라 MethodInfo->klass(+0x18)에서 클래스를 읽는다.
    // NULL을 넘기면 "access violation accessing 0x18"로 죽는다(2026-12-07 실측) → 브리지 invoke처럼 MethodInfo를 넘긴다.
    const getInstanceMethod = Stage.method("get_instance", 0);
    const fnGetInstance = new NativeFunction(getInstanceMethod.virtualAddress, "pointer", ["pointer"]);
    const fnGetTimeFromStart = new NativeFunction(Stage.method("get_timeFromMusicStart", 0).virtualAddress, "float", ["pointer", "pointer"]);

    let logged = 0;
    let bgmClipLoggedSerial = -1;
    let bgm: NativePointer | null = null;
    let bgmSerial = -1;
    let stagePtr: NativePointer = NULL;
    let stageSerial = -1;
    let samples = 0, nextAt = 0, sampleSerial = -1;

    const resetBattleCache = () => {
        bgm = null;
        bgmSerial = -1;
        stagePtr = NULL;
        stageSerial = -1;
        samples = 0;
        nextAt = 0;
    };

    const apply = (self: NativePointer, where: string) => {
        const off = battleSong()?.manifest.offset;
        if (off == null) return;
        const before = self.add(STAGE_OFFSET).readFloat();
        self.add(STAGE_OFFSET).writeFloat(off);
        if (logged++ < 4) log({ t: "offset-override", where, before, offset: off });
    };

    Interceptor.attach(Stage.method("FixedOffset").virtualAddress, {
        onEnter(args) { (this as any).self = args[0]; },
        onLeave() { if (battleSong()) apply((this as any).self, "FixedOffset"); }
    });
    Interceptor.attach(Stage.method("FixedMusicOffset", 1).virtualAddress, {
        onEnter(args) { (this as any).self = args[0]; (this as any).bgm = args[1]; },
        onLeave() {
            if (!battleSong()) return;
            const curSerial = battleSerial();
            apply((this as any).self, "FixedMusicOffset");
            bgm = (this as any).bgm;
            bgmSerial = curSerial;
            if (bgmClipLoggedSerial === curSerial || logged > 6) return;
            bgmClipLoggedSerial = curSerial;
            try {
                const clip = new Il2Cpp.Object(bgm!).method<Il2Cpp.Object>("get_clip").invoke();
                let dspBuffer = -1, dspBuffers = -1, dspLatencyMsAt48k = -1;
                if (getDspBufferSize) {
                    getDspBufferSize(lenNum, lenNum.add(4), NULL);
                    dspBuffer = lenNum.readS32();
                    dspBuffers = lenNum.add(4).readS32();
                    dspLatencyMsAt48k = Math.round(dspBuffer * dspBuffers / 48000 * 1000);
                }
                log({ t: "bgm-clip", frequency: clip.method<number>("get_frequency").invoke(), length: clip.method<number>("get_length").invoke(),
                    dspBuffer, dspBuffers, dspLatencyMsAt48k });
            } catch (e) { log({ t: "bgm-clip-error", error: `${e}` }); }
        }
    });
    Interceptor.attach(Stage.method("End").virtualAddress, { onEnter() { resetBattleCache(); } });
    Interceptor.attach(Stage.method("Exit", 3).virtualAddress, { onEnter() { resetBattleCache(); } });

    // 음악 위치 vs 게임 시계 (5초마다 3번): 차이 = delay − offset 이어야 정상
    onFrame("sync-sample", () => {
        if (!battleSong()) return;
        const curSerial = battleSerial();
        if (sampleSerial !== curSerial) {
            sampleSerial = curSerial;
            samples = 0;
            nextAt = 0;
        }
        if (!bgm || bgmSerial !== curSerial || samples >= 3) return;
        const now = Date.now();
        if (now < nextAt) return;
        nextAt = now + 5000;
        if (stageSerial !== curSerial || stagePtr.isNull()) {
            stagePtr = fnGetInstance(getInstanceMethod.handle) as NativePointer;
            stageSerial = curSerial;
            if (stagePtr.isNull()) return;
        }
        const game = fnGetTimeFromStart(stagePtr, NULL) as number;
        const audio = new Il2Cpp.Object(bgm).method<number>("get_time").invoke();
        if (game < 1) return;
        samples++;
        log({ t: "sync-sample", game, audio, audioMinusGame: Math.round((audio - game) * 1000) / 1000 });
    });
}

export function installNoteSync(): void {
    // 프레임 드랍 뒤 늦게 스폰된 Spine 노트가 오른쪽에 뒤처지는 문제: "in" 재생 직후 시간을 now - showTick으로 당긴다 (PC NoteAnimationSyncPatch).
    const Spine = gameClass("SpineActionController");
    const Stage = gameClass("FormulaBase.StageBattleComponent");
    const isInGameOffset = Stage.field("isInGame").offset;
    // Singleton<StageBattleComponent>.get_instance는 공유 제네릭 본체라 MethodInfo->klass(+0x18)에서 클래스를 읽는다.
    // NULL을 넘기면 "access violation accessing 0x18"로 죽는다(2026-12-07 실측) → 브리지 invoke처럼 MethodInfo를 넘긴다.
    const getInstanceMethod = Stage.method("get_instance", 0);
    const fnGetInstance = new NativeFunction(getInstanceMethod.virtualAddress, "pointer", ["pointer"]);
    const fnGetTimeFromStart = new NativeFunction(Stage.method("get_timeFromMusicStart", 0).virtualAddress, "float", ["pointer", "pointer"]);
    const fnSetAnimTime = new NativeFunction(Spine.method("set_currentAnimationTime", 1).virtualAddress, "void", ["pointer", "float", "pointer"]);
    const fnForceUpdate = new NativeFunction(Spine.method("ForceUpdateSkAnim", 1).virtualAddress, "void", ["pointer", "bool", "pointer"]);

    let stagePtr: NativePointer = NULL;
    let stageSerial = -1;

    onSpinePlayIn((self: NativePointer) => {
        if (!battleSong()) return;
        try {
            const curSerial = battleSerial();
            if (stageSerial !== curSerial || stagePtr.isNull()) {
                stagePtr = fnGetInstance(getInstanceMethod.handle) as NativePointer;
                stageSerial = curSerial;
                if (stagePtr.isNull()) return;
            }
            if (stagePtr.add(isInGameOffset).readU8() === 0) return;
            const dt = readDecimal(self.add(SPINE_MUSIC_DATA + MD_DT));
            const showTick = readDecimal(self.add(SPINE_MUSIC_DATA + MD_SHOW_TICK));
            if (dt <= 0.05 || showTick <= 0) return;
            const lag = (fnGetTimeFromStart(stagePtr, NULL) as number) - showTick;
            if (lag <= 0.02 || lag >= dt * 0.85) return;
            fnSetAnimTime(self, lag, NULL);
            fnForceUpdate(self, 0, NULL);
        } catch (_) {
            /* 동기화 실패는 무시 (PC도 삼킴) */
        }
    });
}
