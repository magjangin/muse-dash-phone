# muse-dash-phone (AGENTS.md)

> 최종 갱신: 2026-12-13 (`v6.8.0-fix9`). 비루팅 Android용 Frida Gadget(`17.24.3`, `script` 모드) + TypeScript(`frida-il2cpp-bridge`, `frida-java-bridge`) 기반 Muse Dash 커스텀 차트 모드 저장소.
> 확인 대상: Play 스토어 Muse Dash Android **6.8.0 (`versionCode 632`, `arm64-v8a`)**, Unity **2019.4.41f1** IL2CPP → Side-by-Side 복제본 `com.prpr.musedash.mod` 실기 검증.

## 핵심 불변 규칙 (Always-On Invariants)

1. **원본 게임·키 파일 커밋 금지:** APK·OBB·`libil2cpp.so`·덤프·디컴파일 코드·서명 키·도너 `libunity.so`는 저장소에 절대 포함하지 않는다(`install/work/` 등 gitignored 경로만 사용).
2. **RVA 검증 게이트 준수:** `mod/src/probe.ts`의 핵심 IL2CPP 메서드 4개 RVA 검증을 통과하지 못하면(`rva-gate-blocked`), RVA 하드코딩 모듈 설치를 건너뛰어야 한다.
3. **IL2CPP 스레드·콜백 안전성:** `Il2Cpp.perform(..., "free")`를 사용하고 게임 스레드 훅 안에서만 IL2CPP를 호출한다. 모든 `Interceptor.replace`용 `NativeCallback`은 `keepCallback()`으로 루팅하고 본문을 `try/catch`로 감싼다.
4. **예외 발생 메서드에 `attach` 금지:** 관리 예외가 Frida `attach` 프레임을 통과하면 `Il2CppExceptionWrapper` abort가 나므로 `Interceptor.replace`로 대체한다.
5. **숙주 에셋 키·세이브 무결성 유지:** `m_AlbumIndex`와 `music` 에셋 키는 숙주 값을 유지하고(`cover`/`demo`만 가상 키), `safety.ts`·`saveSelection.ts`로 저장 시 가상 곡(`1999-*`, `1998-*`)과 선택 상태를 정리한다.
6. **Frida 17 / `CModule` 제약 준수:** `import Java from "frida-java-bridge"`를 명시하고, 파일 탐색은 `File.SEEK_SET`, `CModule` 공유 상태는 `Memory.alloc` + `extern` 포인터, GC 핸들은 교체 시 이전 `GCHandle`을 해제한다.
7. **실시간 로그 경로:** Gadget `script` 모드에서는 `console.log`가 logcat에 출력되지 않으므로 `<MOD_DIR>/mod.log` JSONL을 사용한다.

## 빌드 · 테스트 · 실행

- **모드 번들 빌드 (`mod/`):**
  `cd mod; npm install; npm run build` (`frida-compile src/index.ts -o dist/mod.js -c`)
- **기기 핫리로드:**
  `adb push mod/dist/mod.js /sdcard/Android/data/com.prpr.musedash.mod/files/mod.js`
- **복제 APK 설치:** `install/install.bat` (내부적으로 `install/install.ps1` 실행)
- **로그 확인:** `adb shell cat /sdcard/Android/data/com.prpr.musedash.mod/files/mod.log`

## 상세 문서 라우팅 (docs/handover/)

| 문서 | 다루는 내용 |
| :--- | :--- |
| [environment-and-build.md](docs/handover/environment-and-build.md) | 프로젝트 개요, 6.8.0(632) SHA-256·RVA 게이트, Unity/Frida 버전, 정적 덤프·빌드·배포 |
| [architecture-and-rationale.md](docs/handover/architecture-and-rationale.md) | Side-by-Side 복제, 가상 곡·앨범 규칙, 세이브/랭킹/선택 보호, 오디오·엔진교체 BGA·로그 |
| [hooks-and-pipeline.md](docs/handover/hooks-and-pipeline.md) | Unity 기동 전 동기화, `Il2Cpp.perform` 설치 모듈 목록, 콜백·GC 핸들 안전 규약 |
| [dead-ends.md](docs/handover/dead-ends.md) | MelonLoader, 모듈 옵저버, `attach` 예외, Frida 17/SEEK_CUR, `CModule` 전역변수, 오버레이 BGA 실패 이력 |
| [README.md](README.md) | 저장소 소개 및 빠른 시작 안내 |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | 전체 아키텍처 개요 |
| [BUILD_CLONE.md](docs/BUILD_CLONE.md) | Side-by-Side 복제 APK 빌드 절차 |
| [paper_video_module_transplant.md](docs/paper_video_module_transplant.md) | `VideoModule` 이식 노트 |
