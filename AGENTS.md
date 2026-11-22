# muse-dash-phone — 인수인계 문서 (AGENTS.md)

> 작성일 2026-11-15. 폴더의 코드·프로젝트 파일·기존 문서와 실제 게임 설치 폴더(Steam `.acf`, `UnityPlayer.dll`, `MelonLoader.dll`)를 읽어 정리했다.
> 이 문서 작성 시점에 인게임 재검증은 하지 않았다. **"실측"** 표시는 디스크에서 직접 읽은 값, **"미확인"**은 다음 세션에서 확인할 항목이다.

## 0. 프로젝트 개요

- **무엇인가:** Muse Dash Android에서 BMS 커스텀 차트를 플레이하는 모드. PC용 muse-dash-test(MelonLoader) 파이프라인을 루팅 없이 Frida Gadget + TypeScript(frida-il2cpp-bridge)로 이식. 소스 `mod/src/`, 문서 `docs/`.
- **종류:** 게임 모드
- **최근 수정일(파일 기준):** 2026-11-15
- **git 원격:** `H:\local-repos\muse-dash-phone.git`
- **최근 커밋:**
  - `632b71d Merge pull request #15 from magjangin/perf/hp-text`
  - `a649b0c perf(mod): cache HP-text targets; document every source file`
  - `2666dab Merge pull request #14 from magjangin/feat/hp-text`
  - `b0f1352 feat(mod): show "made in 화영왕" on the HP bar in custom-chart battles`
  - `c34eb46 Merge pull request #13 from magjangin/perf/ready-go-hitch`
- **먼저 읽을 기존 문서:**
  - [README.md](README.md)
  - [docs\ARCHITECTURE.md](docs/ARCHITECTURE.md)
  - [docs\BUILD_CLONE.md](docs/BUILD_CLONE.md)
  - [docs\modder_cookbook_step_by_step.md](docs/modder_cookbook_step_by_step.md)
  - [docs\modder_guide_frida_gadget.md](docs/modder_guide_frida_gadget.md)
  - [docs\modder_study_roadmap_cs_to_ts.md](docs/modder_study_roadmap_cs_to_ts.md)
  - [docs\paper_frida_gadget_android_modding.md](docs/paper_frida_gadget_android_modding.md)
  - [docs\termux_install.md](docs/termux_install.md)

## 1. 게임 버전 및 고정 여부

- 대상 게임 설치 폴더를 찾지 못했다(**미확인**). 게임 경로를 확인한 뒤 이 항목을 채울 것.

## 2. 런타임 백엔드 및 디컴파일 경로

- 대상 게임 백엔드: **미확인**(게임 폴더를 찾지 못함)
- 디컴파일본은 이 폴더에 없다. Mono는 `ilspycmd`로 `<Game>_Data/Managed/Assembly-CSharp.dll`을, Il2Cpp는 `MelonLoader/Il2CppAssemblies/`를 SignatureDumper로 덤프해서 본다.

## 3. 설계 의도와 우회 사유 (Rationale)

코드 주석과 기존 문서에서 작성자가 남긴 의도·주의 문장을 그대로 옮겼다(파일:줄).

- `README.md:27` — 커스텀 Spine 스킨** — `files/skin test/character/`(캐릭터·고스트, 모든 곡)와 `files/skin test/note/`(노트, 크리스마스 곡만)에 Spine 3.8 JSON 세트(`이름.json`·`.atlas`·`.png`)를 넣으면 배틀에서 씌웁니다. 아래 "커스텀 스킨 넣기" 참고.
- `README.md:183` — 곡 폴더 안의 `.bms`만 받습니다. 파일이 없거나 값이 잘못되면 `mod.log`에 이유를 남기고 기본 채보를 씁니다.
- `README.md:220` — 파일 세 개와 폴더 이름이 같아야 하고, `.atlas` 첫 줄의 페이지 이름이 PNG 이름과 맞아야 합니다. 형식이 맞지 않으면 게임이 죽지 않도록 그 세트를 건너뛰고 `mod.log`에 `skin-bad-files`로 이유를 남깁니다.
- `README.md:221` — 폴더는 PC에서 `adb push`로 넣으세요. 폰 안에서 만든 폴더는 권한 때문에 모드가 못 읽을 수 있습니다.
- `README.md:275` — Muse Dash © PeroPeroGames. 본 프로젝트는 순수 연구 및 오프라인 커스텀 플레이 목적의 비공식 팬 프로젝트입니다.
- `docs\ARCHITECTURE.md:8` — 아래 RVA는 6.8.0(versionCode 632) arm64 전용입니다. 앱이 업데이트되면 전부 다시 찾아야 합니다. 대부분은 bridge가 **이름으로** 찾기 때문에(`probe.ts`가 이름 ↔ RVA를 대조해 로그에 남김) 숫자 RVA는 일부 모듈만 씁니다.
- `docs\ARCHITECTURE.md:90` — `MusicData`, `NoteConfigData`, `MusicConfigData`, `MusicExInfo`는 **struct**입니다(PC 6.7.0의 박싱 함정 없음). `List<MusicData>._items`는 0x160바이트 원소 배열이라, 새 배열을 만들어 `_items`(0x10)/`_size`(0x18)/`_version`(0x1C)을 바꿉니다. 배열 데이터는 +0x20
- `docs\ARCHITECTURE.md:91` — MusicData: objId 0, tick 4, configData 0x18, noteData 0x50, isLongPressing 0x110, doubleIdx 0x114, isDouble 0x120, isLongPressEnd 0x121, longPressPTick 0x124, endIndex 0x134, dt 0x138, longPressNum 0x148, showTick 0x14C.

## 4. 핵심 훅 시그니처와 주입 파이프라인

- Harmony 특성/`AccessTools` 호출이 자동 수집에 잡히지 않았다. `OnInitializeMelon`/`OnSceneWasLoaded` 등에서 직접 처리하는지 소스를 확인할 것.
- **주요 소스 파일(큰 순):**
  - `mod\src\chart\inject.ts`
  - `mod\src\chart\spec.ts`
  - `mod\src\spine\index.ts`
  - `mod\src\records.ts`
  - `mod\src\tag\index.ts`
  - `mod\src\audio\clips.ts`
  - `mod\src\audio\index.ts`
  - `mod\src\spine\build.ts`
  - `mod\src\safety.ts`
  - `mod\src\bms\parser.ts`
  - `mod\src\bms\wav.ts`
  - `mod\src\customChart.ts`

## 5. 시도했다가 실패한 것들 (Dead Ends)

코드 주석과 기존 문서에서 실패·크래시·금지 관련 문장을 그대로 옮겼다(파일:줄). 같은 방법을 다시 시도하기 전에 해당 위치를 읽을 것.

- `README.md:19` — BGA 배경 비디오 재생** — Unity 모듈 스트리핑을 우회하는 Android 네이티브 하드웨어 가속 VideoView 오버레이로 곡 폴더 내 `.mp4` 자동 재생.
- `README.md:20` — 피버 충전 제어 (Fever)** — `피버충전금지` 옵션으로 피버 발동 차단 가능.
- `README.md:69` — 게임 버전 6.8.0 (versionCode 632), arm64 전용**입니다. 다른 버전에선 메모리 주소가 달라 동작하지 않습니다. Play 스토어에서 **Muse Dash 자동 업데이트를 반드시 꺼 두세요**.
- `README.md:219` — Spine **3.8** 에디터에서 **JSON**으로 내보낸 파일만 읽습니다(`.skel` 바이너리는 안 됨). 배율은 원본 × 2입니다(원본 `.skel`을 가져와 고친 스킨은 좌표가 절반이 되는 관행, PC 모드와 같음).
- `docs\ARCHITECTURE.md:98` — 앨범 json 번호(m_AlbumIndex)는 숙주 것을 그대로 둡니다.** PC처럼 2000을 넣으면 `ALBUM2000` 로드 예외로 프로세스가 죽습니다.
- `docs\ARCHITECTURE.md:99` — 음악 키(music)도 숙주 것을 둡니다.** 가상 키를 넣으면 게임이 번들 다운로드를 시도해 "데이터 다운로드를 실패했어요"가 뜹니다. 배틀에서 숙주 키로 로드될 때 현재 곡이 커스텀이면 곡 폴더 OGG로 바꿉니다.
- `docs\ARCHITECTURE.md:111` — 원본이 관리 예외를 던질 수 있으면 `Interceptor.attach` 대신 원본을 부르지 않는 `Interceptor.replace`를 씁니다. 관리 예외가 Frida attach 프레임을 지나가면 `Il2CppExceptionWrapper`로 abort됩니다.
- `docs\ARCHITECTURE.md:112` — 관리 코드 호출은 bridge `invoke`로 합니다(예외를 JS 오류로 바꿔 줌). 각 기능은 `guard()`로 감싸 하나가 실패해도 나머지는 돕니다. 프레임 콜백도 실패하면 그 기능만 끕니다.

## 6. 빌드 명령 및 배포 경로

- `mod\package.json`: 해당 폴더에서 `npm install` 후 scripts 사용
- 빌드/배포 스크립트: `install\install-termux.sh`, `install\install.bat`, `install\install.ps1`

## 7. 다음 작업자에게

- 작업 전 기존 문서(0절)부터 읽는다.
- 인게임 동작을 확인하면 3·5절의 **미확인** 항목을 실제 내용으로 바꾼다.
