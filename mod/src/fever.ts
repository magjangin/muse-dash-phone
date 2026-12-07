// 피버 제어 모듈 (PC ChangeFeverValuePatch.cs 이식본).
// AbstractFeverManager.AddFever(int) (0x205D4F0) 및
// AbstractFeverManager.AddFever(ref MusicData, int) (0x205D418)를 후킹하여
// '피버충전금지' 설정 시 피버 게이지 충전을 차단합니다.
import { log } from "./log.js";
import { battleSong, currentCustomSong } from "./customChart.js";

const RVA = {
    AddFeverInt: 0x205D4F0,       // AbstractFeverManager.AddFever(int value)
    AddFeverData: 0x205D418       // AbstractFeverManager.AddFever(ref MusicData md, int result)
};

let globalBlockFever = false;

export function setGlobalBlockFever(block: boolean): void {
    globalBlockFever = block;
    log({ t: "fever-block-global", block });
}

function shouldBlockFever(): boolean {
    if (globalBlockFever) return true;
    const song = battleSong() || currentCustomSong();
    return song?.manifest?.blockFever === true;
}

export function installFever(): void {
    const base = Il2Cpp.module.base;
    const activeBlock = () => globalBlockFever || battleSong()?.manifest?.blockFever === true;

    Interceptor.attach(base.add(RVA.AddFeverInt), {
        onEnter(args) {
            if (activeBlock()) args[1] = ptr(0);
        }
    });

    Interceptor.attach(base.add(RVA.AddFeverData), {
        onEnter(args) {
            if (activeBlock()) args[2] = ptr(0);
        }
    });

    log({ t: "fever-ready" });
}
