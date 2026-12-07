// 씬: info.txt 씬 번호로 불러오기, 씬 전환은 배경만, 타이머 한도 늘리기 (battle.ts에서 분리, 2026-11-13).
import { guard, keepCallback, log } from "../log.js";
import { pinnedString, readDecimal, readIl2CppString, writeDecimal } from "../native.js";
import { gameClass } from "../il2cpp.js";
import { battleDuration, battleSong, currentCustomSong } from "../customChart.js";

export function installScene(): void {
    const GameMusicScene = gameClass("GameLogic.GameMusicScene");

    // 씬: info.txt 씬 번호로 (PC GameMusicScene_LoadScene_Patch)
    Interceptor.attach(GameMusicScene.method("LoadScene", 1).virtualAddress, {
        onEnter(args) {
            guard("scene-redirect", () => {
                const song = currentCustomSong();
                const scene = song?.manifest.scene;
                if (!song || scene == null) return;
                const from = readIl2CppString(args[1]);
                const to = `scene_${String(scene).padStart(2, "0")}`;
                args[1] = pinnedString(to);
                log({ t: "scene-redirect", song: song.name, from, to });
            });
        }
    });

    // 씬 전환은 배경만: 노트 정체(noteData/configData.note_uid)를 씬 기준으로 덮어쓰지 못하게 (고정 시그니처로 rest/spread 할당 제거)
    const ignore1Addr = gameClass("FormulaBase.StageBattleComponent").method("IsIgnoreCurrentNoteChecking", 1).virtualAddress;
    const ignore1Orig = new NativeFunction(ignore1Addr, "bool", ["pointer", "pointer", "pointer"]);
    Interceptor.replace(ignore1Addr, keepCallback(new NativeCallback((self: NativePointer, a1: NativePointer, method: NativePointer) => {
        try {
            if (battleSong() !== null) return 1;
        } catch (_) { /* 폴백 */ }
        return ignore1Orig(self, a1, method) ? 1 : 0;
    }, "bool", ["pointer", "pointer", "pointer"])));

    const ignore2Addr = GameMusicScene.method("IsIgnoreCurrentNoteChecking", 2).virtualAddress;
    const ignore2Orig = new NativeFunction(ignore2Addr, "bool", ["pointer", "int", "pointer", "pointer"]);
    Interceptor.replace(ignore2Addr, keepCallback(new NativeCallback((self: NativePointer, a1: number, a2: NativePointer, method: NativePointer) => {
        try {
            if (battleSong() !== null) return 1;
        } catch (_) { /* 폴백 */ }
        return ignore2Orig(self, a1, a2, method) ? 1 : 0;
    }, "bool", ["pointer", "int", "pointer", "pointer"])));

    // 씬 전환 노트가 노트 프리팹을 바꾸지 못하게
    const changeNote = gameClass("SceneChangeController").method("ChangeNote", 1).virtualAddress;
    const changeNoteOriginal = new NativeFunction(changeNote, "void", ["pointer", "int", "pointer"]);
    Interceptor.replace(changeNote, keepCallback(new NativeCallback((self: NativePointer, sceneInfo: number, method: NativePointer) => {
        try {
            if (battleSong()) return;
        } catch (_) { /* 폴백 */ }
        changeNoteOriginal(self, sceneInfo, method);
    }, "void", ["pointer", "int", "pointer"])));

    // 타이머: 숙주 곡보다 긴 커스텀 곡이 도중에 끝나지 않게. Decimal 인자는 x1:x2.
    const scratch = Memory.alloc(16);
    Interceptor.attach(GameMusicScene.method("InitTimer", 1).virtualAddress, {
        onEnter(args) {
            if (!battleSong()) return;
            guard("timer-extend", () => {
                scratch.writePointer(args[1]);
                scratch.add(8).writePointer(args[2]);
                const current = readDecimal(scratch);
                const required = battleDuration() + 30;
                if (required > current) {
                    const target = Math.ceil(required);
                    writeDecimal(scratch, target);
                    args[1] = scratch.readPointer();
                    args[2] = scratch.add(8).readPointer();
                    log({ t: "timer-extend", from: current, to: target });
                }
            });
        }
    });
}
