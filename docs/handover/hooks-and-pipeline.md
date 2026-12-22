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

## 3. 알려진 문제 (2026-12-22 점검, 미수정)

규칙 테스트 452건 통과, 소스를 다시 빌드한 결과가 `v6.8.0-fix9` 배포 때의 `dist/mod.js`와 같다. 실기 없이 코드를 읽어 찾았다.

- **같은 크기로 고친 곡 파일은 안 옮겨진다:** `hwa/assistant.ts`가 크기만 비교한다(`regularFileSize(destPath) === f.size`). 채보에서 숫자 하나만 바꾸면 크기가 같아 옛 파일로 플레이된다. 비서 앱 `SongProvider`는 `mtime` 열도 이미 주므로, 복사할 때 `setLastModified`로 맞추고 함께 비교하면 된다. 그 전까지는 게임 쪽 `files/hwa/<곡>`을 지우고 다시 켠다.
- **곡 폴더 안에서 지우거나 이름을 바꾼 파일이 게임 쪽에 남는다:** 폴더째 사라진 곡만 정리한다. 이름을 바꾼 BMS가 둘 다 남으면 기본 채보로 옛 파일이 골라질 수 있다.
- **비서 앱이 빈 목록을 주면 가져온 곡이 모두 지워진다:** `SongProvider`는 `/MuseDash/hwa`를 못 읽을 때(모든 파일 접근 권한 해제 등)도 오류가 아니라 빈 목록을 준다. 그러면 `.from_assistant` 표시가 있는 폴더가 전부 삭제된다. 원본은 비서 앱 쪽에 남아 다음 정상 동기화 때 다시 복사되지만, 그동안 커스텀 곡이 0곡이 된다. 빈 목록이면 삭제를 건너뛰는 편이 안전하다.
- **`mod.log`는 크기 제한이 없다:** 이어 쓰기만 하므로 오래 쓰면 계속 커진다. 시작할 때 일정 크기를 넘으면 `mod.log.1`로 넘기면 된다.
