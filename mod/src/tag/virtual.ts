// 가상 곡(1999-N, 숙주 MusicInfo 얕은 복제)·가상 앨범 만들기와 그 조회 표 (customTag.ts에서 분리, 2026-11-13).
import { log } from "../log.js";
import { pinnedString, readIl2CppString } from "../native.js";
import { gameClass } from "../il2cpp.js";
import { hasMapForLevel } from "../hwa/chartFiles.js";
import { ALBUM_UID, FALLBACK_HOST_UID, TAG_INDEX, TAG_UID, VIRTUAL_PREFIX } from "../hwa/library.js";
import type { HwaSong } from "../hwa/library.js";

export const ALBUM_TITLE = "실험 앨범";
const ALBUM_JSON_NAME = "custom_album_1998_0";   // 가상 앨범(AlbumsInfo.jsonName) 표시용
const ALBUM_PREFAB = "album_0";

// MusicInfo 오프셋 (dump.cs). MusicExInfo는 0xE8에 값으로 박힌 struct라 MemberwiseClone이 그대로 복사한다.
const BASE_DATA_LIST_INDEX = 0x10;   // BaseDataObject.<listIndex>k__BackingField — 앨범 현지화 표 행 번호
const MI = {
    listIndex: BASE_DATA_LIST_INDEX,
    uid: 0x20, name: 0x28, author: 0x30, music: 0x40, demo: 0x48, cover: 0x50, levelDesigner: 0x70,
    difficulty: [0xA0, 0xA8, 0xB0, 0xB8, 0xC0], callBackDifficulty: [0xC8, 0xCC, 0xD0, 0xD4, 0xD8],
    exAlbumUidIndex: 0xEC,   // get_albumIndex 가 읽음
    exAlbumUidName: 0xF8     // get_albumUidName 이 먼저 봄
};

function setStr(obj: Il2Cpp.Object, offset: number, value: string | null): void {
    obj.handle.add(offset).writePointer(value === null ? NULL : pinnedString(value));
}

export const VIRTUAL_LIST_INDEX_BASE = 100000;
export const localByClone = new Map<string, Il2Cpp.Object>();
export const localByListIndex = new Map<number, Il2Cpp.Object>();
export const VIRTUAL_ALBUM_LIST_INDEX = VIRTUAL_LIST_INDEX_BASE;
export const virtualClones = new Set<string>();
const clonesByUid = new Map<string, Il2Cpp.Object>();

export type AssetKind = "cover" | "music" | "demo";
export const assetRequests = new Map<string, { kind: AssetKind; song: HwaSong; hostName: string }>();
export const assetCache = new Map<string, Il2Cpp.Object>();
export const hostMusicNames = new Set<string>();
export const nonSuffixHostMusic = new Set<string>();
export const assetKey = (kind: AssetKind, song: HwaSong) => `hwa_${kind}_${song.virtualUid}`;

export function makeVirtualSong(db: Il2Cpp.Object, song: HwaSong): Il2Cpp.Object | null {
    const existing = clonesByUid.get(song.virtualUid);
    if (existing && !existing.isNull()) {
        db.field<Il2Cpp.Object>("m_AllMusicInfo").value.method("set_Item").invoke(Il2Cpp.string(song.virtualUid), existing);
        return existing;
    }

    const hostUid = song.manifest.uid || FALLBACK_HOST_UID;
    const getInfo = db.method<Il2Cpp.Object>("GetMusicInfoFromAll");
    let host = getInfo.invoke(Il2Cpp.string(hostUid));
    if (!host || host.isNull()) {
        log({ t: "tag-host-missing", song: song.name, hostUid, fallback: FALLBACK_HOST_UID });
        host = getInfo.invoke(Il2Cpp.string(FALLBACK_HOST_UID));
        if (!host || host.isNull()) return null;
    }
    const clone = host.method<Il2Cpp.Object>("MemberwiseClone").invoke();
    clone.ref(true);

    song.hostMaps = MI.difficulty.flatMap((offset, i) => {
        const level = readIl2CppString(host!.handle.add(offset).readPointer());
        return hasMapForLevel(level) ? [i + 1] : [];
    });

    const m = song.manifest;
    const index = VIRTUAL_LIST_INDEX_BASE + localByListIndex.size + 1;
    const suffix = song.virtualUid.slice(VIRTUAL_PREFIX.length);
    const hostAsset = (field: string) => host!.field<Il2Cpp.String>(field).value?.content ?? null;
    const title = m.customTitle || m.title || `화영왕 ${suffix}`;
    const author = m.customArtist || m.artist || `화영왕 ${suffix}`;
    setStr(clone, MI.uid, song.virtualUid);
    setStr(clone, MI.name, title);
    setStr(clone, MI.author, author);
    setStr(clone, MI.levelDesigner, m.levelDesigner || author);
    clone.handle.add(MI.listIndex).writeS32(index);

    const hostMusic = hostAsset("music");
    if (hostMusic) {
        hostMusicNames.add(hostMusic);
        if (!hostMusic.endsWith("_music")) nonSuffixHostMusic.add(hostMusic);
    }
    const registeredAssets: AssetKind[] = [];
    const swaps: [AssetKind, number, string | null][] = [
        ["cover", MI.cover, song.coverPath], ["demo", MI.demo, song.musicPath]
    ];
    for (const [kind, offset, path] of swaps) {
        const hostName = hostAsset(kind);
        if (!path || !hostName) continue;
        const key = assetKey(kind, song);
        setStr(clone, offset, key);
        assetRequests.set(key, { kind, song, hostName });
        registeredAssets.push(kind);
    }

    const diffs = [m.difficulty1, m.difficulty2, m.difficulty3, m.difficulty4, m.difficulty5].map(d => (d == null ? 0 : d));
    diffs.forEach((d, i) => {
        setStr(clone, MI.difficulty[i], String(d));
        clone.handle.add(MI.callBackDifficulty[i]).writeS32(d);
    });
    clone.handle.add(MI.exAlbumUidIndex).writeS32(TAG_INDEX);
    setStr(clone, MI.exAlbumUidName, ALBUM_UID);

    const local = gameClass("Assets.Scripts.Database.LocalALBUMInfo").new();
    local.field<Il2Cpp.String>("name").value = Il2Cpp.string(title);
    local.field<Il2Cpp.String>("author").value = Il2Cpp.string(author);
    local.ref(true);
    localByClone.set(clone.handle.toString(), local);
    virtualClones.add(clone.handle.toString());
    localByListIndex.set(index, local);
    clonesByUid.set(song.virtualUid, clone);

    const all = db.field<Il2Cpp.Object>("m_AllMusicInfo").value;
    all.method("set_Item").invoke(Il2Cpp.string(song.virtualUid), clone);
    const check = getInfo.invoke(Il2Cpp.string(song.virtualUid));
    const ok = !!check && !check.isNull() && check.handle.equals(clone.handle);
    log({ t: "tag-virtual-song", uid: song.virtualUid, host: hostUid, hostMaps: song.hostMaps, title, diffs, listIndex: index, assets: registeredAssets, ok });
    return ok ? clone : null;
}

export function makeAlbum(): Il2Cpp.Object | null {
    const configManager = gameClass("Assets.Scripts.PeroTools.Managers.ConfigManager").method<Il2Cpp.Object>("get_instance").invoke();
    const albumsClass = gameClass("Assets.Scripts.Database.DBConfigAlbums");
    const albums = configManager.method<Il2Cpp.Object>("GetConfigObject", 1).inflate(albumsClass).invoke(-1);
    if (!albums || albums.isNull()) return null;
    const items = albums.field<Il2Cpp.Object>("m_Items").value;
    const count = items.method<number>("get_Count").invoke();
    if (count === 0) return null;
    for (let i = 0; i < count; i++) {
        const it = items.method<Il2Cpp.Object>("get_Item").invoke(i);
        if (it.field<Il2Cpp.String>("uid").value?.content === ALBUM_UID) return it;
    }
    const album = items.method<Il2Cpp.Object>("get_Item").invoke(0).method<Il2Cpp.Object>("MemberwiseClone").invoke();
    album.ref(true);
    album.field<Il2Cpp.String>("uid").value = Il2Cpp.string(ALBUM_UID);
    album.field<Il2Cpp.String>("title").value = Il2Cpp.string(ALBUM_TITLE);
    album.field<Il2Cpp.String>("tag").value = Il2Cpp.string(TAG_UID);
    album.field<Il2Cpp.String>("jsonName").value = Il2Cpp.string(ALBUM_JSON_NAME);
    album.field<Il2Cpp.String>("prefabsName").value = Il2Cpp.string(ALBUM_PREFAB);
    album.field<boolean>("needPurchase").value = false;
    album.field<boolean>("free").value = true;
    album.handle.add(album.class.field("pay_ids").offset).writePointer(NULL);
    album.handle.add(BASE_DATA_LIST_INDEX).writeS32(VIRTUAL_ALBUM_LIST_INDEX);
    items.method("Add").invoke(album);
    return album;
}
