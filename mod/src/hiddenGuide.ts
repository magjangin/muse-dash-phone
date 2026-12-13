// 곡 선택창(PnlStage)에서 고른 곡에 히든이 있으면 해금 조건을 한 줄로 띄운다 (PC 모드 Patches/Menu/Stage/HiddenUnlockGuide*.cs 이식).
// 예: "히든 해금: Master 버튼 여러 번 연타". 문구 규칙은 hiddenUnlockText.ts.
//
// 데이터: 게임 설정 DBConfigHideMusic(에셋 hideMusic)의 곡별 invokeType / diffIndex. 게임은 세션 중 이 설정을 바꾸지 않으므로
// 처음 한 번 읽어 uid → 문구 표로 만든다. 읽기가 예외로 실패하면(게임 구조 변경) 세션 동안 가이드만 끈다.
// 자리: 1순위 위쪽 탭 줄(PnlStage.m_BtnOwn의 부모) 바로 아래, 못 찾으면 아티스트 이름 바로 아래(PC 실측 계층).
// 켜고 끄기: config.txt '히든해금표시'(기본 켜짐), 바꾸면 곡을 다시 고르지 않아도 바로 반영.
import { log } from "./log.js";
import { gameClass, isUnityAlive, makeColor, makeVector2, makeVector3, newGameObject, unityClass } from "./il2cpp.js";
import { describeHiddenUnlock, isGuideCandidate } from "./hiddenUnlockText.js";

const GUIDE_NAME = "HwaHiddenUnlockGuide";
const FONT_SCALE = 0.8;                 // 아티스트 이름 글자의 0.8배
const GAP_BELOW_TAB_BAR = 8;            // 부모 좌표 단위
const GAP_BELOW_ARTIST = 4;
const MAX_FAILURES = 5;                 // 연속 실패가 이만큼이면 세션 동안 끈다(PC FeatureGuard와 같은 역할)

let enabled = true;
let brokenForSession = false;
let failures = 0;
let table: Map<string, string> | null = null;
let tableUnavailable = false;
let guideHandle: Il2Cpp.GCHandle | null = null;   // UnityEngine.UI.Text
let stageHandle: Il2Cpp.GCHandle | null = null;   // 마지막 PnlStage
let lastUid: string | null = null;
let loggedLayout = false;
let loggedFallback = false;

function alive(h: Il2Cpp.GCHandle | null): Il2Cpp.Object | null {
    const o = h?.target ?? null;
    return isUnityAlive(o) ? o : null;
}

function hold(h: Il2Cpp.GCHandle | null, o: Il2Cpp.Object): Il2Cpp.GCHandle {
    if (h && h.target?.handle.equals(o.handle)) return h;
    h?.free();
    return o.ref(true);
}

function readTable(): Map<string, string> | null {
    if (table || tableUnavailable) return table;
    try {
        const mgr = gameClass("Assets.Scripts.PeroTools.Managers.ConfigManager").method<Il2Cpp.Object>("get_instance").invoke();
        if (!mgr || mgr.isNull()) return null;
        const cls = gameClass("Assets.Scripts.Database.DBConfigHideMusic");
        const config = mgr.method<Il2Cpp.Object>("GetConfigObject", 1).inflate<Il2Cpp.Object>(cls).invoke(-1);
        const items = config && !config.isNull() ? config.field<Il2Cpp.Object>("m_Items").value : null;
        if (!items || items.isNull()) return null;   // 설정이 아직 안 올라왔다 → 다음 선택 때 다시
        const n = items.method<number>("get_Count").invoke();
        if (n === 0) return null;
        const out = new Map<string, string>();
        for (let i = 0; i < n; i++) {
            const info = items.method<Il2Cpp.Object>("get_Item").invoke(i);
            if (!info || info.isNull()) continue;
            const uid = info.field<Il2Cpp.String>("musicUid").value;
            if (!uid || uid.isNull() || !uid.content) continue;
            const text = describeHiddenUnlock(info.field<number>("invokeType").value, info.field<number>("diffIndex").value);
            if (text !== null) out.set(uid.content, text);
        }
        table = out;
        log({ t: "hidden-guide-table", rules: n, shown: out.size });
        return table;
    } catch (e) {
        tableUnavailable = true;
        log({ t: "hidden-guide-table-error", error: `${e}` });
        return null;
    }
}

const go = (component: Il2Cpp.Object) => component.method<Il2Cpp.Object>("get_gameObject").invoke();
const tf = (component: Il2Cpp.Object) => component.method<Il2Cpp.Object>("get_transform").invoke();
const activeSelf = (component: Il2Cpp.Object) => go(component).method<boolean>("get_activeSelf").invoke();
const setActive = (component: Il2Cpp.Object, on: boolean) => go(component).method("SetActive").invoke(on);
const objName = (o: Il2Cpp.Object) => go(o).method<Il2Cpp.String>("get_name").invoke().content ?? "?";

function createGuide(stage: Il2Cpp.Object, artist: Il2Cpp.Object): Il2Cpp.Object {
    const obj = newGameObject(GUIDE_NAME);
    // 새 GameObject는 Default 레이어(0)다. 곡 선택창 카메라 Camera_2D는 UI 레이어만 그려서(cullingMask 32) 그대로면 안 보인다
    // (2026-12-13 실기: 활성·위치·글자 폭 모두 정상인데 화면에 없음). 아티스트 글자의 레이어를 따른다.
    obj.method("set_layer").invoke(go(artist).method<number>("get_layer").invoke());
    obj.method<Il2Cpp.Object>("get_transform").invoke().method("SetParent", 2).invoke(tf(stage), false);
    const text = obj.method<Il2Cpp.Object>("AddComponent", 1).invoke(unityClass("UnityEngine.UI", "UnityEngine.UI.Text").type.object);
    text.method("set_font").invoke(artist.method<Il2Cpp.Object>("get_font").invoke());   // 게임 폰트라 한글이 그대로 나온다
    text.method("set_fontSize").invoke(Math.max(12, Math.round(artist.method<number>("get_fontSize").invoke() * FONT_SCALE)));
    text.method("set_alignment").invoke(1);              // TextAnchor.UpperCenter
    text.method("set_horizontalOverflow").invoke(1);     // HorizontalWrapMode.Overflow
    text.method("set_verticalOverflow").invoke(1);       // VerticalWrapMode.Overflow
    text.method("set_color").invoke(makeColor(1, 0.86, 0.35, 1));
    // 문구가 버튼 위에 겹쳐도 터치를 가로채면 안 된다. 히든 해금이 바로 난이도 버튼 연타다.
    text.method("set_raycastTarget").invoke(false);
    const outline = obj.method<Il2Cpp.Object>("AddComponent", 1).invoke(unityClass("UnityEngine.UI", "UnityEngine.UI.Outline").type.object);
    outline.method("set_effectColor").invoke(makeColor(0, 0, 0, 0.8));
    outline.method("set_effectDistance").invoke(makeVector2(1.5, -1.5));
    const rect = text.method<Il2Cpp.Object>("get_rectTransform").invoke();
    rect.method("set_anchorMin").invoke(makeVector2(0.5, 0.5));
    rect.method("set_anchorMax").invoke(makeVector2(0.5, 0.5));
    rect.method("set_pivot").invoke(makeVector2(0.5, 1));   // 위쪽 가운데가 기준점
    return text;
}

function vec(v: Il2Cpp.ValueType): { x: number; y: number } {
    return { x: v.field<number>("x").value, y: v.field<number>("y").value };
}

/** RectTransform.rect → xMin·xMax·yMin·yMax (자기 좌표). */
function rectOf(rt: Il2Cpp.Object): { xMin: number; xMax: number; yMin: number; yMax: number } {
    const r = rt.method<Il2Cpp.ValueType>("get_rect").invoke();
    const x = r.field<number>("m_XMin").value, y = r.field<number>("m_YMin").value;
    return { xMin: x, xMax: x + r.field<number>("m_Width").value, yMin: y, yMax: y + r.field<number>("m_Height").value };
}

function path(t: Il2Cpp.Object | null): string {
    const parts: string[] = [];
    for (let i = 0; t && !t.isNull() && i < 8; i++) {
        parts.push(objName(t));
        t = t.method<Il2Cpp.Object>("get_parent").invoke();
    }
    return parts.join(" <- ");
}

/** 문구의 월드 배율을 아티스트 이름에 맞춰 어느 부모 아래서든 같은 크기로 보이게 한다. */
function matchWorldScale(guideRect: Il2Cpp.Object, target: { x: number; y: number }): void {
    const parent = guideRect.method<Il2Cpp.Object>("get_parent").invoke();
    const ps = parent && !parent.isNull() ? vec(parent.method<Il2Cpp.ValueType>("get_lossyScale").invoke()) : { x: 1, y: 1 };
    guideRect.method("set_localScale").invoke(makeVector3(ps.x !== 0 ? target.x / ps.x : 1, ps.y !== 0 ? target.y / ps.y : 1, 1));
}

/** 탭 줄(= m_BtnOwn의 부모) 아래 켜진 버튼들의 범위 바로 아래 가운데. 이름이나 글자로 찾지 않는다(PC와 같음). */
function placeBelowTabBar(guide: Il2Cpp.Object, stage: Il2Cpp.Object, artist: Il2Cpp.Object): boolean {
    const own = stage.field<Il2Cpp.Object>("m_BtnOwn").value;
    if (!isUnityAlive(own)) return false;
    const bar = tf(own).method<Il2Cpp.Object>("get_parent").invoke();
    if (!bar || bar.isNull()) return false;
    const buttonType = unityClass("UnityEngine.UI", "UnityEngine.UI.Button").type.object;
    let found = false, xMin = 0, xMax = 0, yMin = 0;
    const seen: object[] = [];
    const n = bar.method<number>("get_childCount").invoke();
    for (let i = 0; i < n; i++) {
        const child = bar.method<Il2Cpp.Object>("GetChild").invoke(i);
        const on = activeSelf(child);
        const button = child.method<Il2Cpp.Object>("GetComponent", 1).invoke(buttonType);
        const isButton = isUnityAlive(button);
        if (!loggedLayout) seen.push({ name: objName(child), on, isButton });
        if (!on || !isButton) continue;
        const r = rectOf(child);
        const p = vec(child.method<Il2Cpp.ValueType>("get_localPosition").invoke());
        const s = vec(child.method<Il2Cpp.ValueType>("get_localScale").invoke());
        const left = p.x + r.xMin * s.x, right = p.x + r.xMax * s.x, bottom = p.y + r.yMin * s.y;
        xMin = found ? Math.min(xMin, left) : left;
        xMax = found ? Math.max(xMax, right) : right;
        yMin = found ? Math.min(yMin, bottom) : bottom;
        found = true;
    }
    if (!found) return false;
    const guideRect = guide.method<Il2Cpp.Object>("get_rectTransform").invoke();
    if (!guideRect.method<Il2Cpp.Object>("get_parent").invoke().handle.equals(bar.handle)) guideRect.method("SetParent", 2).invoke(bar, false);
    matchWorldScale(guideRect, vec(artist.method<Il2Cpp.Object>("get_rectTransform").invoke().method<Il2Cpp.ValueType>("get_lossyScale").invoke()));
    const fontSize = guide.method<number>("get_fontSize").invoke();
    guideRect.method("set_sizeDelta").invoke(makeVector2(Math.max(xMax - xMin, 600), fontSize * 1.3));
    guideRect.method("set_localPosition").invoke(makeVector3((xMin + xMax) / 2, yMin - GAP_BELOW_TAB_BAR, 0));
    guideRect.method("SetAsLastSibling").invoke();
    if (!loggedLayout) {
        loggedLayout = true;
        log({ t: "hidden-guide-layout", at: "tab-bar", bar: path(bar), children: seen, xMin, xMax, yMin, fontSize, artist: path(tf(artist)),
              layer: go(guide).method<number>("get_layer").invoke() });
    }
    return true;
}

/**
 * 대체 자리: 아티스트 이름 글자 바로 아래. 부모는 아티스트를 그리는 캔버스다(PC 실측: 아티스트 줄의 자식이면 마스크에 잘리고,
 * PnlStage 아래면 나중에 그려지는 헤더 캔버스 밑에 깔렸다).
 */
function placeBelowArtist(guide: Il2Cpp.Object, stage: Il2Cpp.Object, artist: Il2Cpp.Object): void {
    const artistRect = artist.method<Il2Cpp.Object>("get_rectTransform").invoke();
    const guideRect = guide.method<Il2Cpp.Object>("get_rectTransform").invoke();
    const canvas = artist.method<Il2Cpp.Object>("get_canvas").invoke();
    const parent = isUnityAlive(canvas) ? tf(canvas) : tf(stage);
    if (!guideRect.method<Il2Cpp.Object>("get_parent").invoke().handle.equals(parent.handle)) guideRect.method("SetParent", 2).invoke(parent, false);
    const r = rectOf(artistRect);
    const height = r.yMax - r.yMin;
    const preferred = artist.method<number>("get_preferredHeight").invoke();
    const textHeight = Math.min(preferred, height > 0 ? height : preferred);
    const vertical = Math.floor(artist.method<number>("get_alignment").invoke() / 3);   // TextAnchor 0~2 Upper, 3~5 Middle, 6~8 Lower
    const glyphBottom = vertical === 0 ? r.yMax - textHeight : vertical === 1 ? (r.yMin + r.yMax) / 2 - textHeight / 2 : r.yMin;
    matchWorldScale(guideRect, vec(artistRect.method<Il2Cpp.ValueType>("get_lossyScale").invoke()));
    const fontSize = guide.method<number>("get_fontSize").invoke();
    guideRect.method("set_sizeDelta").invoke(makeVector2(Math.max(r.xMax - r.xMin, 600), fontSize * 1.3));
    const world = artistRect.method<Il2Cpp.ValueType>("TransformPoint", 1).invoke(makeVector3((r.xMin + r.xMax) / 2, glyphBottom - GAP_BELOW_ARTIST, 0));
    guideRect.method("set_position").invoke(world);
    guideRect.method("SetAsLastSibling").invoke();
    if (!loggedLayout) {
        loggedLayout = true;
        log({ t: "hidden-guide-layout", at: "artist", parent: path(parent), artist: path(artistRect), fontSize });
    }
}

function refreshCurrent(): void {
    const stage = alive(stageHandle);
    if (!stage) return;
    const artist = stage.field<Il2Cpp.Object>("artistNameTitle").value;
    if (!isUnityAlive(artist)) return;
    const text = enabled && isGuideCandidate(lastUid) ? (readTable()?.get(lastUid!) ?? null) : null;
    let guide = alive(guideHandle);
    if (text === null) {
        // 보여 줄 게 없으면 새로 만들지 않고, 켜져 있는 것만 숨긴다.
        if (guide && activeSelf(guide)) setActive(guide, false);
        return;
    }
    if (!guide) {
        guide = createGuide(stage, artist);
        guideHandle = hold(guideHandle, guide);
    }
    if (guide.method<Il2Cpp.String>("get_text").invoke().content !== text) guide.method("set_text").invoke(Il2Cpp.string(text));
    if (!activeSelf(guide)) setActive(guide, true);
    // 탭 버튼 구성이나 아티스트 줄 길이가 바뀔 수 있어 매번 다시 맞춘다.
    let placed = false;
    try {
        placed = placeBelowTabBar(guide, stage, artist);
    } catch (e) {
        if (!loggedFallback) log({ t: "hidden-guide-tabbar-error", error: `${e}` });
    }
    if (!placed) {
        if (!loggedFallback) { loggedFallback = true; log({ t: "hidden-guide-fallback", reason: "tab bar not found" }); }
        placeBelowArtist(guide, stage, artist);
    }
}

function runGuarded(what: string): void {
    if (brokenForSession) return;
    try {
        refreshCurrent();
        failures = 0;
    } catch (e) {
        failures++;
        log({ t: "hidden-guide-error", what, failures, error: `${e}` });
        if (failures >= MAX_FAILURES) {
            brokenForSession = true;
            log({ t: "hidden-guide-disabled", reason: "repeated failures" });
        }
    }
}

/** config.txt '히든해금표시'. 바뀌면 곡을 다시 고르지 않아도 바로 반영한다. */
export function setHiddenGuideEnabled(on: boolean): void {
    if (on === enabled) return;
    enabled = on;
    runGuarded("toggle");
}

export function installHiddenGuide(): void {
    const refreshDiffUI = gameClass("Assets.Scripts.UI.Panels.PnlStage").method("RefreshDiffUI", 1);
    // 곡을 고를 때마다 불린다(PnlStage.RefreshDiffUI(MusicInfo), private).
    Interceptor.attach(refreshDiffUI.virtualAddress, {
        onEnter(args) {
            this.stage = args[0];
            this.music = args[1];
        },
        onLeave() {
            if (brokenForSession) return;
            try {
                const stage = new Il2Cpp.Object(this.stage);
                stageHandle = hold(stageHandle, stage);
                if (this.music.isNull()) {
                    lastUid = null;
                } else {
                    lastUid = new Il2Cpp.Object(this.music).field<Il2Cpp.String>("uid").value?.content ?? null;
                }
            } catch (e) {
                log({ t: "hidden-guide-error", what: "args", error: `${e}` });
                return;
            }
            runGuarded("select");
        }
    });
    log({ t: "hidden-guide-ready" });
}
