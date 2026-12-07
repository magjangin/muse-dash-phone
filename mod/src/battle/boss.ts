// 보스: 시작 보스를 BMS 첫 in 보스로, 교체 보스 미리 생성, swap 키 실행, 씬 전환 보스 교체 막기 (battle.ts에서 분리, 2026-11-13).
import { guard, keepCallback, log } from "../log.js";
import { pinnedString, readIl2CppString } from "../native.js";
import { gameClass } from "../il2cpp.js";
import { battleSong, currentCustomSong } from "../customChart.js";
import { bmsSwapTargets, firstBmsBoss } from "../chart/spec.js";
import { battleDifficulty } from "../hwa/difficulty.js";
import { chartForDifficulty } from "../hwa/library.js";
import { christmasBoss, christmasReason } from "../christmas.js";

const BOSS = { curBossObject: 0x18, bossObjects: 0x20 };

function setActive(go: Il2Cpp.Object | null): void {
    if (!go || go.isNull()) return;
    if (!go.method<boolean>("get_activeSelf").invoke()) go.method("SetActive").invoke(true);
    const parent = go.method<Il2Cpp.Object>("get_transform").invoke().method<Il2Cpp.Object>("get_parent").invoke();
    if (parent && !parent.isNull()) {
        const pgo = parent.method<Il2Cpp.Object>("get_gameObject").invoke();
        if (!pgo.method<boolean>("get_activeSelf").invoke()) pgo.method("SetActive").invoke(true);
    }
}

function curBossObject(boss: Il2Cpp.Object): Il2Cpp.Object | null {
    const p = boss.handle.add(BOSS.curBossObject).readPointer();
    return p.isNull() ? null : new Il2Cpp.Object(p);
}

function hasBossScene(boss: Il2Cpp.Object, scene: number): boolean {
    const p = boss.handle.add(BOSS.bossObjects).readPointer();
    if (p.isNull()) return false;
    return new Il2Cpp.Object(p).method<boolean>("ContainsKey").invoke(scene);
}

export function installBoss(): void {
    const Boss = gameClass("Boss");
    let dynamicSwap = false;

    Interceptor.attach(Boss.method("InitBossObject", 3).virtualAddress, {
        onEnter(args) {
            if (dynamicSwap) return;
            const song = currentCustomSong();
            if (!song) return;
            guard("boss-init", () => {
                const boss = new Il2Cpp.Object(args[0]);
                const from = { name: readIl2CppString(args[1]) ?? "", scene: args[2].toInt32() };
                const chart = chartForDifficulty(song, battleDifficulty());
                const first = firstBmsBoss(chart);
                const xmas = christmasReason();
                if (first) {
                    for (const target of bmsSwapTargets(chart)) {
                        const t = christmasBoss(target.name, target.scene, xmas !== null);
                        if (hasBossScene(boss, t.scene)) continue;
                        dynamicSwap = true;
                        try {
                            boss.method("InitBossObject", 3).invoke(Il2Cpp.string(t.name), t.scene, false);
                            const cur = curBossObject(boss);
                            if (cur) cur.method("SetActive").invoke(false);
                            log({ t: "boss-prewarm", name: t.name, scene: t.scene });
                        } finally {
                            dynamicSwap = false;
                        }
                    }
                }
                const picked = first ?? from;
                const to = christmasBoss(picked.name, picked.scene, xmas !== null);
                if (to.name === from.name && to.scene === from.scene) {
                    log({ t: "boss-init", song: song.name, from, to, source: first ? "bms" : "host", christmas: xmas });
                    return;
                }
                args[1] = pinnedString(to.name);
                args[2] = ptr(to.scene);
                log({ t: "boss-init", song: song.name, from, to, source: first ? "bms" : "host", christmas: xmas });
            });
        }
    });

    Interceptor.attach(Boss.method("Play", 2).virtualAddress, {
        onEnter(args) {
            if (!battleSong()) return;
            const key = readIl2CppString(args[1]);
            if (!key || !key.startsWith("swap:")) return;
            guard("boss-swap", () => {
                const parts = key.split(":");
                const rawScene = parseInt(parts[2] ?? "", 10);
                if (parts.length < 3 || isNaN(rawScene)) {
                    log({ t: "boss-swap-bad-key", key });
                    return;
                }
                const { name, scene } = christmasBoss(parts[1], rawScene, christmasReason() !== null);
                const boss = new Il2Cpp.Object(args[0]);
                setActive(curBossObject(boss));
                dynamicSwap = true;
                try {
                    boss.method("InitBossObject", 3).invoke(Il2Cpp.string(name), scene, true);
                } finally {
                    dynamicSwap = false;
                }
                setActive(curBossObject(boss));
                args[1] = pinnedString("in");
                log({ t: "boss-swap", name, scene });
            });
        }
    });

    const sceneBossChange = Boss.method("SceneBossChange", 1).virtualAddress;
    const sceneBossChangeOriginal = new NativeFunction(sceneBossChange, "void", ["pointer", "int", "pointer"]);
    Interceptor.replace(sceneBossChange, keepCallback(new NativeCallback((self: NativePointer, idx: number, method: NativePointer) => {
        try {
            if (battleSong() && !dynamicSwap) {
                log({ t: "boss-scene-change-skip", idx });
                return;
            }
        } catch (_) { /* 폴백 */ }
        sceneBossChangeOriginal(self, idx, method);
    }, "void", ["pointer", "int", "pointer"])));
}
