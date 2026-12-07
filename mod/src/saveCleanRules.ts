// 세이브 저장 직전 가상 곡 흔적을 지울 목록과 시점 규칙 (PC 모드 Patches/Save/DataManagerSavePatch.cs 이식).
//
// 왜: 커스텀 곡(1999-N)을 치면 게임이 Achievement·Account 안의 목록(최고 기록, 클리어 목록, 최근 곡 등)에 그 uid를 넣는다.
// 그대로 저장되면 모드를 뺀 뒤 없는 곡을 가리키는 세이브가 남는다. 예전 Android 코드는 SingletonDataObject에 없는
// GetVariable을 불러 목록 정리가 처음부터 한 번도 돌지 않았다(2026-12-07 기기 로그: save-clean-achievement-error,
// save-cleaned 0회). PC처럼 fields 사전과 IValue.get_result로 읽는다.
//
// 게임·Frida에 의존하지 않는다(node로 검사 가능).

/** 원소가 IData이고 fields["uid"]가 곡 uid인 Achievement 목록. */
export const ACHIEVEMENT_DATA_LISTS = ["highest", "recentPassLevelData", "fail_count"] as const;
/** 원소가 곡 uid 문자열인 Achievement 목록. */
export const ACHIEVEMENT_STRING_LISTS = ["easy_pass", "hard_pass", "master_pass", "full_combo_music"] as const;
/** 원소가 uid 문자열인 Account 목록. */
export const ACCOUNT_STRING_LISTS = ["History", "ForceSelectedHistory", "Collections", "Hides", "UnlockMasters", "UnlockAlbums"] as const;
/** 원소가 IData이고 fields["uid"]가 uid인 Account 목록. */
export const ACCOUNT_DATA_LISTS = ["Brightnesses", "LevelConfig", "UnlockStages"] as const;

/** 모드가 만든 uid(1999-N 곡, 1999-0 앨범, 옛 1998-N)인지. 필드 키처럼 앞에 다른 글자가 붙은 경우도 본다. */
export function isVirtualContentId(id: string | null | undefined): boolean {
    if (!id) return false;
    return id.startsWith("1999-") || id.startsWith("1998-") || id.includes("1999-");
}

/**
 * 이번 Save에서 정리할지.
 * 세션 첫 Save(lastCleanedBattles = null)에는 커스텀 판이 없어도 정리한다: 정리가 안 돌던 동안 이미 저장된 흔적을 지우기 위해서다.
 * 그 뒤로는 새 커스텀 판이 끝났을 때만 정리한다(Save마다 목록을 다 훑지 않게).
 */
export function shouldCleanOnSave(customBattles: number, lastCleanedBattles: number | null): boolean {
    if (lastCleanedBattles === null) return true;
    return customBattles > 0 && customBattles !== lastCleanedBattles;
}
