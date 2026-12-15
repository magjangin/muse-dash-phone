# 환경 · 버전 고정 · 빌드 및 배포

> 기준: `v6.8.0-fix9` (2026-12-13)

## 1. 프로젝트 개요

- **대상:** Muse Dash Android (`com.prpr.musedash`) → Side-by-Side 복제본 (`com.prpr.musedash.mod`)
- **방식:** 비루팅 환경에서 `UnityPlayerActivity.onCreate`에 `libfrida-gadget.so`를 주입(`script` 모드, `on_change: "reload"`)하고, TypeScript(`frida-il2cpp-bridge` + `frida-java-bridge`)를 `frida-compile`로 단일 번들 `mod.js`로 빌드해 실행한다.
- **참고 원본:** PC 모드 `magjangin/muse-dash-test`의 BMS 파서·커스텀 태그·가상 곡(`1999-N`)·차트/오디오/BGA/기록/스킨 파이프라인을 이식.
- **저장소 원칙:** 게임 파일(APK·OBB·`libil2cpp.so`·덤프·디컴파일 코드·서명 키·도너 `libunity.so`)은 저장소에 절대 포함하지 않는다.
- **기존 상세 문서:**
  - [README.md](../../README.md)
  - [docs/ARCHITECTURE.md](../ARCHITECTURE.md)
  - [docs/BUILD_CLONE.md](../BUILD_CLONE.md)
  - [docs/paper_video_module_transplant.md](../paper_video_module_transplant.md)

## 2. 게임 버전 및 고정 여부

- **확인된 대상 빌드:** Play 스토어 Muse Dash Android **6.8.0 (`versionCode 632`)**, **arm64-v8a** (`base.apk` SHA-256: `a5fd972bbb89d8ae05ef86669e63458044bf7a64d745c8817cdd567f7b9b0701`).
- **업데이트 내성:** `mod/src/probe.ts`가 시작 시 핵심 IL2CPP 메서드 4개의 RVA를 대조한다. 불일치하면 `index.ts`가 `rva-gate-blocked` 로그를 남기고 RVA 하드코딩 모듈(`safety`, `custom-chart`, `custom-tag`, `autoplay`, `all-perfect`, `fever`, `records`)의 훅 설치를 건너뛰어 잘못된 기계어 주소 패치를 막는다.

## 3. 런타임 백엔드 및 분석 환경

- **엔진 / 백엔드:** Unity **2019.4.41f1**, **IL2CPP** (ARM64, metadata v24.4).
- **모드 런타임:**
  - Frida Gadget `17.24.3` (`script` 모드: `/storage/emulated/0/Android/data/<package>/files/mod.js`)
  - `frida-il2cpp-bridge` `0.14.0` + `frida-java-bridge` `^7.0.13`
  - 패키지명은 `mod/src/log.ts`가 `/proc/self/cmdline`에서 동적으로 읽어 `install.ps1 -Package` 변경에도 자동 대응한다.
- **정적 분석 경로:** 게임 파일은 기기에서 `adb pull`로 꺼내 `apktool` + `Il2CppDumper`(`lib/arm64-v8a/libil2cpp.so` + `assets/bin/Data/Managed/Metadata/global-metadata.dat`)로 로컬 작업 폴더(`install/work/` 등 gitignored 경로)에서 덤프한다.

## 4. 빌드 명령 및 배포 경로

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
