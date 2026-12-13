// 세이브 Account의 '마지막 선택' 3개 키가 모드 전용 태그·앨범·곡을 가리킬 때의 규칙 (PC 모드 Core/SaveSelectionRules.cs 이식).
//
// 왜: 커스텀 곡을 고른 채 저장하면 SelectedAlbumTagIndex=1999, SelectedAlbumUid="1999-0",
// SelectedMusicUidFromInfoList="1999-N"이 세이브에 남는다. 모드 없이 시작하면(mod.js가 깨졌거나 뺐을 때) 게임이
// MusicTagManager.InitDatas → RefreshStageDisplayMusics(1999)에서 NRE를 내 곡 선택 화면이 빈 채로 멈춘다(PC 2026-11-20
// 사용자 제보, Player.log). 그래서 디스크에는 바닐라 값을 쓰고, 저장이 끝나면 메모리 값을 되돌린다(PC와 같음).
//
// Android도 다음 시작 때 커스텀 선택을 되살리지 않는다: 모드가 있어도 '실험 모드' 태그로 시작하면 목록이 비어 있었다
// (dead-ends.md, 원본 갱신이 1999에서 NRE를 내 일부러 막기 때문). 마지막으로 고른 공식 곡에서 시작하는 편이 낫다.
//
// 게임·Frida에 의존하지 않는다(node로 검사 가능). node가 .ts를 바로 읽으므로 다른 모듈을 import하지 않는다.

/** 모드가 만든 앨범·곡 uid(1999-N, 옛 1998-N)인지. 선택 값은 uid 그대로라 접두어만 본다(PC CustomContentIds.IsVirtualContent). */
function isVirtualContentId(v: string): boolean {
    return v.startsWith("1999-") || v.startsWith("1998-");
}

export const TAG_INDEX_KEY = "SelectedAlbumTagIndex";
export const ALBUM_UID_KEY = "SelectedAlbumUid";
export const MUSIC_UID_KEY = "SelectedMusicUidFromInfoList";

/** 함께 바꾸는 키. 셋이 서로 맞아야 하므로 하나라도 모드 값이면 셋을 같이 바꾼다. */
export const SELECTION_KEYS = [TAG_INDEX_KEY, ALBUM_UID_KEY, MUSIC_UID_KEY] as const;
export type SelectionKey = typeof SELECTION_KEYS[number];
/** 키 → 문자열로 읽은 값. 못 읽은 키는 없다. */
export type Selection = Partial<Record<SelectionKey, string>>;

/**
 * 바닐라 기본값: ALL 태그, 기본 앨범(music_package_0 = Default Music), 그 앨범의 첫 곡.
 * 태그는 PC가 쓰는 "0"이 아니라 "1"이다: 이 빌드(6.8.0)에서 태그 0은 '즐겨찾기'라 즐겨찾기가 없으면 목록이 빈 채로 열렸다
 * (2026-12-13 실기 화면). ALL을 고르면 m_CurSelectedTagIndex = 1이었다(같은 날 tag-refresh 로그).
 */
export const VANILLA_DEFAULTS: Readonly<Record<SelectionKey, string>> = {
    [TAG_INDEX_KEY]: "1",
    [ALBUM_UID_KEY]: "music_package_0",
    [MUSIC_UID_KEY]: "0-0"
};

/** 이 키의 값이 모드 전용 콘텐츠를 가리키는지. */
export function pointsToModContent(key: string, valueText: string | null | undefined, customTagIndex: number): boolean {
    if (valueText === null || valueText === undefined) return false;
    const v = valueText.trim();
    if (key === TAG_INDEX_KEY) return v === String(customTagIndex);
    if (key === ALBUM_UID_KEY || key === MUSIC_UID_KEY) return isVirtualContentId(v);
    return false;
}

export function anyPointsToModContent(values: Selection, customTagIndex: number): boolean {
    return SELECTION_KEYS.some(k => pointsToModContent(k, values[k], customTagIndex));
}

/** 세 키가 다 있고, 비어 있지 않고, 모두 바닐라 값인지. '마지막 바닐라 선택'으로 기억해도 되는지 판단한다. */
export function isCompleteVanilla(values: Selection, customTagIndex: number): boolean {
    return SELECTION_KEYS.every(k => {
        const v = values[k];
        return v !== undefined && v !== "" && !pointsToModContent(k, v, customTagIndex);
    });
}

/**
 * 디스크에 쓸 바닐라 값. 이번 실행에서 본 마지막 바닐라 선택이 있으면 그것을, 없으면 기본값을 쓴다
 * (모드 없이 켜면 마지막으로 고르던 공식 곡으로 돌아가게).
 */
export function replacementFor(key: SelectionKey, lastVanilla: Selection | null, customTagIndex: number): string {
    const remembered = lastVanilla?.[key];
    if (remembered && !pointsToModContent(key, remembered, customTagIndex)) return remembered;
    return VANILLA_DEFAULTS[key];
}
