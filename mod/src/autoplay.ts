// 오토 플레이 (PC AutoPlayPatch.cs 이식본).
// DBSkill.SetAutoPlay(bool) 및 DBSkill.get_isAutoPlay()를 후킹하고,
// 배틀 시작 시 GlobalDataBase.get_dbSkill().SetAutoPlay(true)를 직접 호출하여
// 커스텀 곡 info.txt의 '오토플레이 = 활성화' 또는 전역 오토 설정 시 자동으로 노트를 연주합니다.
import { log, guard } from "./log.js";
import { battleSong, currentCustomSong } from "./customChart.js";

const RVA = {
    get_dbSkill: 0x1CAB018,       // Assets.Scripts.Database.GlobalDataBase.get_dbSkill() -> DBSkill
    SetAutoPlay: 0x20D2474,       // DBSkill.SetAutoPlay(bool enable)
    get_isAutoPlay: 0x20D246C     // DBSkill.get_isAutoPlay() -> bool
};

let globalAutoPlay = false;
let fnGetDbSkill: NativeFunction<NativePointer, []> | null = null;
let fnSetAutoPlay: NativeFunction<void, [NativePointerValue, number]> | null = null;

export function setGlobalAutoPlay(enable: boolean): void {
    globalAutoPlay = enable;
    log({ t: "autoplay-global", enable });
}

export function shouldAutoPlay(): boolean {
    if (globalAutoPlay) return true;
    const song = battleSong() || currentCustomSong();
    return song?.manifest?.autoPlay === true;
}

export function applyAutoPlay(enable: boolean): void {
    guard("apply-autoplay", () => {
        const base = Il2Cpp.module.base;
        fnGetDbSkill ??= new NativeFunction(base.add(RVA.get_dbSkill), "pointer", []);
        fnSetAutoPlay ??= new NativeFunction(base.add(RVA.SetAutoPlay), "void", ["pointer", "bool"]);

        const dbSkill = fnGetDbSkill();
        if (!dbSkill.isNull()) {
            fnSetAutoPlay(dbSkill, enable ? 1 : 0);
            log({ t: "autoplay-applied", enable, dbSkill: dbSkill.toString() });
        } else {
            log({ t: "autoplay-apply-failed", reason: "dbSkill is null" });
        }
    });
}

export function installAutoPlay(): void {
    const base = Il2Cpp.module.base;

    Interceptor.attach(base.add(RVA.SetAutoPlay), {
        onEnter(args) {
            if (shouldAutoPlay()) {
                args[1] = ptr(1);
                log({ t: "autoplay-engaged", reason: "SetAutoPlay" });
            }
        }
    });

    // 핫 경로(프레임/노트마다 호출): battleSong()만 확인해 공식 곡·메뉴에서의 불필요한 currentCustomSong() 리플렉션 제거
    Interceptor.attach(base.add(RVA.get_isAutoPlay), {
        onLeave(ret) {
            if (globalAutoPlay || battleSong()?.manifest?.autoPlay === true) {
                ret.replace(ptr(1));
            }
        }
    });

    log({ t: "autoplay-ready" });
}
