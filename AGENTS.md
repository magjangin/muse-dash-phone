# muse-dash-phone — 인수인계 문서 (AGENTS.md)

> 최종 갱신: 2026-12-13 (`v6.8.0-fix9`).
> 이 문서는 Android용 Frida Gadget + TypeScript 기반 Muse Dash 커스텀 차트 모드 저장소(`muse-dash-phone`)의 실제 구조와 규약을 정리한다.

## 0. 프로젝트 개요

- **대상:** Muse Dash Android (`com.prpr.musedash`) → Side-by-Side 복제본 (`com.prpr.musedash.mod`)
- **방식:** 비루팅 환경에서 `UnityPlayerActivity.onCreate`에 `libfrida-gadget.so`를 주입(`script` 모드, `on_change: "reload"`)하고, TypeScript(`frida-il2cpp-bridge` + `frida-java-bridge`)를 `frida-compile`로 단일 번들 `mod.js`로 빌드해 실행한다.
- **참고 원본:** PC 모드 `magjangin/muse-dash-test`의 BMS 파서·커스텀 태그·가상 곡(`1999-N`)·차트/오디오/BGA/기록/스킨 파이프라인을 이식.
- **저장소 원칙:** 게임 파일(APK·OBB·`libil2cpp.so`·덤프·디컴파일 코드·서명 키·도너 `libunity.so`)은 저장소에 절대 포함하지 않는다.
- **먼저 읽을 문서:**
  - [README.md](README.md)
  - [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
  - [docs/BUILD_CLONE.md](docs/BUILD_CLONE.md)
  - [docs/paper_video_module_transplant.md](docs/paper_video_module_transplant.md)

## 1. 게임 버전 및 고정 여부

- **확인된 대상 빌드:** Play 스토어 Muse Dash Android **6.8.0 (`versionCode 632`)**, **arm64-v8a** (`base.apk` SHA-256: `a5fd972bbb89d8ae05ef86669e63458044bf7a64d745c8817cdd567f7b9b0701`).
- **업데이트 내성:** `mod/src/probe.ts`가 시작 시 핵심 IL2CPP 메서드 4개의 RVA를 대조한다. 불일치하면 `index.ts`가 `rva-gate-blocked` 로그를 남기고 RVA 하드코딩 모듈(`safety`, `custom-chart`, `custom-tag`, `autoplay`, `all-perfect`, `fever`, `records`)의 훅 설치를 건너뛰어 잘못된 기계어 주소 패치를 막는다.

## 2. 런타임 백엔드 및 분석 환경

- **엔진 / 백엔드:** Unity **2019.4.41f1**, **IL2CPP** (ARM64, metadata v24.4).
- **모드 런타임:**
  - Frida Gadget `17.24.3` (`script` 모드: `/storage/emulated/0/Android/data/<package>/files/mod.js`)
  - `frida-il2cpp-bridge` `0.14.0` + `frida-java-bridge` `^7.0.13`
  - 패키지명은 `mod/src/log.ts`가 `/proc/self/cmdline`에서 동적으로 읽어 `install.ps1 -Package` 변경에도 자동 대응한다.
- **정적 분석 경로:** 게임 파일은 기기에서 `adb pull`로 꺼내 `apktool` + `Il2CppDumper`(`lib/arm64-v8a/libil2cpp.so` + `assets/bin/Data/Managed/Metadata/global-metadata.dat`)로 로컬 작업 폴더(`install/work/` 등 gitignored 경로)에서 덤프한다.

## 3. 설계 의도와 우회 사유 (Rationale)

- **Side-by-Side 복제본 (`com.prpr.musedash.mod`):** 정품 앱과 서명 충돌·세이브 유실·스토어 자동 업데이트를 피하기 위해 `AndroidManifest.xml`의 `package`, `authorities`, `host`, `taskAffinity`, `permission`을 복제 패키지명으로 바꾼다(`install/install.ps1`).
- **가상 곡(`1999-N`) & 가상 앨범(`1999-0`):**
  - `m_AlbumIndex`(ALBUM 번호)는 숙주 값을 유지한다. `2000` 등으로 바꾸면 `ALBUM2000` 로드 예외로 앱이 `abort`된다.
  - `music` 에셋 키는 숙주 값을 유지한다(`LoadFromName`에서 커스텀 배틀 중일 때만 곡 폴더 OGG로 치환). 가상 키를 쓰면 게임이 핫픽스 번들 다운로드를 시도하다 실패한다.
  - `cover`/`demo`만 `hwa_cover_1999-N` / `hwa_demo_1999-N` 키를 쓰고, 태그 아이콘은 `file://` URL을 넘긴다.
- **세이브·랭킹 보호 (`safety.ts`):** `StatisticsManager.UploadScore`, `GameAccountSystem.Synchronize`를 차단한다. `DataManager.Save` 직전(세션 첫 Save와 커스텀 곡 판이 끝난 뒤) 가상 키(`1999-*`, `1998-*`)와 Achievement(`highest`·`recentPassLevelData`·`fail_count`·`*_pass`·`full_combo_music`)·Account(`History`·`Collections`·`UnlockStages` 등) 목록의 가상 곡 항목을 지운다. `SingletonDataObject`에는 `GetVariable`이 없으므로 `fields` 사전 + `IValue.get_result`로 읽는다(fix7까지는 이 때문에 목록 정리가 한 번도 돌지 않았다).
- **세이브 '마지막 선택' 보호 (`saveSelection.ts`):** 커스텀 곡을 고른 채 저장되면 모드를 뺀 게임이 없는 곡을 가리키고, 모드로 다시 켜도 커스텀 태그로 시작하면 '실험 모드' 목록이 빈 채로 뜬다. 그래서 저장 때만 공식 값으로 바꿔 쓰고 메모리 값은 그대로 둔다. 시작 때 커스텀 선택으로 되돌리는 건 그 빈 목록만 되살리므로 하지 않는다. 시작 경로는 `DataManager.Init`(→ `FixSave`)이며 `Load`는 불리지 않는다. 기본 태그는 PC의 0이 아니라 ALL(1)이다. 이 빌드에서 0은 '즐겨찾기'라 비어 있으면 빈 화면이 뜬다.
- **히든 해금 안내 (`hiddenGuide.ts`):** 새로 만든 `GameObject`는 Default 레이어라 UI 레이어만 그리는 곡 선택 카메라(Camera_2D)에 안 그려진다. 아티스트 글자의 레이어를 따른다.
- **커스텀 BGM & 미리듣기 (`audio/`):** 미리듣기는 끝 OGG 페이지 `granule`에서 길이를 읽고(`ogg.ts`) 백그라운드로 페이지를 훑어(`warmAll`) 스트리밍 클립을 조립한다. 본곡은 `PnlPreparation.OnEnable`에서 백그라운드 전체 디코드(`backgroundDecode`)를 시작해 정확한 `timeSamples` 시크를 보장한다.
- **엔진 교체 BGA (`engineSwap.ts` + `videoBga.ts`):** 정품 `libunity.so`는 `VideoModule`이 스트리핑돼 있어 예전 `bga.ts`의 `MediaPlayer` 오버레이는 꺼 두었다가 안 쓰는 코드로 지웠다(2026-12-04, 공개본에서만). 같은 버전(2019.4.41f1)의 미스트리핑 `libunity.so`로 교체한 APK에서만 `engineSwap.ts`(`scripting_method_invoke` NULL 가드 CModule)와 `videoBga.ts`(C# 래퍼 없는 네이티브 `VideoPlayer` → `RenderTexture` → `Camera_2D` `RawImage`)가 동작한다.
- **실시간 로그 (`log.ts`):** Gadget `script` 모드에서는 `console.log`가 logcat에 출력되지 않으므로 `<MOD_DIR>/mod.log`에 JSONL 한 줄씩 기록한다.

## 4. 핵심 훅 시그니처와 주입 파이프라인

1. **Unity 기동 전 (`index.ts`, `libil2cpp.so` 미로드 시):** `restoreCache()` (`patch.632` tar 캐시 복원) → `pullFromAssistant()` (Android 11+ `ContentProvider`로 비서 앱 곡·기록 초기화 동기화).
2. **`Il2Cpp.perform(..., "free")`:**
   - 스크립트 스레드를 IL2CPP GC 정지 대상에서 분리(`"free"`)하고 게임 스레드 훅 안에서만 IL2CPP를 호출한다.
   - `probe()`로 RVA 검증 후 `safety`, `customChart`, `tag/`, `battle/`, `ghost`, `hitpoints`, `progress`, `hpText`, `autoplay`, `allPerfect`, `fever`, `christmas`, `spine/`, `records`, `config`, `watchdog`, `perf` 설치.
3. **메모리·콜백 안전 규약:**
   - `Interceptor.replace`에 넘기는 모든 `NativeCallback`은 반드시 `keepCallback()`(`log.ts`)으로 모듈 수명 동안 루팅하고, 콜백 본문은 `try/catch`로 감싸 예외가 Frida 프레임을 넘어 `abort`되지 않게 한다.
   - `CModule`에 넘기는 `Memory.alloc` 포인터(`engineSwap.ts`)와 `Il2Cpp.Object`/`Il2Cpp.Array` GC 핸들은 모듈 변수로 고정하고 교체 시 이전 `GCHandle`을 해제한다.

## 5. 시도했다가 실패한 것들 (Dead Ends)

- **MelonLoader / LemonLoader:** Android 11+ / Unity 2019.4.41f1 이 빌드에서 부팅 크래시 → Frida Gadget 채택.
- **`Il2Cpp.perform` 모듈 옵저버:** 기기 링커 `SIGABRT` 유발 → `setInterval`로 `libil2cpp.so` 로드 폴링 후 `Il2Cpp.perform`.
- **예외가 날 수 있는 메서드에 `Interceptor.attach`:** 관리 예외가 Frida `attach` 프레임을 통과하면 `Il2CppExceptionWrapper` abort 발생 → `Interceptor.replace`로 원본을 대체.
- **Frida 17 전역 `Java` / `SEEK_CUR`:** Frida 17은 `import Java from "frida-java-bridge"` 필요, `File.seek(..., File.SEEK_CUR)`는 버퍼 위치 오차 → `File.SEEK_SET` 사용.
- **`CModule` 전역 변수 쓰기:** TinyCC 전역 변수는 읽기 전용 페이지에 놓여 `SIGSEGV` → JS `Memory.alloc` + `extern` 포인터 전달.
- **MediaPlayer + `TextureView` / `SurfaceView` 오버레이 BGA:** Unity 창은 하드웨어 가속이 꺼져 `TextureView` 표면이 생기지 않고, `SurfaceView`는 노트를 가려 `BGA_PLAYBACK = false`로 비활성화.

## 6. 빌드 명령 및 배포 경로

- **모드 번들 빌드 (`mod/`):**
  ```powershell
  cd mod
  npm install
  npm run build   # frida-compile src/index.ts -o dist/mod.js -c
  ```
- **기기 핫리로드:**
  ```powershell
  adb push mod/dist/mod.js /sdcard/Android/data/com.prpr.musedash.mod/files/mod.js
  ```
- **PC 원클릭 복제 APK 설치:** `install/install.bat` (내부적으로 `install/install.ps1` 실행)
- **로그 확인:** `adb shell cat /sdcard/Android/data/com.prpr.musedash.mod/files/mod.log`
