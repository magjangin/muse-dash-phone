// MusicTagManager.RefreshStageDisplayMusics(int tagIndex)의 원본을 막을지 정하는 규칙 (PC 모드 Core/TagRefreshRules.cs 이식).
//
// 왜: 원본은 커스텀 태그(1999)에서 NRE를 내므로 그 번호는 막아야 한다. -1은 "지금 고른 태그"라는 뜻이라 원본이
// m_DbMusicTag.m_CurSelectedTagIndex로 바꿔 쓴다. 예전 패치는 -1을 통째로 막아, 게임이 곡 선택 화면에 들어갈 때 부르는
// 목록 갱신이 무시됐다. 그 결과 재시작 뒤 ALL 태그인데 곡 목록이 0곡("여긴 아무것도 없는 것 같네?")으로 남았다
// (PC 2026-11-27 실측, Android도 같은 증상이 dead-ends.md에 기록돼 있었다). 그래서 -1은 지금 태그가 커스텀일 때만 막는다.
//
// 게임·Frida에 의존하지 않는다(node로 검사 가능).

/** 게임이 "지금 고른 태그"를 뜻할 때 넘기는 값. */
export const CURRENT_TAG = -1;

/**
 * @param tagIndex 원본에 넘어온 인자
 * @param currentTagIndex 지금 고른 태그(m_DbMusicTag.m_CurSelectedTagIndex). 못 읽었으면 null
 * @param customTagIndex 모드의 커스텀 태그 번호(1999)
 * @returns true면 원본을 부르지 않는다
 */
export function shouldSkipTagRefresh(tagIndex: number, currentTagIndex: number | null, customTagIndex: number): boolean {
    if (tagIndex === customTagIndex) return true;
    if (tagIndex !== CURRENT_TAG) return false;
    // 지금 태그를 모르면 예전처럼 막는다(커스텀 태그였다면 원본이 NRE를 내므로 안전한 쪽).
    return currentTagIndex === null || currentTagIndex === customTagIndex;
}
