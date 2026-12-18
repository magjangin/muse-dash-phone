[한국어](paper_video_module_transplant.md) · [English](../docs-en/paper_video_module_transplant.md) · [日本語](../docs-ja/paper_video_module_transplant.md) · [简体中文](../docs-zh-CN/paper_video_module_transplant.md)

# [기술 논문] 스트리핑된 Unity 비디오 모듈의 안드로이드 이식: 동일 버전 엔진 교체와 C# 래퍼 없는 VideoPlayer 구동

**Transplanting a Stripped Unity Video Module on Android: Same-Version Engine Replacement and Driving VideoPlayer without a Managed Wrapper**

- **저자:** 화평 (화영왕, Muse Dash Archive Project)
- **대상:** *Muse Dash* Android v6.8.0 (versionCode 632), Unity 2019.4.41f1 (changeset `fb553f8fdd6c`), IL2CPP, `arm64-v8a`
- **실험 기기:** Galaxy S21 (SM-G991N), Android 15, Mali-G78, OpenGL ES 3.2 (`maxTextureSize = 16383`)
- **선행 문서:** [비루팅 환경에서 Unity IL2CPP 모바일 게임 모딩의 패러다임 전환](paper_frida_gadget_android_modding.md) (Frida Gadget 주입 구조)
- **날짜:** 2026년 11월 21일 (개정: 2026년 11월 29일)

---

## 요약 (Abstract)

PC판 커스텀 차트 모드는 곡 폴더의 `video.mp4`를 Unity `VideoPlayer`로 배경(BGA, 시네마 모드)에 렌더링한다. 반면 안드로이드판은 빌드 시 엔진 코드 스트리핑(Strip Engine Code)이 적용되어 비디오 모듈이 **관리 코드 층(`UnityEngine.VideoModule`)과 네이티브 엔진 층(`libunity.so`) 모두** 제거되어 있었다. 안드로이드 `MediaPlayer`로 우회한 초기 구현은 하드웨어 가속 비활성화와 브리지 호환성 문제로 한 번도 재생되지 못했고, `SurfaceView`로 수정한 뒤에도 게임 화면의 불투명 RGB565 버퍼 제약 때문에 영상이 노트 **위에** 반투명으로 겹쳐 시인성을 해쳤다.

본 논문은 Mono 게임의 BCL 이식(다른 게임이나 런타임의 라이브러리를 옮겨 심는 기법) 발상을 IL2CPP 모바일 환경으로 확장한 **2계층 엔진 이식(Two-Layer Engine Transplant)** 해법을 제안하고 실증한다. IL2CPP는 AOT 컴파일 구조이므로 새 C# 클래스를 주입할 수 없지만, 엔진 바이너리(`libunity.so`)는 **동일 Unity 버전·동일 changeset의 비스트리핑 공식 런타임**으로 교체할 수 있다. 교체된 엔진이 매 프레임 부재하는 C# 콜백을 호출해 발생하는 크래시는 엔진의 관리 코드 호출 진입점(`scripting_method_invoke`)에 Frida `CModule`(네이티브 C) 기반 NULL 가드를 삽입해 원천 차단했다. 이후 `VideoPlayer` C# 클래스 없이도 도너 디버그 심볼로 확보한 엔진 내부 함수로 네이티브 컴포넌트를 생성하고, `m_CachedPtr`만 채운 가짜 래퍼(Fake Wrapper)를 통해 `il2cpp_resolve_icall`로 23개의 비디오 내부 함수(icall)를 직접 구동했다. 영상 출력은 `RenderTexture`와 `Camera_2D` 최하위 캔버스(`sortingOrder = -100`)로 연결해 모든 스프라이트와 노트 뒤의 진정한 배경 레이어에 배치했다.

실기 검증 결과, 301.49초(1920×1080, 60fps, 10.16 Mbps) 곡 전체 구간에서 BGM 대비 **평균 8~9 ms, 최대 29~41 ms의 A/V 오차와 시크(Seek) 0회**를 달성했다. 게임 스레드 동기화 비용은 0.1초 주기 기준 최대 0.2~1.1 ms로, `MediaPlayer` 게임 스레드 방식(평균 2.6 ms, 최대 20 ms) 대비 대폭 절감되었다. 피버, 일시정지·재개, 실패·재시작, 나가기, 영상 없는 커스텀 곡, 공식 곡 등 전 라이프사이클에서 크래시 없이 정상 동작함을 확인했다.

---

## 1. 문제 정의와 런타임 진단

### 1.1 이중 스트리핑(Two-Layer Stripping)의 실태

Unity 안드로이드 IL2CPP 빌드에서 `Strip Engine Code`가 활성화되면 미사용 엔진 서브시스템이 관리 코드와 네이티브 엔진 두 층에서 동시에 제거된다. *Muse Dash* v6.8.0의 원본 `libunity.so`와 동일 버전 공식 비스트리핑 런타임을 비교한 결과는 다음과 같다.

| 확인 항목 | 게임 원본 `libunity.so` | 동일 버전 공식 런타임 (도너) | 비고 |
| --- | --- | --- | --- |
| 디스크 파일 크기 | 17,971,040 B | 23,354,000 B | +5,382,960 B (메모리 매핑 24,465,408 B) |
| 버전·changeset 문자열 | `2019.4.41f1 (fb553f8fdd6c)` | `2019.4.41f1 (fb553f8fdd6c)` | 완전 일치 |
| 등록된 icall 이름 수 | 4,733개 | 6,092개 | +1,359개 복원 |
| `UnityEngine.Video.VideoPlayer::…` | **0개** | **82개** | 비디오 서브시스템 완전 복원 |
| 디버그 심볼 (`libunity.sym.so`) | 없음 (stripped) | **82,299개** | 내부 C++ 함수 오프셋 특정 가능 |

관리 코드(IL2CPP 메타데이터) 측에서도 `UnityEngine.VideoModule` 어셈블리가 통째로 빠져 있다. 남은 흔적은 `VideoPlayerProxy` 같은 잔여 심볼과 저수준 디코더(`AMediaExtractor`) 일부뿐이어서, C# API 수준에서 `VideoPlayer`를 호출하는 경로는 완전히 막혀 있다.

### 1.2 안드로이드 네이티브 우회(`MediaPlayer`)의 실패와 한계

엔진을 건드리지 않고 안드로이드 `MediaPlayer`로 우회한 두 차례의 시도는 각각 치명적 한계에 부딪혔다.

1. **1차 시도 (`MediaPlayer` + `TextureView`):** 실측 전까지 동작하는 것으로 오인되었으나 실제로는 **한 번도 재생되지 않았다**.
   - Unity `Activity` 창은 하드웨어 가속이 꺼져 있어(`hwAccelerated = false`), `TextureView` 부착 시 `A TextureView or a subclass can only be used with hardware acceleration enabled` 오류와 함께 표면(`SurfaceTexture`)이 생성되지 않아 `prepareAsync` 자체가 호출되지 않았다.
   - Frida 17에서 전역 `Java` 객체가 제거되어 `frida-java-bridge`를 명시적으로 import해야 했다.
2. **2차 시도 (`MediaPlayer` + `SurfaceView` + `SurfaceControl.Transaction.setAlpha`):** 재생 자체는 성공했으나 두 가지 구조적 문제가 남았다.
   - **시인성 붕괴 (Z-Order 역전):** Unity 화면이 불투명 `SurfaceView`이므로 영상을 그 뒤에 둘 수 없고 `setZOrderMediaOverlay(true)`로 위에 겹칠 수밖에 없었다. 하드웨어 가속이 꺼진 창에서는 `View.setAlpha`도 무효화되어 `SurfaceControl.Transaction.setAlpha(0.5)`로 컴포지터 레이어 알파를 강제해야 했다. 그 결과 영상이 노트·판정선 위를 반투명하게 덮어 PC판(배경 쿼드)과 전혀 다른 플레이 경험을 만들었다.
   - **Binder IPC 비용:** `getCurrentPosition`과 `setPlaybackParams`가 안드로이드 미디어 서버로의 Binder IPC이므로, 게임 스레드에서 0.1초마다 호출할 때 **평균 2.6 ms, 최대 20 ms**의 프레임 스파이크가 발생했다. 이를 스크립트 스레드 `setInterval`로 분리해도 게임 스레드 0.3~1.7 ms 외에 스크립트 스레드 쪽 4~6 ms(최대 28~85 ms) 지연과 영상 시작 직후 129 ms 히치가 남았다.

### 1.3 런타임 그래픽 환경 진단 (`bgaProbe.ts`)

"Unity 배경을 투명하게 뚫고 그 아래에 안드로이드 영상을 깐다"는 대안이 가능한지 확인하기 위해, 배틀 진입 첫 프레임에서 렌더 스레드의 `eglSwapBuffers`와 Unity/Android 상태를 직접 계측했다(`48_bga_probe_mod.log`, `50_video_bga_mod.log`).

| 진단 영역 | 실측 항목 | 실측 값 | 설계 함의 |
| --- | --- | --- | --- |
| **EGL / 화면 버퍼** | `configId = 7` | **RGB565 (R5 G6 B5, Alpha 0비트)**, Depth 24, Stencil 8, MSAA 0, `nativeVisualId = 4` | 프레임버퍼에 알파 채널이 없어 투명 구멍 뚫기 원천 불가 |
| **Android 창** | `UnityPlayer` / `SurfaceView` | `hwAccelerated = false`, `isWindowTranslucent = false`, `requestedFormat = 4 (RGB_565)`, 2400×1080 | `TextureView` 불가, `View.setAlpha` 무효 |
| **그래픽스 / 텍스처** | OpenGL ES / `Texture2D` | OpenGL ES 3.2, 멀티스레드 렌더링, `CreateExternalTexture = true`, `GetNativeTexturePtr = false` | 외부 GL 텍스처 포인터 추출 경로 제한 |
| **셰이더 잔존 여부** | 내장 셰이더 조회 | 존재: `Sprites/Default`, `UI/Default`, `Hidden/BlitCopy`, `Spine/Skeleton` / 부재: `Unlit/Texture`, `Unlit/Transparent` | `Unlit/Texture` 쿼드 대신 `UI/Default` 기반 `RawImage` 활용 적합 |
| **씬 카메라·정렬** | `Camera_2D` / `Camera_3D` | `Camera_2D`(depth -1, 직교, SolidColor), `Camera_3D`(depth 0, DepthOnly, 레이어 18) | `Camera_2D` 내부에서 `sortingOrder < -70`으로 배치하면 모든 2D/3D 요소 뒤로 이동 |
| **배경·오브젝트 정렬** | `SceneObjectController` | 배경 `scene_XX`: -70~-27 (렌더러 332개) / 노트: -15~-14 / 보스: -5 | 캔버스 `sortingOrder = -100`이면 완벽한 최하위 배경 확보 |

### 1.4 3가지 접근법 종합 비교

| 비교 항목 | ① MediaPlayer + TextureView | ② MediaPlayer + SurfaceView (오버레이) | ③ 엔진 교체 + Wrapperless VideoPlayer (본 논문) |
| --- | --- | --- | --- |
| 재생 여부 | 불가 (HW 가속 꺼짐 + Frida 17) | 가능 | **가능** |
| 화면 레이어 (Z-Order) | — | 게임 **위** 반투명 겹침 (노트 가림) | 게임 **뒤** 완전한 배경 레이어 (`sortingOrder -100`) |
| 동기화 게임 스레드 비용 | — | 평균 2.6 ms, 최대 20 ms (스레드 분리 시 0.3~1.7 ms) | **최대 0.2~1.1 ms** (순수 네이티브 icall, Binder 없음) |
| 평균 / 최대 A/V 오차 | — | 7~11 ms / 15~25 ms (초기 303 ms) | **8~9 ms / 29~41 ms** (초기 143~177 ms, 시크 0회) |
| APK 바이너리 수정 | 불필요 | 불필요 | `libunity.so` 1개 교체 (+1.9 MB) |

---

## 2. 핵심 원리: IL2CPP에서의 2계층 엔진 이식

Mono 게임의 BCL 이식은 JIT/인터프리터가 런타임에 새 `.dll`을 로드할 수 있기에 성립한다. 반면 IL2CPP 게임은 모든 C# 로직이 `libil2cpp.so`에 정적 컴파일되어 있으므로 새 관리 클래스를 추가할 수 없다. 그러나 Unity 런타임의 경계를 두 층으로 분해하면 해법이 열린다.

1. **네이티브 엔진 층 (`libunity.so`):** Unity가 엔진 버전·changeset마다 미리 빌드해 두는 공용 바이너리이며, 스트리핑은 이 바이너리에서 미사용 모듈을 빼고 재링크하는 과정에 불과하다. 따라서 **동일 버전·동일 changeset의 비스트리핑 공식 `libunity.so`**는 게임의 `libil2cpp.so` ABI와 그대로 맞물린다.
2. **관리 코드 층 (`libil2cpp.so`):** `VideoPlayer` C# 클래스는 영구히 부재한다. 따라서 C# 클래스를 복원하려 하지 않고, **엔진의 C++ 내부 함수로 네이티브 컴포넌트를 직접 생성한 뒤 `m_CachedPtr`만 주입한 가짜 래퍼로 icall을 직접 호출**한다.

```mermaid
flowchart LR
    subgraph Managed["관리 코드 층 (libil2cpp.so - 원본 유지)"]
        GameCS["게임 C# 로직\n(VideoModule 부재)"]
        FakeWrap["가짜 래퍼\nUnityEngine.Behaviour.alloc\nm_CachedPtr = NativeComp*"]
        Resolve["il2cpp_resolve_icall"]
    end

    subgraph GuardLayer["Frida Gadget (mod.js)"]
        CMod["CModule NULL 가드\nInterceptor.replaceFast"]
        SyncCtrl["videoBga.ts\n100ms 비례 동기화 제어"]
    end

    subgraph Native["네이티브 엔진 층 (도너 libunity.so - 비스트리핑)"]
        Invoke["scripting_method_invoke\n(+0x5dc8c0)"]
        NavMesh["NavMeshManager::Update\n(없는 C# 콜백 호출)"]
        Factory["FindTypeByName (+0x41a274)\nAddComponentUnchecked (+0x5039ec)"]
        VP["네이티브 VideoPlayer\n(82개 icall 복원)"]
        RT["RenderTexture\n(1920x1080)"]
    end

    NavMesh -->|"MethodInfo* == NULL"| CMod
    CMod -->|"NULL이면 0 반환\n(초당 ~118회 차단)"| NavMesh
    CMod -->|"정상 메서드 통과"| Invoke
    Invoke --> GameCS

    SyncCtrl -->|"1. 네이티브 컴포넌트 생성"| Factory
    Factory -->|"NativeComp*"| FakeWrap
    SyncCtrl -->|"2. 23개 icall 주소 해석"| Resolve
    Resolve --> VP
    FakeWrap -->|"3. self(m_CachedPtr) 전달"| VP
    VP -->|"프레임 디코드 출력"| RT
```

### 2.1 도너(Donor) 엔진 확보 및 호환성 검증

Unity 공식 배포 서버의 동일 버전 안드로이드 타깃 서포트 설치 파일에서 비스트리핑 런타임을 추출한다.

- **배포 URL:** `https://download.unity3d.com/download_unity/fb553f8fdd6c/TargetSupportInstaller/UnitySetup-Android-Support-for-Editor-2019.4.41f1.exe`
- **무결성·서명:** 351,922,256 B, Authenticode 서명 `'Unity Technologies SF'` 유효 확인
- **추출 방법:** 설치하지 않고 압축 해제(Bandizip)
- **도너 엔진:** `Variations/il2cpp/Release/Libs/arm64-v8a/libunity.so` (23,354,000 B, SHA-256 `50268324…`)
- **디버그 심볼:** `Variations/il2cpp/Release/Symbols/arm64-v8a/libunity.sym.so` (심볼 82,299개)

ABI 호환성은 다음 세 가지로 교차 검증했다.
1. 바이너리 내 버전 문자열과 changeset(`2019.4.41f1 (fb553f8fdd6c)`)이 원본과 완전 일치한다.
2. 같은 폴더에 동봉된 `libmain.so`가 게임 APK 내부의 `libmain.so`와 **바이트 단위로 동일**하다.
3. 동봉된 `libunity.sym.so`를 통해 스트리핑되지 않은 C++ 내부 심볼의 정확한 오프셋과 시그니처를 확인할 수 있다.

### 2.2 APK 리패키징 (`swap_libunity_apk.py`)

`swap_libunity_apk.py`는 기존 Frida Gadget 복제 APK에서 `lib/arm64-v8a/libunity.so` 항목만 도너 파일로 교체한다. 이때 기존 `ZipInfo` 메타데이터(특히 `resources.arsc`의 무압축 저장 및 정렬 속성)를 그대로 보존하고 `META-INF/` 서명 파일만 제거한 뒤, 동일한 테스트 키로 `uber-apk-signer` 재서명을 수행한다. 서명이 유지되므로 `adb install -r` 덮어쓰기 설치 시 기존 세이브와 다운로드 캐시가 그대로 보존된다. 최종 APK 크기는 100,321,614 B(원본 복제본 대비 약 +1.9 MB)이다.

---

## 3. 부팅 안정화: CModule NULL 가드와 이중 무결성 검증

### 3.1 부팅 크래시 원인 분석

비스트리핑 `libunity.so`로 교체한 직후 앱을 실행하면 `UnityMain` 스레드에서 첫 프레임 진입 직후 `SIGSEGV (fault addr 0x4a)`가 발생했다. 도너 심볼(`libunity.sym.so`)로 콜스택을 복원한 결과는 다음과 같다.

```text
nativeRender → UnityPlayerLoop → PlayerLoop → NavMeshManager::Update
  → ScriptingInvocation::Invoke → scripting_method_invoke → (libil2cpp) NULL + 0x4a
```

비스트리핑 엔진은 모든 내장 모듈이 활성화되어 있어 매 프레임 AI(`NavMesh`) 모듈의 C# 콜백을 호출한다. 그러나 게임의 `libil2cpp.so`에는 AI 모듈 C# 메서드가 스트리핑되어 있으므로 `ScriptingMethodPtr`(`MethodInfo*`)가 `NULL`로 전달된다. `0x4a`는 IL2CPP v24 `MethodInfo` 구조체의 `parameters_count` 필드 오프셋으로, `NULL` 포인터를 역참조하다 즉시 크래시한 것이다.

### 3.2 네이티브 CModule NULL 가드 구현

이 문제는 엔진이 관리 코드를 호출하는 단일 관문 `scripting_method_invoke`(`libunity+0x5dc8c0`)에서 `method == NULL`일 때 즉시 `0`을 반환하게 막으면 해결된다.

핵심은 **구현 계층의 선택**이다. 실측 결과(`49_engine_swap_mod.log`) 이 함수는 정상 실행 중에도 매 프레임 수차례 호출되며, NULL로 차단되는 호출만 **10초당 1,181~1,186회(초당 약 118.2회, 누적 20,432회)**에 달한다. 호출자는 예외 없이 단일 지점 `libunity+0x5e0b74`(`ScriptingInvocation::Invoke`)였다. 일반 Frida JS `Interceptor.attach`를 걸면 초당 수백~수천 회 QuickJS/V8 컨텍스트 전환과 락 경합이 발생하므로, [engineSwap.ts](../mod/src/engineSwap.ts)에서는 **Frida `CModule`(ARM64 기계어 컴파일) + `Interceptor.replaceFast`**로 오버헤드를 나노초 수준으로 낮췄다.

```c
typedef void * (*InvokeFn) (void * method, void * obj, void * args, void * exc, int convert);
extern void * orig_slot;            /* Interceptor.replaceFast가 반환한 트램펄린 */
extern int skipped;                 /* JS Memory.alloc(4)으로 할당한 쓰기 가능 메모리 */
extern void * last_skipped_caller;  /* JS Memory.alloc(8)으로 할당한 호출자 기록 슬롯 */

void * guard (void * method, void * obj, void * args, void * exc, int convert)
{
  if (method == 0 || orig_slot == 0)
  {
    skipped++;
    last_skipped_caller = __builtin_return_address (0);
    return 0;
  }
  return ((InvokeFn) orig_slot) (method, obj, args, exc, convert);
}
```

> **구현 함정 (TinyCC 메모리 보호):** 초기 구현에서 `int skipped = 0;`을 `CModule` 내부 전역 변수로 선언하자 `skipped++` 시점에 `SIGSEGV`(pc `<anonymous>+0x80`, fault 같은 페이지 `+0x110`)가 발생했다. Frida 내장 TinyCC가 정적/전역 데이터를 코드와 동일한 읽기 전용(`r-x`) 페이지에 배치하기 때문이다. 쓰기 대상 상태는 반드시 JS 측에서 `Memory.alloc`으로 할당해 `extern` 심볼 맵으로 주입해야 한다.

### 3.3 이중 무결성 안전장치 (Safety Invariant)

오프셋 하드코딩은 다른 빌드나 원본 APK에서 오패치·크래시를 유발할 수 있다. 이를 원천 차단하기 위해 `engineSwap.ts`와 `videoBga.ts`는 **파일 크기 검증(`23,354,000 B`)**과 **대상 주소 첫 16바이트 ARM64 프롤로그 지문 대조**를 모두 통과할 때만 활성화된다.

| 심볼 이름 | 오프셋 (`libunity.so`) | 검증 프롤로그 (16바이트, ARM64) | 용도 |
| --- | --- | --- | --- |
| `scripting_method_invoke` | `0x5dc8c0` | `ff4301d1f80b00f9f75b02a9f55303a9` | NULL 메서드 호출 가드 |
| `Unity::Type::FindTypeByName` | `0x41a274` | `c89000f0086d44f93f040071e2179f1a` | `"VideoPlayer"` 네이티브 타입 조회 |
| `AddComponentUnchecked` | `0x5039ec` | `f60f1df8f55301a9f37b02a9f30303aa` | 격리 GameObject에 컴포넌트 부착 |

원본(스트리핑된) APK에서 실행되면 `engine-swap {full: false}` 및 `vbga-off {reason: "stripped engine"}`만 기록하고 기존 기능을 전혀 건드리지 않고 안전하게 비활성화된다.

---

## 4. C# 래퍼 없는 VideoPlayer 생성과 수명 주기

### 4.1 네이티브 컴포넌트 직접 생성

관리 코드에 `UnityEngine.Video.VideoPlayer` 타입이 없으므로 `GameObject.AddComponent(typeof(VideoPlayer))`는 불가능하다. 대신 도너 심볼로 확인한 엔진 내부 함수 두 개를 [videoBga.ts](../mod/src/videoBga.ts#L143-L148)에서 `NativeFunction`으로 직접 호출한다.

1. `Unity::Type::FindTypeByName("VideoPlayer", 0)` (`+0x41a274`)로 네이티브 `Unity::Type*` 포인터를 얻는다.
2. C#으로 생성한 새 `GameObject("hwa_bga")`의 `m_CachedPtr`(네이티브 `GameObject&`)를 추출한다.
3. `AddComponentUnchecked(nativeGo, type, NULL, NULL)` (`+0x5039ec`)를 호출한다. 디스어셈블리 검증 결과 3번째 인자(`ScriptingClassPtr`, `x2`)와 4번째 인자(`core::string* error`, `x20`) 모두 진입부에서 `cbz`로 NULL 검사를 수행하므로, 둘 다 `NULL`을 넘겨도 안전하게 네이티브 `VideoPlayer` 컴포넌트 포인터가 반환된다.

> **격리 원칙:** 생성한 `VideoPlayer`는 게임 코드가 절대 `GetComponents`로 순회하지 않는 전용 `GameObject("hwa_bga")`에 부착한다. 만약 게임 스크립트가 이 오브젝트의 컴포넌트를 열거하면 엔진이 부재하는 `VideoPlayer` C# 래퍼를 역생성하려다 예외나 크래시를 일으킬 수 있기 때문이다.

### 4.2 가짜 래퍼(Fake Wrapper)와 메모리 수명 프로토콜

IL2CPP 환경에서 Unity 내부 함수(icall)는 첫 번째 인자 `self`(`Il2CppObject*`)의 실제 C# 타입을 런타임에 검사하지 않고, `UnityEngine.Object` 기반 클래스의 `m_CachedPtr` 필드만 읽어 대응하는 네이티브 C++ 객체에 접근한다.

이를 이용해 [videoBga.ts](../mod/src/videoBga.ts#L150-L152)는 다음 3단계로 가짜 래퍼의 수명을 관리한다.

1. **할당:** `UnityEngine.Behaviour.alloc()`으로 생성자를 호출하지 않은 빈 관리 객체를 할당하고, `m_CachedPtr` 필드에 네이티브 `VideoPlayer` 포인터를 기입한다.
2. **GC 고정:** `wrapper.ref(true)`로 강한 GC 핸들을 잡아 배틀 중 가비지 컬렉터가 가짜 래퍼를 수거하거나 이동하지 못하게 고정한다.
3. **2단계 안전 해제 (`release()`):** 배틀 종료(`End`/`Exit`) 또는 새 배틀 진입 시 `Stop` icall을 호출한 뒤, **먼저 `m_CachedPtr = NULL`로 지우고 나서 `handle.free()`로 GC 핸들을 해제**한다. 이로써 Finalizer나 잔여 참조가 이미 파괴된 네이티브 컴포넌트를 이중 해제하거나 댕글링 포인터에 접근하는 위험을 차단한다.

### 4.3 `il2cpp_resolve_icall` 직접 바인딩 (23개 함수)

`libil2cpp.so`가 export하는 `il2cpp_resolve_icall`로 다음 23개 icall 주소를 한 번만 해석해 `NativeFunction`으로 캐시한다.

| 분류 | 바인딩된 `UnityEngine.Video.VideoPlayer::*` icall |
| --- | --- |
| **소스·출력 설정 (10개)** | `set_source`(URL=1), `set_url`, `set_renderMode`(RenderTexture=2), `set_targetTexture`, `set_aspectRatio`(Stretch=5), `set_audioOutputMode`(None=0), `set_playOnAwake`, `set_isLooping`, `set_skipOnDrop`, `set_waitForFirstFrame` |
| **재생 제어 (6개)** | `Prepare`, `Play`, `Pause`, `Stop`, `set_time`, `set_playbackSpeed` |
| **상태·메타 조회 (7개)** | `get_isPrepared`, `get_isPlaying`, `get_time`, `get_length`, `get_frame`, `get_width`, `get_height` |

---

## 5. 렌더링 파이프라인, 화면비 보정 및 배경·피버 처리

### 5.1 렌더링 경로 탐색 결과

| 시도한 렌더링 방식 | 실기 결과 및 실패 원인 |
| --- | --- |
| `renderMode = CameraFarPlane` + `targetCamera = Camera_2D` | 영상은 출력되나 노트·점수·체력바를 덮음. 게임 2D 스프라이트가 Z-Write를 하지 않아 원거리 평면이 깊이 테스트를 통과함 (`Camera_3D`가 그리는 캐릭터만 위에 남음). |
| 영상 전용 카메라(`depth = -2`) + `Camera_2D`(`clearFlags = Depth`) | `get_frame`은 정상 증가하나 화면은 단색으로만 표시됨 (`cullingMask` 0 및 31번 레이어 모두 동일). |
| **`renderMode = RenderTexture` → `Camera_2D` 최하위 캔버스 `RawImage`** | **완벽 동작.** 모든 2D 스프라이트·노트·보스·UI·3D 캐릭터 뒤의 배경 레이어에 배치됨. |

### 5.2 최종 렌더링 Z-Order 계층 구조

```mermaid
flowchart TD
    subgraph Cam2D["Camera_2D (depth = -1, Orthographic, Clear: SolidColor)"]
        L1["1. hwa_bga_canvas (ScreenSpaceCamera, sortingOrder = -100, planeDistance = 90)\n전체 화면 RawImage ← RenderTexture (1920x1080)"]
        L2["2. 원래 배경 scene_XX (sortingOrder -70 ~ -27, 렌더러 332개)\n레디·고 구간에 localScale = (0,0,0)으로 비표시"]
        L3["3. 피버 배경 FeverEffectManager.m_Background (bg_S)\n피버 진입 Postfix에서 SetActive(false)"]
        L4["4. 노트·장애물·판정선 (sortingOrder -15 ~ -14)"]
        L5["5. 보스 Spine 메쉬 (sortingOrder -5)"]
        L6["6. 피버 파티클·점수·콤보·체력바 UI"]
        L1 --> L2 --> L3 --> L4 --> L5 --> L6
    end

    subgraph Cam3D["Camera_3D (depth = 0, Clear: DepthOnly, Layer 18)"]
        C1["7. 플레이어 캐릭터·엘핀"]
    end

    L6 --> C1
```

### 5.3 Fit-Outside 종횡비 보정 (UV 크롭 수식)

모바일 기기(2400×1080, $20:9$)와 표준 BGA 영상(1920×1080, $16:9$)의 화면비 차이를 레터박스 없이 꽉 채우기 위해, `RenderTexture` 자체는 영상 원본 해상도($W_v \times H_v$)로 생성하고 `RawImage.uvRect`에서 넘치는 축을 중앙 기준으로 잘라낸다([videoBga.ts](../mod/src/videoBga.ts#L202-L212)).

화면비 $r_s = W_s / H_s$, 영상비 $r_v = W_v / H_v$에 대해 UV 사각형 $[u_0, v_0, u_w, v_h]$는 다음과 같이 결정된다.

$$[u_0, v_0, u_w, v_h] = \begin{cases} \left[0,\; \dfrac{1 - r_v/r_s}{2},\; 1,\; \dfrac{r_v}{r_s}\right] & \text{if } r_s > r_v \text{ (와이드 화면: 상하 크롭)} \\[10pt] \left[\dfrac{1 - r_s/r_v}{2},\; 0,\; \dfrac{r_s}{r_v},\; 1\right] & \text{if } r_s \le r_v \text{ (세로가 긴 화면: 좌우 크롭)} \end{cases}$$

Galaxy S21($r_s = 20/9$)에서 16:9 영상($r_v = 16/9$)을 재생하면 $r_v/r_s = 0.8$이 되어 $[0, 0.1, 1, 0.8]$로 상하 10%씩 균등 크롭되며, 실기 로그 `uv: [0, 0.1, 1, 0.8]`로 확인되었다.

### 5.4 배경 숨김 시점 최적화 및 피버 배경 충돌 해결

1. **배경 숨김 비용 및 시점 최적화:** `Prepare` 완료 시점(배틀 진입 후 1.2~1.9초, **음악 시작 약 4.6초 전 레디·고 구간**)에 `RenderTexture` 연결(5~9 ms)과 원래 배경 `scene_XX` 숨김을 선행 실행한다.
   - 초기 `SetActive(false)`는 `scene_04` 하위 렌더러 332개의 `OnDisable` 콜백이 연쇄 실행되어 **614 ms**가 소요되었고, 음악 시작 후 실행했을 때 첫 박자가 멈추는 히치를 유발했다.
   - 루트 트랜스폼의 `localScale = (0, 0, 0)`으로 전환하고 음악 시작 전(`musicStarted: false`)에 처리하자 비용이 **295~582 ms**(실측 4회: 295 / 568 / 571 / 582 ms)로 줄었고 판정 구간 히치는 0건이 되었다.
2. **피버 배경 충돌 해결:** 피버 발동 시 `FeverEffectManager`가 자체 배경 오브젝트 `m_Background`(`bg_S`, 필드 오프셋 `0x28`)를 활성화해 영상을 덮는다. `ActivateFever`, `InvokeNormalFever`, `InvokeBadAppleFever` 3개 메서드의 `onLeave`에서 영상이 표시 중(`st.shown`)일 때만 `m_Background.SetActive(false)`를 수행한다. 실측 결과 `InvokeNormalFever`에서 `wasActive: true → false`로 즉시 차단되었고, 피버 파티클·문구·색 반전 연출과 영상 없는 곡의 기본 피버 배경은 그대로 유지되었다.

---

## 6. A/V 동기화 제어 모델과 상태 머신

PC 모드(`HwaSyncManager`)와 동일한 마스터 클럭 원칙을 따른다. 영상이 곡 오디오와 동일 타임라인으로 제작되므로 기준 시계는 게임 프레임 타이머가 아닌 `AudioManager.get_bgm().get_time()`이다.

### 6.1 라이프사이클 상태 머신

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Preparing : "SceneObjectController 감지\ncreate() + Prepare()"
    Preparing --> Ready : "get_isPrepared() == true\nRenderTexture 연결 + scene_XX 숨김"
    Ready --> Playing : "FixedOffset 통과 && bgm.isPlaying\nset_time(expected) + Play()"
    Playing --> Paused : "bgm.isPlaying == false\n(일시정지 / 실패 / 백그라운드)\nPause()"
    Paused --> Playing : "bgm.isPlaying == true\nset_time(expected) + Play()\n쿨다운 2s"
    Playing --> Playing : "100ms 주기 오차 보정\n(Deadband / 비례 속도 / Hard Seek)"
    Preparing --> Released : "End / Exit / NewBattle"
    Ready --> Released : "End / Exit / NewBattle"
    Playing --> Released : "End / Exit / NewBattle"
    Paused --> Released : "End / Exit / NewBattle"
    Released --> [*] : "Stop() -> m_CachedPtr=NULL -> handle.free()"
```

### 6.2 비례 속도 제어 법칙 (Proportional Rate Control)

배틀 프레임 훅(`UnityGameManager.LoopUpdate`) 내에서 $T_s = 100\text{ ms}$ 주기로 BGM 재생 시각 $t_{\text{bgm}}$과 영상 시각 $t_{\text{video}}$를 비교한다. 영상 길이 $L > 0.5\text{ s}$인 경우 루프 경계 불연속을 방지하기 위해 기대 시각과 래핑 오차 $\Delta t$를 다음과 같이 정의한다.

$$t_{\text{expected}} = t_{\text{bgm}} \bmod L, \qquad \Delta t = \mathrm{wrap}_L(t_{\text{video}} - t_{\text{expected}}) \in \left[-\frac{L}{2},\; \frac{L}{2}\right]$$

시작 또는 시크 직후 2초 쿨다운(`SEEK_COOLDOWN_MS = 2000`)이 지난 뒤에는 다음 3구간 제어 법칙을 적용한다([videoBga.ts](../mod/src/videoBga.ts#L341-L357)).

$$\text{Action}(\Delta t) = \begin{cases} \text{Hard Seek: } t_{\text{video}} \leftarrow t_{\text{expected}},\; v \leftarrow 1.0,\; \text{cooldown} \leftarrow 2\text{ s} & \text{if } |\Delta t| > 0.5\text{ s} \\ \text{Rate Adjust: } v_{\text{target}} = 1.0 - \mathrm{clip}(\Delta t,\; -0.15,\; 0.15) & \text{if } 0.02\text{ s} < |\Delta t| \le 0.5\text{ s} \\ \text{Deadband: } v_{\text{target}} = 1.0 & \text{if } |\Delta t| \le 0.02\text{ s} \end{cases}$$

여기에 속도 변경 히스테리시스 $|v_{\text{target}} - v_{\text{curr}}| > 0.005$를 두어 미세 진동에 따른 불필요한 `set_playbackSpeed` 호출을 억제한다. BGM 조회(`get_time`, `get_isPlaying`) 역시 배틀당 한 번 `NativeFunction`으로 캐시하여 IL2CPP 브리지 오버헤드를 제거했다.

---

## 7. 실기 검증 및 정량 평가

### 7.1 실험 조건

- **테스트 곡:** *il vento d'oro* (커스텀 씬 4, 오디오 301.487초)
- **테스트 영상:** `video.mp4` — 1920×1080, 60fps, 10.16 Mbps (`10,159,235 bps`), 18,089프레임, 301.49초 (`durationMs = 301504`)
- **계측 로그:** `50_video_bga_mod.log` (완주 시계열), `52_video_bga_cases_mod.log` (엣지 케이스)

### 7.2 300초 전 구간 A/V 오차 및 게임 스레드 비용 시계열

곡 시작부터 종료까지 30초 단위 10개 창(총 300초)에서 기록된 `vbga-drift` 전체 실측치는 다음과 같다.

| 구간 | 경과 시간 | 평균 오차 (`avgMs`) | 최대 오차 (`maxMs`) | Hard Seek 횟수 | 게임 스레드 최대 비용 (`costMaxUs`) |
| --- | --- | --- | --- | --- | --- |
| 1 | 0~30 s | 14 ms | 171 ms | 0 | 304 µs (0.30 ms) |
| 2 | 30~60 s | 8 ms | 29 ms | 0 | 208 µs (0.21 ms) |
| 3 | 60~90 s | 9 ms | 34 ms | 0 | 277 µs (0.28 ms) |
| 4 | 90~120 s | 8 ms | 41 ms | 0 | 661 µs (0.66 ms) |
| 5 | 120~150 s | 8 ms | 35 ms | 0 | 205 µs (0.21 ms) |
| 6 | 150~180 s | 8 ms | 31 ms | 0 | 214 µs (0.21 ms) |
| 7 | 180~210 s | 8 ms | 37 ms | 0 | 307 µs (0.31 ms) |
| 8 | 210~240 s | 9 ms | 41 ms | 0 | 1,082 µs (1.08 ms) |
| 9 | 240~270 s | 8 ms | 31 ms | 0 | 243 µs (0.24 ms) |
| 10 | 270~300 s | 8 ms | 37 ms | 0 | 261 µs (0.26 ms) |

```mermaid
xychart-beta
    title "300초 완주 구간별 A/V 동기화 오차 (ms)"
    x-axis ["30s", "60s", "90s", "120s", "150s", "180s", "210s", "240s", "270s", "300s"]
    y-axis "오차 (ms)" 0 --> 180
    bar [171, 29, 34, 41, 35, 31, 37, 41, 31, 37]
    line [14, 8, 9, 8, 8, 8, 8, 9, 8, 8]
```

- **초기 수렴 특성:** 첫 30초 구간의 최대 오차(143~177 ms)는 디코더 첫 키프레임 출력 직후(시작 0.1초 시점 `frame: -1` → 2.1초 시점 `frame: 125`에서 오차 167 ms)에 발생하며, Hard Seek 없이 비례 속도 보정만으로 4초 이내에 6 ms 수준(`4.250 s` vs `4.256 s`)으로 수렴했다.
- **정상 상태 안정성:** 30초 이후 9개 구간 전체에서 평균 오차 **8~9 ms**, 최대 오차 **29~41 ms**, 시크 **0회**, 게임 스레드 비용 대부분 **0.2~0.3 ms**(최대 1.08 ms)를 유지했다.

### 7.3 라이프사이클 및 엣지 케이스 검증

| 검증 시나리오 | 관측 로그·화면 증거 | 결과 |
| --- | --- | --- |
| **피버 발동** | `vbga-fever-bg {where: "InvokeNormalFever", wasActive: true, name: "bg_S"}`, `51_video_bga_fever.png` | 피버 배경만 비활성화, 영상·파티클 정상 공존 |
| **입력 없이 실패** | `vbga-paused {bgmTime: 28.416}` | BGM 정지와 동시에 영상 정지 |
| **실패 → 처음부터** | `vbga-stopped {why: "exit"}` → `vbga-created` → `vbga-started` (오차 10 ms) | 완전 정리 후 신규 인스턴스로 깔끔하게 재시작 |
| **백그라운드 → 일시정지 → 재개** | `vbga-paused {bgmTime: 99.936}` → `vbga-resumed {bgmTime: 100.057}`, `52_video_bga_pause/resumed.png` | 복귀 후 동일 타임스탬프에서 즉시 재개 |
| **일시정지 → 나가기** | `vbga-paused {bgmTime: 126.585}` → `vbga-stopped {why: "exit"}` | 누수 없이 정리 후 곡 선택 화면 복귀 |
| **영상 없는 커스텀 곡 (*neon*)** | `vbga-*` 로그 0건, `52_no_video_song_neon.png` | VideoPlayer 미생성, 원본 배경 정상 표시 |
| **공식 곡 (*Replay*)** | `vbga-*` 로그 0건, `52_official_song_replay.png` | VideoPlayer 미생성, 원본 배경·체력 UI 정상 |
| **승리 배너 구간** | `record-skip` 2.9초 후 `vbga-stopped {why: "end"}` | 승리 배너까지 끊김 없이 유지 (295초 이후 검정 화면은 원본 영상 자체 밝기: ffmpeg `signalstats` YAVG 145 → 15) |

전 시나리오에서 크래시 0건을 기록했다.

---

## 8. 선행 기법 대비, 타당성 위협 및 일반화

### 8.1 기존 모딩 기법과의 위치 비교

| 접근법 | 적용 대상 | 장점 | 본 문제에서의 한계 |
| --- | --- | --- | --- |
| **Mono BCL 이식** | Unity Mono | 관리 DLL 추가로 클래스 완전 복원 | IL2CPP AOT 바이너리에는 관리 DLL 주입 불가 |
| **Android IL2CPP 로더 (LemonLoader 등)** | Unity IL2CPP | C# 모드 생태계 호환 | 대상 기기·APK 조합에서 구동 실패 및 스트리핑된 엔진 모듈 자체를 복원하지 못함 |
| **Android 네이티브 오버레이** | 모든 Android 앱 | APK 엔진 수정 불필요 | 불투명 RGB565 게임 화면 뒤에 배치 불가, Binder IPC 비용 큼 |
| **2계층 엔진 이식 (본 논문)** | Unity IL2CPP | 네이티브 모듈 완전 복원, 제로 Binder 비용, 정확한 Z-Order | 동일 버전 도너 엔진 필요, 엔진 교체 APK 배포 제약 |

### 8.2 타당성 위협 (Threats to Validity) 및 남은 한계

1. **단일 기기·SoC 편향:** 실기 검증은 Galaxy S21(Mali-G78, Android 15, OpenGL ES 3.2) 단일 기기에서 수행되었다. Adreno GPU나 Vulkan 백엔드, 구형 Android MediaCodec 구현에서는 `Prepare` 지연이나 `set_playbackSpeed` 응답 특성이 달라질 수 있다.
2. **RGB565 색 양자화:** 게임 창 프레임버퍼가 16비트 RGB565이므로 영상 출력 시 어두운 그라데이션에서 약간의 컬러 밴딩이 발생한다. 이는 EGL 설정 자체를 바꾸지 않는 한 유지되는 하드웨어 제약이다.
3. **레디·고 구간의 1프레임 배경 숨김 히치:** `localScale = 0` 전환 후에도 `scene_04` 숨김에 295~582 ms가 걸린다(음악 시작 전이라 판정 영향은 없음). 향후 `scene_XX`의 레이어를 별도 비표시 레이어로 옮기거나 `Camera_2D.cullingMask`를 제어하는 방식으로 O(1) 단축을 검토할 수 있다.
4. **엔진 교체 전제와 배포 모델:** 공개 스크립트(`mod.js`) 단독 배포에서는 원본 APK의 스트리핑 엔진이 감지되어 기능이 자동 비활성화된다. 도너 `libunity.so`는 Unity 공식 런타임 바이너리이므로 공개 저장소에 직접 재배포할 수 없다. 공개 배포 시에는 설치 스크립트가 사용자 PC에서 Unity 공식 URL로부터 설치 파일을 직접 내려받고 서명을 검증한 뒤 `swap_libunity_apk.py`로 로컬 패치하는 **사용자 측 자동 패처(Client-Side Patcher)** 모델이 필요하다.
5. **미검증 경로 및 관측 경고:** 오토플레이 중에는 인게임 일시정지 버튼이 숨겨져 있어 터치 일시정지 경로는 직접 누르지 못했다(동일한 BGM 정지 플래그로 동작). 또한 교체 엔진 부팅 시 logcat에 `GLSL link error: The number of vertex shader storage blocks (1) is greater than the maximum number allowed (0)` 경고가 1회 관측되었으나, 렌더링 이상이나 크래시는 없었다.

### 8.3 타 Unity 버전·타 스트리핑 모듈로의 일반화 체크리스트

본 논문에서 확립한 프레임워크는 비디오 모듈뿐 아니라 스트리핑된 AI, 물리 확장, 오디오 필터 등 다른 Unity 네이티브 모듈에도 동일하게 적용할 수 있다. 이식에 필요한 5대 구성 요소는 다음과 같다.

1. **동일 버전·changeset 도너 엔진:** 공식 TargetSupportInstaller에서 추출하고 `libmain.so` 바이트 일치로 ABI 정합성 확인.
2. **도너 디버그 심볼 (`libunity.sym.so`):** `scripting_method_invoke`, `Unity::Type::FindTypeByName`, `AddComponentUnchecked` 오프셋과 16바이트 프롤로그 지문 확보.
3. **네이티브 NULL 메서드 가드:** `CModule` + `Interceptor.replaceFast`로 미존재 C# 콜백 호출 차단(쓰기 상태는 반드시 JS `Memory.alloc`으로 외부 주입).
4. **격리 GameObject + 가짜 래퍼:** `Behaviour.alloc()`에 `m_CachedPtr` 주입, `ref(true)` 고정, 종료 시 `m_CachedPtr = NULL` 선행 해제.
5. **icall 직접 바인딩:** `il2cpp_resolve_icall`로 필요한 엔진 API만 선별 호출.

---

## 9. 결론

IL2CPP 모바일 게임에서 스트리핑된 Unity 모듈은 영구히 복구 불가능한 기능이 아니라 **네이티브 엔진 층과 관리 코드 층으로 나뉘어 잘린 기능**이다. 엔진 층은 동일 버전·changeset의 공식 비스트리핑 런타임으로 되살리고, 관리 코드 층의 공백은 네이티브 NULL 콜백 가드와 `m_CachedPtr` 기반 가짜 래퍼·icall 직접 호출로 우회할 수 있다.

이 방법을 *Muse Dash* Android v6.8.0에 적용한 결과, 기존 `MediaPlayer` 오버레이의 Z-Order 역전과 Binder 지연 문제를 모두 해소하고 PC판과 동일한 배경 시네마(BGA)와 **평균 8~9 ms 오차, 시크 0회, 게임 스레드 최대 0.2~1.1 ms**의 안정적 동기화를 달성했다.

---

## 부록 A. 재현 절차

1. Unity 공식 서버에서 `UnitySetup-Android-Support-for-Editor-2019.4.41f1.exe`를 내려받아 Authenticode 서명을 확인하고, 설치 없이 압축만 해제한다.
2. `swap_libunity_apk.py`로 복제 APK의 `lib/arm64-v8a/libunity.so`를 도너 `Variations/il2cpp/Release/Libs/arm64-v8a/libunity.so`로 교체하고 동일 테스트 키로 재서명한다.
3. `mod.js`에 [engineSwap.ts](../mod/src/engineSwap.ts)(NULL 가드)와 [videoBga.ts](../mod/src/videoBga.ts)(VideoPlayer 구동)를 포함해 빌드한다. NULL 가드는 첫 프레임 진입 전(`il2cpp-ready` 직후)에 설치되어야 한다.
4. 곡 폴더에 `video.mp4`를 배치하고 시네마 옵션이 켜진 상태에서 배틀에 진입하면 `mod.log`에 `engine-swap {full: true}` → `vbga-created` → `vbga-prepared` → `vbga-display` → `vbga-started` 순서로 기록된다.

## 부록 B. 로그 이벤트 스키마

| 이벤트 | 주요 필드 | 의미 |
| --- | --- | --- |
| `engine-swap` | `full`, `size`, `guard`, `at` | 도너 엔진 일치 여부 및 NULL 가드 설치 결과 |
| `engine-swap-skipped` | `total`, `since`, `lastCaller` | NULL 메서드로 차단된 엔진→C# 호출 누적 수 (10초 주기) |
| `bga-probe-unity` / `-egl` / `-android` / `-scene` | 그래픽 API, EGL RGB565, 셰이더, 카메라·배경 | 런타임 렌더링 환경 진단 스냅샷 |
| `vbga-created` / `-prepared` / `-display` / `-started` | `ms`, `afterMs`, `rt`, `uv`, `hideMs`, `bgmTime` | VideoPlayer 생성 → 준비 → 화면 연결·배경 숨김 → 재생 시작 |
| `vbga-drift` | `seconds`, `avgMs`, `maxMs`, `seeks`, `speed`, `costMaxUs` | 30초 창 단위 A/V 오차 및 게임 스레드 최대 비용 |
| `vbga-fever-bg` | `where`, `wasActive`, `name` | 피버 진입 시 `bg_S` 배경 비활성화 기록 |
| `vbga-paused` / `-resumed` / `-stopped` | `bgmTime`, `videoTime`, `why` (`end`/`exit`/`new-battle`) | 일시정지·재개 및 리소스 안전 해제 |
