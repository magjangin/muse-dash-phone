// 커스텀 곡 정확도 (battle.ts에서 분리, 2026-11-13).
import { keepCallback, log } from "../log.js";
import { gameClass } from "../il2cpp.js";
import { battleSong } from "../customChart.js";
import { lastCounts } from "../chart/inject.js";

// TaskStageTarget 집계 (dump.cs) — records.ts와 공유
export const TASK_STAGE_TARGET = {
    energy: 0x10,
    music: 0x14,
    maxCombo: 0x20,
    score: 0x24,
    miss: 0x5C,
    cool: 0x60,
    great: 0x64,
    perfect: 0x68,
    jumpOver: 0x6C
};

// 커스텀 곡 정확도 (PC APModPatch.Accuracy.cs): (PERFECT + GREAT/2 + 기어 통과 + 하트 + 음표) / (표준 + 기어 + 하트 + 음표).
// 다른 훅 안에서 GetTrueAccuracy를 부르면 Frida가 그 호출엔 훅을 걸지 않아 게임 원래 값이 나온다 → records.ts는 이걸 직접 부른다.
export function customAccuracy(self: NativePointer, withItems: boolean): number {
    const perfect = self.add(TASK_STAGE_TARGET.perfect).readS32();
    const great = self.add(TASK_STAGE_TARGET.great).readS32();
    const miss = self.add(TASK_STAGE_TARGET.miss).readS32();
    const c = lastCounts;
    const denominator = withItems ? c.standard + c.gears + c.hearts + c.blue : c.standard;
    if (denominator > 0) {
        const bonus = withItems
            ? self.add(TASK_STAGE_TARGET.jumpOver).readS32() + self.add(TASK_STAGE_TARGET.energy).readS32() + self.add(TASK_STAGE_TARGET.music).readS32()
            : 0;
        return Math.min(1, (perfect + great * 0.5 + bonus) / denominator);
    }
    const total = perfect + great + miss;
    return total > 0 ? (perfect + great * 0.5) / total : 1;
}

export function installAccuracy(): void {
    const Target = gameClass("Assets.Scripts.GameCore.HostComponent.TaskStageTarget");
    const calc = customAccuracy;
    for (const [name, withItems] of [["GetTrueAccuracy", false], ["GetTrueAccuracyNew", true]] as [string, boolean][]) {
        const addr = Target.method(name, 0).virtualAddress;
        const original = new NativeFunction(addr, "float", ["pointer", "pointer"]);
        let logged = false;
        Interceptor.replace(addr, keepCallback(new NativeCallback((self: NativePointer, method: NativePointer) => {
            try {
                if (battleSong()) {
                    const value = calc(self, withItems);
                    if (!logged) { logged = true; log({ t: "accuracy", name, value, original: original(self, method), counts: lastCounts }); }
                    return value;
                }
            } catch (_) { /* 폴백 */ }
            return original(self, method) as number;
        }, "float", ["pointer", "pointer"])));
    }
}
