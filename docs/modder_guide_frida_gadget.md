[한국어](modder_guide_frida_gadget.md) · [English](../docs-en/modder_guide_frida_gadget.md) · [日本語](../docs-ja/modder_guide_frida_gadget.md) · [简体中文](../docs-zh-CN/modder_guide_frida_gadget.md)

# 모더를 위한 기술 가이드: 왜 Frida Gadget이 핵심인가?
## (Modder's Guide: Why Frida Gadget is the Silver Bullet for Unity Android IL2CPP)

이 문서는 **Muse Dash Android (Unity 2019.4.41f1, IL2CPP, arm64-v8a)** 및 유사한 Unity 모바일 게임을 분석하고 모딩하려는 모더(Modder)와 리버서(Reverser)를 위한 핵심 아키텍처 가이드입니다.

---

## 1. 안드로이드 모딩에서 마주치는 3대 장벽 (The Dead Ends)

PC 환경에서는 MelonLoader, BepInEx, Harmony 등으로 C# DLL을 주입하는 표준화된 워크플로가 확립되어 있습니다. 하지만 **안드로이드 환경**으로 넘어오면 모더들은 곧바로 세 가지 거대한 벽에 부딪힙니다:

1. **모바일 모드 로더(LemonLoader 등)의 한계**:
   - LemonLoader/MelonLoader-Android는 최신 안드로이드 OS(Android 11~15)의 강화된 메모리 보호 정책(W^X, Scoped Storage)과 Unity 2019+ 특정 IL2CPP 빌드에서 심각한 크래시를 유발하거나 실행조차 되지 않는 경우가 많습니다.
   - 최근에는 PC에서 미리 IL2CPP 프록시 바인딩을 구워 APK에 동봉하는 **온디바이스 패처 방식**도 등장했지만, .NET 런타임 + `Il2CppInterop` 이중 적재로 인한 **실기 렉·긴 로딩·원본 앱 덮어쓰기·2GB ZIP 제한 오류** 문제는 여전히 구조적 한계로 남아 있습니다.
2. **비루팅(Non-Root) 환경과 frida-server의 불가성**:
   - 대부분의 실기기는 루팅되지 않은 순정 상태(Verified Boot, Knox 보호 등)입니다. 따라서 전통적인 리버싱 방식인 `frida-server` 데몬을 기기에 띄우는 것이 불가능합니다.
3. **정품 세이브 삭제 및 서명 불일치 리스크**:
   - 정품 구글 플레이 버전(`com.prpr.musedash`)은 `allowBackup=false`로 설정되어 있어, APK를 변조하여 재서명(Re-signing)하면 서명 불일치로 인해 **기존 정품 앱을 삭제하고 설치**해야 하므로 모든 세이브와 구매 데이터가 영구 유실될 위험이 있습니다.

### 1.1 왜 레몬로더보다 Frida Gadget이 훨씬 현실적인가?
PC에서 MelonLoader를 쓰던 모더들이 안드로이드에서도 습관적으로 LemonLoader를 먼저 떠올리지만, 실제 실기기 운용까지 놓고 보면 **Frida Gadget 쪽이 훨씬 현실적이고 지속 가능한 선택**입니다.

| 기준 | LemonLoader + 사전 바인딩 (C# DLL) | **Frida Gadget + TypeScript (`mod.js`)** |
| :--- | :--- | :--- |
| **강점** | 기존 PC C# 코드 일부 재사용 가능 | **압도적 경량성(120fps 유지), 원본 앱 공존(`.mod`), 0.5초 핫리로드** |
| **현실적 제약** | 무거운 이중 런타임(실기 렉·긴 부팅), 원본 삭제·외부 APK 필요, 2GB 제한, 버전마다 바인딩 전면 재빌드 | TypeScript로 훅을 새로 작성해야 함 (단, C# 문법과 80% 유사) |
| **실전 결론** | 실험·단기 이식에는 쓸 수 있으나 실사용·유지보수 비용이 과도함 | **안드로이드 Unity IL2CPP 모딩의 가장 현실적인 주력 해법** |

---

## 2. 핵심 돌파구: Frida Gadget (`libfrida-gadget.so`)

이 모든 난관을 극복한 핵심 열쇠가 바로 **Frida Gadget을 통한 인앱 라이브러리 내장(In-App Injection) 기법**입니다.

### 💡 동작 원리
* Frida Gadget은 외부 디버거 프로세스가 아니라, **앱 자체의 네이티브 공유 라이브러리(`.so`)** 형태로 동작합니다.
* 앱이 구동될 때 스스로 Frida 런타임을 메모리에 로드하므로 **루팅 권한이 전혀 필요 없으며**, 안드로이드 보안 샌드박스 내부에서 합법적으로 Unity 및 IL2CPP 엔진 메모리에 직접 접근합니다.

---

## 3. 실전 구축 레시피 (Implementation Blueprint)

### (1) smali 바이트코드 진입점 주입
앱의 최초 진입점인 `UnityPlayerActivity.onCreate()` 상단(어노테이션 직후)에 Frida Gadget 로드 명령 단 한 줄을 주입합니다:

```smali
# com/unity3d/player/UnityPlayerActivity.smali -> onCreate() 내부
const-string v0, "frida-gadget"
invoke-static {v0}, Ljava/lang/System;->loadLibrary(Ljava/lang/String;)V
```

### (2) Gadget 바이너리 및 아키텍처 배치
* `lib/arm64-v8a/libfrida-gadget.so` (공식 Frida Release의 `frida-gadget-<version>-android-arm64.so`)
* `lib/arm64-v8a/libfrida-gadget.config.so` (설정 파일, 아래 4절 참고)
  * *팁: 안드로이드 패키징 시 `.config.so` 확장자로 명명해야 `extractNativeLibs` 과정에서 라이브러리로 인식되어 누락 없이 배포됩니다.*

### (3) 정품 보호를 위한 복제 패키징 (Side-by-Side Clone)
정품 앱과 평화롭게 공존하기 위해 `AndroidManifest.xml`의 주요 식별자를 복제본 전용으로 변경합니다:
* 패키지명: `com.prpr.musedash` ➔ `com.prpr.musedash.mod`
* 모든 Provider의 `android:authorities`: 접미사 `.mod` 추가 (설치 시 provider 충돌 방지)
* 푸시/SDK 퍼미션, `taskAffinity`: 충돌 방지 처리
* OBB 경로: `/sdcard/Android/obb/com.prpr.musedash.mod/`로 복사

---

## 4. '신의 한 수': Gadget Script 모드 & 실시간 핫리로드

Frida Gadget의 기본 모드는 PC가 연결되어 디버깅을 시작할 때까지 앱을 멈춰두는 `listen` 모드입니다. 하지만 배포 및 실기 플레이를 위해서는 **`script` 모드**가 절대적입니다.

### `libfrida-gadget.config.so` 설정값:
```json
{
  "interaction": {
    "type": "script",
    "path": "/storage/emulated/0/Android/data/com.prpr.musedash.mod/files/mod.js",
    "on_change": "reload"
  }
}
```

### 이 설정이 가져다주는 혁신적인 이점:
1. **PC / 터미널 의존성 0%**: USB 케이블이나 PC가 없어도 스마트폰 단독으로 게임 실행 시 모드가 즉시 작동합니다.
2. **실시간 핫리로드 (No-Recompile Modding)**:
   - 코드를 수정할 때마다 APK를 재빌드(`apktool b`)하고, 서명하고, 재설치(`adb install`)할 필요가 없습니다.
   - 단지 `mod.js` 파일 하나만 기기 경로에 덮어쓰면, Gadget이 파일 변경(`on_change: "reload"`)을 감지하여 **게임이 켜진 상태에서 스크립트를 즉시 재실행**합니다!
   - 차트 파서, 연출, 판정 수치 조정 등의 피드백 루프를 수 초 단위로 단축시킬 수 있습니다.

---

## 5. C# 모더의 날개: `frida-il2cpp-bridge` 연동

바이너리 바이트코드 훅(Dobby, Substrate 등)을 네이티브 C++로 작성하면 구조체 오프셋이 바뀔 때마다 다시 빌드해야 합니다. 하지만 TypeScript 환경에서 **`frida-il2cpp-bridge`**를 사용하면 마치 PC의 Harmony 패치나 C# Reflection을 사용하는 것처럼 고수준 API로 IL2CPP 코드를 제어할 수 있습니다:

```typescript
// C# 메서드 가로채기 (예: 타격 판정 강제 Perfect 승격)
Il2Cpp.perform(() => {
    const GameTouchPlay = Il2Cpp.domain
        .assembly("Assembly-CSharp")
        .image.class("GameLogic.GameTouchPlay");

    GameTouchPlay.method("TouchResult").implementation = function (idx, isTouch, isLongPress) {
        const ret = this.method("TouchResult").invoke(idx, isTouch, isLongPress);
        // resultCode: Miss(1), Cool(2), Great(3) -> Perfect(4)
        return 4;
    };
});
```

* **RVA 고정 의존 탈피**: Il2Cpp 메타데이터 테이블을 동적으로 조회하므로, 마이너 패치나 오프셋 변동에도 훨씬 유연하게 대응합니다.
* **구조체/값 타입 처리**: ValueType(Color, Vector2 등)은 `alloc().unbox()`를 통해 메모리 상에서 안전하게 생성 및 주입 가능합니다.

### 5.1 실기 크래시를 막는 Frida 17 + IL2CPP 5대 생존 수칙
1. **모듈 폴링 + `"free"` 스레드 분리**: `Il2Cpp.perform` 기본 모듈 옵저버가 일부 기기에서 `SIGABRT`를 내므로 `setInterval`로 `libil2cpp.so`를 폴링한 뒤 `Il2Cpp.perform(..., "free")`로 진입합니다.
2. **예외 발생 메서드는 `Interceptor.replace` + `keepCallback()`**: C# 예외가 `Interceptor.attach` 프레임을 통과하면 즉시 `abort`됩니다. `replace`로 대체하고 콜백 참조를 전역 배열에 고정(GC 회수 방지)하며 `try/catch`로 감쌉니다.
3. **Frida 17 브릿지 및 파일 시크 규약**: 전역 `Java` 대신 `import Java from "frida-java-bridge"`를 쓰고, `File.seek`는 `File.SEEK_CUR` 대신 `File.SEEK_SET`을 사용합니다.
4. **RVA 게이트(`probe.ts`)**: RVA를 직접 쓰는 훅은 시작 시 핵심 메서드 주소를 대조해 버전이 바뀌면 자동 차단합니다.
5. **UI 레이어와 세이브 정리**: 새 Unity UI 오브젝트는 `Camera_2D`에 보이도록 `UI(5)` 레이어를 지정하고, `DataManager.Save` 직전에 가상 곡 키·마지막 선택을 공식 값으로 정리해 세이브 오염을 막습니다.

---

## 6. Scoped Storage(Android 11~15) 한계 극복: 네이티브 스크립트 임베딩

Android 11+ 기기에서는 모바일 XAPK 설치기(SAI 등)가 `Android/data`에 파일을 직접 쓸 수 없습니다. 이를 극복하기 위해 **APK 내부 라이브러리 임베딩 기법**을 적용합니다:
* `mod.js`를 APK의 `lib/arm64-v8a/libfrida-gadget.script.so`로 삽입.
* `libfrida-gadget.config.so`의 경로를 상대 경로인 `"libfrida-gadget.script.so"`로 설정 (`on_change: "ignore"`).
* 태그 아이콘 또한 `lib/arm64-v8a/libhwa_tag_icon.so`로 동봉하여 배포.
* 결과: 별도의 외부 파일 배치 없이도 XAPK 설치만으로 100% 독립 실행 가능. **USB 디버깅이나 PC 연결 없이도** 배포된 XAPK를 받아 보조 앱(뮤즈대시 모드 비서)의 XAPK 인스톨러로 설치하기만 하면 바로 실행할 수 있습니다.

---

## 7. DLC 에셋 캐시의 영구 보존 (The Abandonware Engine)

Unity IL2CPP 게임이 공식 CDN에서 에셋을 동적 다운로드하는 구조일 경우, 서비스 종료 시 모든 DLC 에셋이 유실됩니다.
* **해법**: 기기에서 내려받은 `files/UnityCache` 및 `files/com.unity.addressables`를 `patch.632...obb` tar 아카이브로 묶어 패키징.
* **무인 복원 (`cacheRestore.ts`)**: 스크립트 로드 시점(`onCreate`)에 JS 저수준 tar 스트림 파서가 자동으로 `files/` 경로에 에셋을 복원.
* **만료 방지**: Unity Cache의 150일 미사용 자동 삭제를 방지하기 위해 매 실행 시 `__info` 타임스탬프를 자동 갱신.

---

## 8. 프로세스 간 곡 동기화 브리지 (Assistant App IPC)

모바일 환경에서 PC 없이 새 커스텀 곡을 추가할 수 있도록 보조 앱(뮤즈대시 모드 비서)과의 ContentProvider 브리지를 구축합니다:
* 비서 앱의 `SongProvider`를 통해 다운로드된 BMS/음악/자켓 파일을 게임 실행 시 Java IPC를 통해 `files/hwa/`로 안전하게 고속 복사 동기화.
* Scoped Storage 보안 정책을 위반하지 않으면서도 완전한 모바일 단독 커스텀 곡 주입 생태계 확립.

---

## 9. 요약 및 결론

> **"안드로이드 IL2CPP 모딩에서 MelonLoader가 막혔다면, 정답은 Frida Gadget 복제 패키지(`com.prpr.musedash.mod`) + `script` 핫리로드 모드 + `frida-il2cpp-bridge`입니다."**

이 아키텍처는 비루팅 순정 기기에서:
1. 정품 세이브를 100% 보존하면서,
2. 단독 실행 가능한 커스텀 차트 엔진,
3. 실시간 핫리로드 개발 환경,
4. C# Harmony 수준의 고수준 후킹 파이프라인,
5. 공식 서버 종료 후에도 영구 작동하는 오프라인 보존(Abandonware) 인프라

를 제공하는 현존 최고의 안드로이드 Unity 모딩 전략입니다.
