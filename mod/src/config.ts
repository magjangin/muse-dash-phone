// save custom key/config.txt 전역 설정 파일 관리 모듈 (PC InputOverlay.Config.cs 이식).
// 경로: 1순위 /storage/emulated/0/MuseDash/config.txt (공용)
//       2순위 <앱 files>/save custom key/config.txt
// 지원 항목: 오토플레이, 강제퍼펙트, 피버충전금지, 시네마, 고스트노트보이기, 강제크리스마스
import { MOD_DIR, log, guard } from "./log.js";
import { fileExists, fileStamp, makeDir } from "./native.js";
import { readUserText } from "./hwa/textFile.js";
import { setGlobalAutoPlay } from "./autoplay.js";
import { setForcePerfect } from "./allPerfect.js";
import { setHiddenGuideEnabled } from "./hiddenGuide.js";
import { setGlobalBlockFever } from "./fever.js";
import { onFrame } from "./frame.js";

const PUBLIC_CONFIG_DIR = "/storage/emulated/0/MuseDash";
const PUBLIC_CONFIG_PATH = `${PUBLIC_CONFIG_DIR}/config.txt`;

const CONFIG_DIR = `${MOD_DIR}/save custom key`;
const CONFIG_PATH = `${CONFIG_DIR}/config.txt`;

interface ModConfig {
    autoPlay: boolean;
    forcePerfect: boolean;
    blockFever: boolean;
    enableCinema: boolean;
    showGhostNotes: boolean;
    /** 날짜와 상관없이 크리스마스(12월 24·25일) 연출을 켠다. PC ModConfig.ForceChristmas(1f6270e). 기본 꺼짐. christmas.ts 참고. */
    forceChristmas: boolean;
    /** 커스텀 Spine 스킨(캐릭터·노트) 주입. PC MelonPreferences EnableSpineSkin. 기본 켜짐. spineSkin.ts 참고. */
    enableSpineSkin: boolean;
    /** 곡 선택창에 공식 곡의 히든 해금 조건을 한 줄로 띄운다. PC config.txt '히든해금표시'. 기본 켜짐. hiddenGuide.ts 참고. */
    showHiddenGuide: boolean;
}

export let currentConfig: ModConfig = {
    autoPlay: false,
    forcePerfect: true,
    blockFever: false,
    enableCinema: true,
    showGhostNotes: true,
    forceChristmas: false,
    enableSpineSkin: true,
    showHiddenGuide: true
};

const DEFAULT_CONFIG_TEXT = `# ============================================================================
#  [Muse Dash Mod Config - save custom key]
#  이 파일을 편집하여 오토플레이, 판정 강제, 피버, 시네마 등을 제어할 수 있습니다.
#  (인게임 플레이 중에도 실시간으로 감지되어 반영됩니다)
# ============================================================================

# ----------------------------------------------------------------------------
#  [1] 플레이 보조
#  - 오토플레이   : 차트를 완전 자동으로 연주합니다. (true / false)
#  - 강제퍼펙트   : 타격 판정을 무조건 Perfect로 올립니다. (true / false)
#  - 피버충전금지 : 피버 게이지가 차지 않게 막습니다. (true / false)
# ----------------------------------------------------------------------------
오토플레이=false
강제퍼펙트=true
피버충전금지=false

# ----------------------------------------------------------------------------
#  [2] 연출
#  - 시네마       : 커스텀 곡의 BGA 비디오(.mp4)를 재생합니다. (true / false)
#  - 고스트노트보이기 : 고스트 노트가 투명해지지 않게 유지합니다. (true / false)
#  - 히든해금표시 : 곡 선택창에서 공식 곡의 히든 해금 조건을 한 줄로 보여 줍니다. (true / false)
# ----------------------------------------------------------------------------
시네마=true
고스트노트보이기=true
히든해금표시=true

# ----------------------------------------------------------------------------
#  [3] 테스트용
#  - 강제크리스마스 : 날짜와 상관없이 크리스마스(12월 24·25일) 연출을 켭니다.
#                     공식 곡의 5번 씬 배경·보스가 크리스마스 판으로 바뀝니다. (true / false)
#                     커스텀 곡은 곡 info.txt의 '크리스마스 배경 = 활성화'로만 바뀝니다.
# ----------------------------------------------------------------------------
강제크리스마스=false

# ----------------------------------------------------------------------------
#  [4] 스킨
#  - 스파인스킨 : <앱 files>/skin test/ 의 커스텀 Spine 스킨을 씌웁니다. (true / false)
#                 캐릭터(character/)는 모든 곡, 노트(note/)는 크리스마스 곡에만 적용됩니다.
# ----------------------------------------------------------------------------
스파인스킨=true
`;

function ensureConfigFile(): void {
    try {
        makeDir(CONFIG_DIR);

        if (!fileExists(CONFIG_PATH)) {
            const f = new File(CONFIG_PATH, "w");
            f.write(DEFAULT_CONFIG_TEXT);
            f.flush();
            f.close();
            log({ t: "config-created", path: CONFIG_PATH });
        }
    } catch (e) {
        log({ t: "config-ensure-error", error: `${e}` });
    }
}

function parseBool(val: string, fallback: boolean): boolean {
    const v = val.trim().toLowerCase();
    if (["true", "1", "on", "yes", "활성화", "켜기", "켜짐"].includes(v)) return true;
    if (["false", "0", "off", "no", "비활성화", "끄기", "끔"].includes(v)) return false;
    return fallback;
}

let lastContent = "";
let lastActivePath = "";
let lastFileStamp = "";
let deniedPublicStamp: string | null = null;
let lastCheckTime = 0;

function reloadConfig(): void {
    guard("reload-config", () => {
        const publicStamp = fileStamp(PUBLIC_CONFIG_PATH);
        let activePath = CONFIG_PATH;
        let stamp: string | null = null;
        let text: string | null = null;

        if (publicStamp !== null && publicStamp !== deniedPublicStamp) {
            if (lastActivePath === PUBLIC_CONFIG_PATH && publicStamp === lastFileStamp) return;
            try {
                text = readUserText(PUBLIC_CONFIG_PATH);
                activePath = PUBLIC_CONFIG_PATH;
                stamp = publicStamp;
            } catch (_) {
                // Scoped Storage로 공용 폴더 접근 불가 시 앱 전용 폴더로 자동 폴백 (같은 stamp에선 재시도 안 함)
                deniedPublicStamp = publicStamp;
            }
        }

        if (text === null) {
            if (!fileExists(CONFIG_PATH)) ensureConfigFile();
            stamp = fileStamp(CONFIG_PATH);
            if (stamp === null) return;
            if (lastActivePath === CONFIG_PATH && stamp === lastFileStamp) return;
            text = readUserText(CONFIG_PATH);
        }

        lastActivePath = activePath;
        lastFileStamp = stamp!;
        if (text === lastContent) return;
        lastContent = text;

        const lines = text.split(/\r?\n/);
        for (const raw of lines) {
            const line = raw.trim();
            if (!line || line.startsWith("#") || line.startsWith("//")) continue;

            const eq = line.indexOf("=");
            if (eq < 0) continue;

            const key = line.substring(0, eq).replace(/\s+/g, "").toLowerCase();
            const val = line.substring(eq + 1).trim();

            if (key === "오토플레이" || key === "autoplay") {
                currentConfig.autoPlay = parseBool(val, currentConfig.autoPlay);
            } else if (key === "강제퍼펙트" || key === "forceperfect" || key === "올퍼펙트") {
                currentConfig.forcePerfect = parseBool(val, currentConfig.forcePerfect);
            } else if (key === "피버충전금지" || key === "blockfever" || key === "피버차단") {
                currentConfig.blockFever = parseBool(val, currentConfig.blockFever);
            } else if (key === "시네마" || key === "cinema" || key === "bga") {
                currentConfig.enableCinema = parseBool(val, currentConfig.enableCinema);
            } else if (key === "고스트노트보이기" || key === "공식곡에서도고스트노트보이기" || key === "ghostnotes") {
                currentConfig.showGhostNotes = parseBool(val, currentConfig.showGhostNotes);
            } else if (key === "강제크리스마스" || key === "크리스마스" || key === "forcechristmas") {
                currentConfig.forceChristmas = parseBool(val, currentConfig.forceChristmas);
            } else if (key === "스파인스킨" || key === "커스텀스킨" || key === "enablespineskin" || key === "spineskin") {
                currentConfig.enableSpineSkin = parseBool(val, currentConfig.enableSpineSkin);
            } else if (key === "히든해금표시" || key === "히든해금" || key === "hiddenguide") {
                currentConfig.showHiddenGuide = parseBool(val, currentConfig.showHiddenGuide);
            }
        }

        // 각 모듈에 전역 설정 즉시 전달
        setGlobalAutoPlay(currentConfig.autoPlay);
        setForcePerfect(currentConfig.forcePerfect);
        setGlobalBlockFever(currentConfig.blockFever);
        setHiddenGuideEnabled(currentConfig.showHiddenGuide);

        log({
            t: "config-loaded",
            source: activePath,
            autoPlay: currentConfig.autoPlay,
            forcePerfect: currentConfig.forcePerfect,
            blockFever: currentConfig.blockFever,
            enableCinema: currentConfig.enableCinema,
            showGhostNotes: currentConfig.showGhostNotes,
            forceChristmas: currentConfig.forceChristmas,
            enableSpineSkin: currentConfig.enableSpineSkin,
            showHiddenGuide: currentConfig.showHiddenGuide
        });
    });
}

export function installConfig(): void {
    ensureConfigFile();
    reloadConfig();

    // 1초 주기로 실시간 설정 변경 감지 (PC InputOverlay.LoadConfigIfNeeded 이식)
    onFrame("config", () => {
        const now = Date.now();
        if (now - lastCheckTime > 1000) {
            lastCheckTime = now;
            reloadConfig();
        }
    });

    log({ t: "config-ready" });
}
