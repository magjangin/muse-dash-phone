// 노트가 부르는 애니메이션 이름 (액션 계약). 새 스켈레톤에 이 이름이 다 있어야 노트 스킨을 씌운다(spineSkin.ts에서 분리).
import { ARRAY_DATA, ARRAY_LENGTH } from "../il2cpp.js";
import { readIl2CppString } from "../native.js";

// 필드 오프셋 (dump.cs)
const SAC_ACTION_DATA = 0x78, SAC_FEVER_ACTION_DATA = 0x80;   // SpineActionController.SkeletActionData[] (struct 배열)
const ACTION_DATA_SIZE = 0x28, ACTION_IDX = 0x18;              // SkeletActionData.actionIdx string[]

function collectStringArray(p: NativePointer, out: Set<string>): void {
    if (p.isNull()) return;
    const n = p.add(ARRAY_LENGTH).readU32();
    for (let i = 0; i < n; i++) {
        const text = readIl2CppString(p.add(ARRAY_DATA + i * 8).readPointer());
        if (text && text.length > 0) out.add(text);
    }
}

export function requiredAnimations(sac: Il2Cpp.Object): string[] {
    const out = new Set<string>();
    for (const off of [SAC_ACTION_DATA, SAC_FEVER_ACTION_DATA]) {
        const arr = sac.handle.add(off).readPointer();
        if (arr.isNull()) continue;
        const n = arr.add(ARRAY_LENGTH).readU32();
        for (let i = 0; i < n; i++) {
            collectStringArray(arr.add(ARRAY_DATA + i * ACTION_DATA_SIZE + ACTION_IDX).readPointer(), out);
        }
    }
    return [...out];
}
