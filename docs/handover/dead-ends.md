# 시도했다가 실패한 것들 (Dead Ends)

- **MelonLoader / LemonLoader:** Android 11+ / Unity 2019.4.41f1 이 빌드에서 부팅 크래시 → Frida Gadget 채택.
- **`Il2Cpp.perform` 모듈 옵저버:** 기기 링커 `SIGABRT` 유발 → `setInterval`로 `libil2cpp.so` 로드 폴링 후 `Il2Cpp.perform`.
- **예외가 날 수 있는 메서드에 `Interceptor.attach`:** 관리 예외가 Frida `attach` 프레임을 통과하면 `Il2CppExceptionWrapper` abort 발생 → `Interceptor.replace`로 원본을 대체.
- **Frida 17 전역 `Java` / `SEEK_CUR`:** Frida 17은 `import Java from "frida-java-bridge"` 필요, `File.seek(..., File.SEEK_CUR)`는 버퍼 위치 오차 → `File.SEEK_SET` 사용.
- **`CModule` 전역 변수 쓰기:** TinyCC 전역 변수는 읽기 전용 페이지에 놓여 `SIGSEGV` → JS `Memory.alloc` + `extern` 포인터 전달.
- **MediaPlayer + `TextureView` / `SurfaceView` 오버레이 BGA:** Unity 창은 하드웨어 가속이 꺼져 `TextureView` 표면이 생기지 않고, `SurfaceView`는 노트를 가려 `BGA_PLAYBACK = false`로 비활성화.
