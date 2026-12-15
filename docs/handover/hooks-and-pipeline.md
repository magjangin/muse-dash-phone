# 핵심 훅 시그니처와 주입 파이프라인

## 1. 부팅 및 초기화 시퀀스

1. **Unity 기동 전 (`index.ts`, `libil2cpp.so` 미로드 시):**
   - `restoreCache()` (`patch.632` tar 캐시 복원)
   - `pullFromAssistant()` (Android 11+ `ContentProvider`로 비서 앱 곡·기록 초기화 동기화)
2. **`Il2Cpp.perform(..., "free")`:**
   - 스크립트 스레드를 IL2CPP GC 정지 대상에서 분리(`"free"`)하고 게임 스레드 훅 안에서만 IL2CPP를 호출한다.
   - `probe()`로 RVA 검증 후 다음 모듈을 설치한다:
     `safety`, `customChart`, `tag/`, `battle/`, `ghost`, `hitpoints`, `progress`, `hpText`, `autoplay`, `allPerfect`, `fever`, `christmas`, `spine/`, `records`, `config`, `watchdog`, `perf`.

## 2. 메모리·콜백 안전 규약

- `Interceptor.replace`에 넘기는 모든 `NativeCallback`은 반드시 `keepCallback()`(`log.ts`)으로 모듈 수명 동안 루팅하고, 콜백 본문은 `try/catch`로 감싸 예외가 Frida 프레임을 넘어 `abort`되지 않게 한다.
- `CModule`에 넘기는 `Memory.alloc` 포인터(`engineSwap.ts`)와 `Il2Cpp.Object`/`Il2Cpp.Array` GC 핸들은 모듈 변수로 고정하고 교체 시 이전 `GCHandle`을 해제한다.
