# 설계 의도와 우회 사유 (Rationale)

- **Side-by-Side 복제본 (`com.prpr.musedash.mod`):** 정품 앱과 서명 충돌·세이브 유실·스토어 자동 업데이트를 피하기 위해 `AndroidManifest.xml`의 `package`, `authorities`, `host`, `taskAffinity`, `permission`을 복제 패키지명으로 바꾼다(`install/install.ps1`).
- **가상 곡(`1999-N`) & 가상 앨범(`1999-0`):**
  - `m_AlbumIndex`(ALBUM 번호)는 숙주 값을 유지한다. `2000` 등으로 바꾸면 `ALBUM2000` 로드 예외로 앱이 `abort`된다.
  - `music` 에셋 키는 숙주 값을 유지한다(`LoadFromName`에서 커스텀 배틀 중일 때만 곡 폴더 OGG로 치환). 가상 키를 쓰면 게임이 핫픽스 번들 다운로드를 시도하다 실패한다.
  - `cover`/`demo`만 `hwa_cover_1999-N` / `hwa_demo_1999-N` 키를 쓰고, 태그 아이콘은 `file://` URL을 넘긴다.
- **세이브·랭킹 보호 (`safety.ts`):** `StatisticsManager.UploadScore`, `GameAccountSystem.Synchronize`를 차단한다. `DataManager.Save` 직전(세션 첫 Save와 커스텀 곡 판이 끝난 뒤) 가상 키(`1999-*`, `1998-*`)와 Achievement(`highest`·`recentPassLevelData`·`fail_count`·`*_pass`·`full_combo_music`)·Account(`History`·`Collections`·`UnlockStages` 등) 목록의 가상 곡 항목을 지운다. `SingletonDataObject`에는 `GetVariable`이 없으므로 `fields` 사전 + `IValue.get_result`로 읽는다(fix7까지는 이 때문에 목록 정리가 한 번도 돌지 않았다).
- **세이브 '마지막 선택' 보호 (`saveSelection.ts`):** 커스텀 곡을 고른 채 저장되면 모드를 뺀 게임이 없는 곡을 가리키고, 모드로 다시 켜도 커스텀 태그로 시작하면 '실험 모드' 목록이 빈 채로 뜬다. 그래서 저장 때만 공식 값으로 바꿔 쓰고 메모리 값은 그대로 둔다. 시작 때 커스텀 선택으로 되돌리는 건 그 빈 목록만 되살리므로 하지 않는다. 시작 경로는 `DataManager.Init`(→ `FixSave`)이며 `Load`는 불리지 않는다. 기본 태그는 PC의 0이 아니라 ALL(1)이다. 이 빌드에서 0은 '즐겨찾기'라 비어 있으면 빈 화면이 뜬다.
- **히든 해금 안내 (`hiddenGuide.ts`):** 새로 만든 `GameObject`는 Default 레이어라 UI 레이어만 그리는 곡 선택 카메라(`Camera_2D`)에 안 그려진다. 아티스트 글자의 레이어를 따른다.
- **커스텀 BGM & 미리듣기 (`audio/`):** 미리듣기는 끝 OGG 페이지 `granule`에서 길이를 읽고(`ogg.ts`) 백그라운드로 페이지를 훑어(`warmAll`) 스트리밍 클립을 조립한다. 본곡은 `PnlPreparation.OnEnable`에서 백그라운드 전체 디코드(`backgroundDecode`)를 시작해 정확한 `timeSamples` 시크를 보장한다.
- **엔진 교체 BGA (`engineSwap.ts` + `videoBga.ts`):** 정품 `libunity.so`는 `VideoModule`이 스트리핑돼 있어 예전 `bga.ts`의 `MediaPlayer` 오버레이는 꺼 두었다가 안 쓰는 코드로 지웠다(2026-12-04, 공개본에서만). 같은 버전(2019.4.41f1)의 미스트리핑 `libunity.so`로 교체한 APK에서만 `engineSwap.ts`(`scripting_method_invoke` NULL 가드 CModule)와 `videoBga.ts`(C# 래퍼 없는 네이티브 `VideoPlayer` → `RenderTexture` → `Camera_2D` `RawImage`)가 동작한다.
- **실시간 로그 (`log.ts`):** Gadget `script` 모드에서는 `console.log`가 logcat에 출력되지 않으므로 `<MOD_DIR>/mod.log`에 JSONL 한 줄씩 기록한다.
