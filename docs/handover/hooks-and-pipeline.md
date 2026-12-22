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

## 3. 비서 앱 동기화·로그 (2026-12-22 수정, 실기 미확인)

2026-12-22 점검에서 코드를 읽어 찾은 4건을 같은 날 고쳤다. 규칙 테스트 475건과 빌드는 통과했고, **폰이 없어 실기는 아직 하지 않았다**(다음에 폰을 연결하면 아래 순서로 확인).

- **같은 크기로 고친 곡 파일도 옮겨진다:** 전에는 크기만 비교했다. 이제 마지막으로 복사한 원본의 크기·수정 시각을 곡 폴더의 `.from_assistant`에 JSON으로 적어 두고 비교한다(`hwa/assistantRules.ts`의 `needsCopy`). 복사본에 `setLastModified`를 걸지 않는 이유: `Android/data`에서는 기기에 따라 조용히 실패할 수 있다. 옛 버전이 만든 빈 표시 파일은 "기록 없음"으로 보고, 복사 뒤에 원본이 바뀐 파일만 다시 받는다.
- **지우거나 이름을 바꾼 파일이 게임 쪽에서도 정리된다:** 기록에 있는데 원본 목록에 없는 파일만 지운다. 사용자가 직접 넣은 파일은 기록에 없어 남는다. 저장소가 대소문자를 구분하지 않으므로 대소문자만 바뀐 이름은 지우지 않는다(지우면 하나뿐인 파일이 사라진다). 그 곡의 복사가 하나라도 실패했으면 다음 부팅으로 미룬다. **옛 버전이 이미 남긴 찌꺼기는 기록이 없어 자동으로 안 지워진다** → 그 곡 폴더를 게임 쪽에서 한 번 지우면 다시 받는다.
- **빈 목록이면 곡을 지우지 않는다:** 비서 앱은 `/MuseDash/hwa`를 못 읽을 때도 빈 목록을 준다. 그래서 곡을 정말 모두 지운 경우에도 게임 쪽 사본은 남는다(로그 `assistant-sync-empty`).
- **받다가 실패해도 옛 파일이 남는다:** `<파일>.part`에 받은 뒤 rename한다.
- **`mod.log`는 4MB를 넘으면 `mod.log.1`로 넘어간다**(옛 `mod.log.1`은 덮어씀, 합쳐서 약 8MB까지).

실기 확인 순서: ① 채보 숫자 하나만 바꿔 재시작 → `assistant-sync`의 `copied` 1 ② BMS 이름 변경 → `assistant-file-removed` ③ 비서 앱의 모든 파일 접근 권한을 끄고 재시작 → `assistant-sync-empty`, 곡 유지 ④ 변경 없이 재시작 → `copied` 0.

## 4. 2026-12-22 2차 점검 (실기 미확인)

- **BMS 셀 폭:** `#WAVETABLE`처럼 `WAV`로 시작하는 다른 헤더가 있으면 셀 폭이 6이 되어 노트가 뭉쳤다(노트 2개 → 1개, 시간도 어긋남). PC 모드는 v0.16.7에서 고쳤는데 이식본에 빠져 있었다. 2·3자리 키만 본다. 규칙 테스트 477건.
- **빌드 도구:** `frida-compile`이 `package.json`에 없어 파이썬 `frida-tools`가 깔린 PC에서만 빌드됐다. 개발 의존성에 넣고, 깨끗한 복사본에서 `npm ci` → `npm run build` 결과가 같은 것을 확인했다.
