// 게임의 난이도 값 두 가지 (PC 모드 CustomRecordStore.ResolveBattleDifficulty / ResolveSelectedDifficulty).
// 게임은 배틀 씬을 준비할 때(DBBattleStage.AwakeInit) BattleHelper.GetNoteJsonName(out m_MapDifficulty)로 값을 채운다.
// 그래서 m_MapDifficulty는 곡 선택 화면에서 탭을 바꿔도 다음 배틀 전까지 그대로다. 메뉴에서는 탭 칸을 직접 읽어야 한다.
import { dbBattleStage, dbMusicTag, gameClass } from "../il2cpp.js";

let getBattleDiffMethod: Il2Cpp.Method<number> | null = null;
let getSelectedDiffMethod: Il2Cpp.Method<number> | null = null;

/** 이번 배틀에서 실제로 불러온 난이도. 배틀 진입 후(채보 주입·보스·승리 기록)에 쓴다. 못 구하면 1. */
export function battleDifficulty(): number {
    const stage = dbBattleStage();
    if (!stage) return 1;
    getBattleDiffMethod ??= gameClass("Assets.Scripts.Database.DBBattleStage").method<number>("get_selectedDifficulty");
    // @ts-ignore bind
    return (getBattleDiffMethod.bind(stage) as Il2Cpp.Method<number>).invoke();
}

/** 곡 선택·준비 화면에서 지금 고른 난이도 탭. 메뉴의 기록 표시에 쓴다. 값이 없으면 battleDifficulty. */
export function selectedDifficulty(): number {
    const tag = dbMusicTag();
    let selected = 0;
    if (tag) {
        getSelectedDiffMethod ??= gameClass("Assets.Scripts.Database.DBMusicTag").method<number>("get_selectedDiffTglIndex");
        // @ts-ignore bind
        selected = (getSelectedDiffMethod.bind(tag) as Il2Cpp.Method<number>).invoke();
    }
    return selected > 0 ? selected : battleDifficulty();
}
