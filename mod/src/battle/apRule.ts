// ALL PERFECT 판정 규칙 (PC 모드 Core/AccuracyMath.IsAllPerfect 이식).
//
// 왜: 예전 조건(풀콤보 && Great 0 && Miss 0)만으로는 아무것도 치지 않은 판(Perfect 0, 정확도 0%)도 게임이 풀콤보로 보면
// AP 배너가 뜨고 기록에 AP가 남았다(2026-12-07 실기: 입력 없이 끝낸 12노트 판이 fc/ap true). PC는 Cool 0과 실제 정확도
// 100%까지 본다. 판정 수를 못 읽었으면(음수) AP가 아니다.
//
// 게임·Frida에 의존하지 않는다(node로 검사 가능).

/** float 오차를 감안한 100% (PC AllPerfectAccuracyThreshold). */
export const AP_ACCURACY_THRESHOLD = 0.99999;

export function isAllPerfectResult(isFullCombo: boolean, great: number, miss: number, cool: number, accuracy: number): boolean {
    return isFullCombo
        && great === 0
        && miss === 0
        && cool === 0
        && Number.isFinite(accuracy)
        && accuracy >= AP_ACCURACY_THRESHOLD;
}
