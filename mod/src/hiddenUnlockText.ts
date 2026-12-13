// 게임의 히든 해금 데이터(hideMusic 설정의 invokeType / diffIndex)를 곡 선택창에 띄울 한 줄 문구로 바꾼다
// (PC 모드 Core/HiddenUnlockText.cs 이식).
//
// 데이터에 있는 것만 적는다. 정확한 횟수나 "기타"의 내용은 데이터에 없고 게임 로직 안에 있으므로 지어내지 않는다.
// 공식 힌트(hideMusicTip)는 수수께끼형 문구라 쓰지 않는다(PC와 같은 결정).
//
// 게임·Frida에 의존하지 않는다(node로 검사 가능).

/** 게임 enum HideMapInvokeType (dump.cs: None=0, LongPress=1, DifficultySwitch=2, MultiClick=3, Other=4). */
export const INVOKE_NONE = 0;
export const INVOKE_LONG_PRESS = 1;
export const INVOKE_DIFFICULTY_SWITCH = 2;
export const INVOKE_MULTI_CLICK = 3;
export const INVOKE_OTHER = 4;

const PREFIX = "히든 해금: ";

/** 게임의 난이도 번호(MusicInfo.difficulty1~5의 숫자)를 버튼 이름으로. 0 이하(데이터상 -1)는 난이도 버튼이 대상이 아니라 null. */
export function describeButton(diffIndex: number): string | null {
    switch (diffIndex) {
        case 1: return "Easy";
        case 2: return "Hard";
        case 3: return "Master";
        default: return diffIndex > 0 ? `${diffIndex}번 난이도` : null;
    }
}

/**
 * 곡 하나의 해금 조건 문구. 히든이 없는 곡(None)은 null.
 * 게임 업데이트로 모르는 방식 값이 생겨도 숨기지 않고 번호를 그대로 보여 준다.
 */
export function describeHiddenUnlock(invokeType: number, diffIndex: number): string | null {
    const button = describeButton(diffIndex);
    switch (invokeType) {
        case INVOKE_NONE:
            return null;
        case INVOKE_MULTI_CLICK:
            return PREFIX + (button !== null ? `${button} 버튼 여러 번 연타` : "여러 번 연타 (난이도 버튼 아님)");
        case INVOKE_LONG_PRESS:
            return PREFIX + (button !== null ? `${button} 버튼 길게 누르기` : "길게 누르기 (난이도 버튼 아님)");
        case INVOKE_DIFFICULTY_SWITCH:
            return PREFIX + (button !== null ? `난이도 전환 조작 (${button} 버튼)` : "난이도 전환 조작");
        case INVOKE_OTHER:
            return PREFIX + "특수 조건 (곡마다 다름)";
        default:
            return PREFIX + `알 수 없는 방식 (invokeType=${invokeType})`;
    }
}

/** 모드가 만든 가상 곡(1999-N)은 게임 히든 데이터에 없다. */
export function isGuideCandidate(uid: string | null | undefined): boolean {
    return !!uid && !uid.startsWith("1999-") && !uid.startsWith("1998-");
}
