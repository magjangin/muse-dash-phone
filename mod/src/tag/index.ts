// 커스텀 태그 "실험 모드" + 가상 앨범(1999-0) + 가상 곡(1999-N, 숙주 곡 MusicInfo 얕은 복제) 주입.
// PC 모드 Patches/UI/Custom/Tags/CustomTagRegistry.cs + Support/CustomTagRegistrySupport.cs + CustomTagPatch.cs 이식본.
// 게임 자체의 커스텀 태그 구조(DBConfigCustomTags.CustomTagInfo → AlbumTagInfo.InitCustomTagInfo → DBMusicTag.AddAlbumTagData)를 그대로 쓴다.
// 파일 나눔(2026-11-13): virtual.ts(가상 곡·앨범), icon.ts(태그 아이콘), sprite.ts(커버), 여기(태그 등록·훅).
import { perfMark } from "../perf.js";
import { installCustomAudio } from "../audio/index.js";
import { guard, keepCallback, log } from "../log.js";
import { endsWithMusicUtf16, pinnedString, readIl2CppString, startsWithHwa } from "../native.js";
import { dbMusicTag, gameClass, isUnityAlive } from "../il2cpp.js";
import { TAG_INDEX, TAG_UID, allSongs } from "../hwa/library.js";
import type { HwaSong } from "../hwa/library.js";
import { battleSong, currentCustomSong, setBattleAudioLength } from "../customChart.js";
import { getTagIconPath } from "./icon.js";
import { spriteFromFile } from "./sprite.js";
import { CURRENT_TAG, shouldSkipTagRefresh } from "./refreshRules.js";
import {
    ALBUM_TITLE, VIRTUAL_ALBUM_LIST_INDEX, VIRTUAL_LIST_INDEX_BASE,
    assetCache, assetKey, assetRequests, hostMusicNames, localByClone, localByListIndex,
    makeAlbum, makeVirtualSong, nonSuffixHostMusic, virtualClones
} from "./virtual.js";

const TAG_NAMES: [string, string][] = [
    ["Korean", "실험 모드"], ["English", "Experiment Mod"], ["Japanese", "実験モード"],
    ["ChineseSimplified", "实验模式"], ["ChineseTraditional", "實驗模式"]
];
const BASE_DATA_LIST_INDEX = 0x10;

let virtualAlbum: Il2Cpp.Object | null = null;
let registerCount = 0;

function newList(element: Il2Cpp.Class, items: (Il2Cpp.Object | Il2Cpp.String)[]): Il2Cpp.Object {
    const list = Il2Cpp.corlib.class("System.Collections.Generic.List`1").inflate(element).new();
    for (const it of items) list.method("Add").invoke(it);
    list.ref(true);
    return list;
}

function stringList(values: string[]): Il2Cpp.Object {
    return newList(Il2Cpp.corlib.class("System.String"), values.map(v => Il2Cpp.string(v)));
}

function registerTag(): void {
    const songs = allSongs();
    if (songs.length === 0) return;
    const db = dbMusicTag();
    if (!db) {
        log({ t: "tag-skip", reason: "DBMusicTag 없음" });
        return;
    }

    const uids: string[] = [];
    for (const s of songs) {
        guard(`tag-song-${s.name}`, () => { if (makeVirtualSong(db, s)) uids.push(s.virtualUid); });
    }

    const languages = Il2Cpp.corlib.class("System.Collections.Generic.Dictionary`2")
        .inflate(Il2Cpp.corlib.class("System.String"), Il2Cpp.corlib.class("System.String")).new();
    for (const [lang, name] of TAG_NAMES) languages.method("set_Item").invoke(Il2Cpp.string(lang), Il2Cpp.string(name));
    languages.ref(true);

    const custom = gameClass("Assets.Scripts.Database.DBConfigCustomTags").nested("CustomTagInfo").new();
    custom.ref(true);
    custom.field<Il2Cpp.Object>("tag_name").value = languages;
    const iconPath = getTagIconPath();
    if (iconPath) custom.field<Il2Cpp.String>("tag_picture").value = Il2Cpp.string(`file://${iconPath}`);
    const uidList = stringList(uids);
    custom.field<Il2Cpp.Object>("music_list").value = uidList;

    const tag = gameClass("Assets.Scripts.Database.DataClass.AlbumTagInfo").new();
    tag.ref(true);
    tag.field<Il2Cpp.String>("name").value = Il2Cpp.string("Experiment Mod");
    tag.field<Il2Cpp.String>("tagUid").value = Il2Cpp.string(TAG_UID);
    tag.field<Il2Cpp.String>("iconName").value = Il2Cpp.string("IconCustomAlbums");
    tag.method("InitCustomTagInfo").invoke(custom);
    tag.method("SetTagUids").invoke(uidList);

    const album = makeAlbum();
    virtualAlbum = album;
    if (album) {
        const albumsInfoClass = gameClass("Assets.Scripts.Database.DBConfigAlbums").nested("AlbumsInfo");
        tag.field<Il2Cpp.Object>("m_AlbumsInfos").value = newList(albumsInfoClass, [album]);
        const displayClass = gameClass("Assets.Scripts.Database.AlbumDisplayMusic");
        const display = displayClass.alloc();
        display.method(".ctor").overload(albumsInfoClass).invoke(album);
        display.method("AddRangeMusicUid").invoke(uidList);
        display.ref(true);
        tag.field<Il2Cpp.Object>("m_DisplayMusicUids").value = newList(displayClass, [display]);
    }
    tag.field<Il2Cpp.Object>("m_MusicUids").value = uidList;

    if (!db.method<boolean>("AllAlbumTagsSortContains").invoke(TAG_INDEX)) db.method("AddCustomAlbumTagsSort").invoke(TAG_INDEX);
    db.method("AddAlbumTagData").invoke(TAG_INDEX, tag);
    registerCount++;
    log({ t: "tag-registered", n: registerCount, tagIndex: TAG_INDEX, songs: uids, album: !!album, icon: iconPath });
}

export function installCustomTag(): void {
    const tagManager = gameClass("MusicTagManager");

    Interceptor.attach(tagManager.method("InitAlbumTagInfo").virtualAddress, {
        onLeave() { guard("tag-register", registerTag); }
    });

    // bool RefreshStageDisplayMusics(int tagIndex = -1). 커스텀 태그(1999)에선 원본이 NRE를 내서 막는다.
    // -1(지금 태그)은 지금 태그가 커스텀일 때만 막는다: 통째로 막으면 곡 선택 화면 진입 때 ALL 목록이 0곡으로 남는다(refreshRules.ts).
    // 막을 때는 PC Harmony 프리픽스와 같게 false를 돌려준다(예전엔 반환형을 void로 선언해 w0가 정해지지 않았다).
    const refresh = tagManager.method("RefreshStageDisplayMusics", 1);
    const refreshOrig = new NativeFunction(refresh.virtualAddress, "bool", ["pointer", "int", "pointer"]);
    const dbTagOffset = tagManager.field("m_DbMusicTag").offset;
    const curTagOffset = gameClass("Assets.Scripts.Database.DBMusicTag").field("m_CurSelectedTagIndex").offset;
    const currentTag = (self: NativePointer): number | null => {
        try {
            const db = self.add(dbTagOffset).readPointer();
            return db.isNull() ? null : db.add(curTagOffset).readS32();
        } catch (_) {
            return null;
        }
    };
    let loggedRefresh = 0;
    Interceptor.replace(refresh.virtualAddress, keepCallback(new NativeCallback((self: NativePointer, tagIndex: number, method: NativePointer) => {
        const cur = tagIndex === CURRENT_TAG ? currentTag(self) : null;
        const skip = shouldSkipTagRefresh(tagIndex, cur, TAG_INDEX);
        if (loggedRefresh < 6 && tagIndex === CURRENT_TAG) { loggedRefresh++; log({ t: "tag-refresh", tagIndex, current: cur, skip }); }
        if (skip) return 0;
        return refreshOrig(self, tagIndex, method) as number;
    }, "bool", ["pointer", "int", "pointer"])));

    // 가상 곡 제목·작곡가: listIndex 정수 프리체크로 공식 곡 500+개에 대한 .toString() / Map 조회 제거.
    const getLocalAddr = gameClass("Assets.Scripts.Database.MusicInfo").method("GetLocal").virtualAddress;
    const getLocalOriginal = new NativeFunction(getLocalAddr, "pointer", ["pointer", "int", "pointer"]);
    Interceptor.replace(getLocalAddr, keepCallback(new NativeCallback((self: NativePointer, language: number, method: NativePointer) => {
        try {
            if (!self.isNull() && self.add(BASE_DATA_LIST_INDEX).readS32() >= VIRTUAL_LIST_INDEX_BASE) {
                const local = localByClone.get(self.toString());
                if (local) return local.handle;
            }
        } catch (_) { /* 폴백 */ }
        return getLocalOriginal(self, language, method) as NativePointer;
    }, "pointer", ["pointer", "int", "pointer"])));

    const byIndexAddr = gameClass("Assets.Scripts.Database.DBConfigLocalALBUM").method("GetLocalAlbumInfoByIndex").virtualAddress;
    const byIndexOriginal = new NativeFunction(byIndexAddr, "pointer", ["pointer", "int", "pointer"]);
    Interceptor.replace(byIndexAddr, keepCallback(new NativeCallback((self: NativePointer, index: number, method: NativePointer) => {
        try {
            const local = index >= VIRTUAL_LIST_INDEX_BASE ? localByListIndex.get(index) : undefined;
            if (local) return local.handle;
        } catch (_) { /* 폴백 */ }
        return byIndexOriginal(self, index, method) as NativePointer;
    }, "pointer", ["pointer", "int", "pointer"])));

    const byMusicAddr = gameClass("Assets.Scripts.Database.DBConfigAlbums").method("GetAlbumInfoByMusicInfo", 1).virtualAddress;
    const byMusicOriginal = new NativeFunction(byMusicAddr, "pointer", ["pointer", "pointer", "pointer"]);
    Interceptor.replace(byMusicAddr, keepCallback(new NativeCallback((self: NativePointer, info: NativePointer, method: NativePointer) => {
        try {
            if (virtualAlbum && !info.isNull() && info.add(BASE_DATA_LIST_INDEX).readS32() >= VIRTUAL_LIST_INDEX_BASE && virtualClones.has(info.toString())) {
                return virtualAlbum.handle;
            }
        } catch (_) { /* 폴백 */ }
        return byMusicOriginal(self, info, method) as NativePointer;
    }, "pointer", ["pointer", "pointer", "pointer"])));

    const albumTitleAddr = gameClass("Assets.Scripts.Database.DBConfigLocalAlbums").method("GetLocalTitleByIndex", 1).virtualAddress;
    const albumTitleOriginal = new NativeFunction(albumTitleAddr, "pointer", ["pointer", "int", "pointer"]);
    Interceptor.replace(albumTitleAddr, keepCallback(new NativeCallback((self: NativePointer, index: number, method: NativePointer) => {
        if (index === VIRTUAL_ALBUM_LIST_INDEX) return pinnedString(ALBUM_TITLE);
        return albumTitleOriginal(self, index, method) as NativePointer;
    }, "pointer", ["pointer", "int", "pointer"])));

    const audio = installCustomAudio();
    let warmed = false;
    let battleBgmDepth = 0;
    const trackBattleBgm = (addr: NativePointer) => Interceptor.attach(addr, {
        onEnter() { battleBgmDepth++; },
        onLeave() { if (battleBgmDepth > 0) battleBgmDepth--; }
    });
    trackBattleBgm(gameClass("FormulaBase.StageBattleComponent").method("PlayMusic").virtualAddress);
    trackBattleBgm(gameClass("Assets.Scripts.PeroTools.Managers.AudioManager").method("LoadBgm").virtualAddress);

    Interceptor.attach(Il2Cpp.module.base.add(0x1FDA3D4), {   // ResourcesManager.LoadFromName<T>(string) 공유 본체
        onEnter(args) {
            const p = args[1];
            if (p.isNull()) return;
            // 핫 경로 제로 할당 프리필터: 99% 이상의 일반 에셋은 UTF-16 디코드·Map 조회 없이 즉시 통과한다.
            const isHwa = startsWithHwa(p);
            if (!isHwa && battleBgmDepth === 0 && !endsWithMusicUtf16(p) && nonSuffixHostMusic.size === 0 && !battleSong()) {
                return;
            }
            const name = readIl2CppString(p);
            if (!name) return;
            if (isHwa) {
                const req = assetRequests.get(name);
                if (req) {
                    (this as any).asset = name;
                    args[1] = pinnedString(req.hostName);
                }
                return;
            }
            if (battleBgmDepth > 0 || name.endsWith("_music") || hostMusicNames.has(name)) {
                const song = battleSong() ?? currentCustomSong();
                if (song?.musicPath) {
                    (this as any).music = { name, song };
                } else {
                    audio.clearLastPreview();
                }
            }
        },
        onLeave(ret) {
            const musicReq = (this as any).music as { name: string; song: HwaSong } | undefined;
            if (ret.isNull() && ((this as any).asset || musicReq)) {
                log({ t: "asset-load-null", asset: (this as any).asset ?? null, music: musicReq?.name ?? null });
            }
            if (musicReq) {
                const key = assetKey("music", musicReq.song);
                (this as any).asset = key;
                if (!assetRequests.has(key)) assetRequests.set(key, { kind: "music", song: musicReq.song, hostName: musicReq.name });
            }
            const key: string | undefined = (this as any).asset;
            if (!key) return;
            guard("asset-swap", () => {
                const req = assetRequests.get(key)!;
                const started = Date.now();
                let made: Il2Cpp.Object | null;
                if (req.kind === "cover") {
                    if (!warmed) { warmed = true; audio.warmAll(allSongs()); }
                    const cached = assetCache.get(key) ?? null;
                    if (isUnityAlive(cached)) {
                        made = cached;
                    } else {
                        if (cached) assetCache.delete(key);
                        made = spriteFromFile(req.song.coverPath!);
                        if (made) assetCache.set(key, made);
                        const ms = Date.now() - started;
                        log({ t: "asset-made", key, kind: req.kind, ms });
                        perfMark(`cover:${ms}`);
                    }
                } else if (req.kind === "demo") {
                    made = audio.preview(req.song);
                } else {
                    made = audio.music(req.song);
                }
                if (!made || made.isNull()) { log({ t: "asset-fail", key }); return; }
                ret.replace(made.handle);
                if (req.kind === "music") setBattleAudioLength(made.method<number>("get_length").invoke(), req.song.virtualUid);
            });
        }
    });
    log({ t: "custom-tag-ready" });
}
