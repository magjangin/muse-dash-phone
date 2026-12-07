// RuntimeAudioClipLoader 위에서 클립을 직접 조립하는 부품들 (customAudio.ts installCustomAudio 앞부분을 분리, 2026-11-13).
// 정책(미리 훑기·미리듣기·본곡 고르기)은 audio/index.ts에 있다. 실측 근거는 audio/index.ts 머리 주석.
import { destroyUnityObject, findClass, gameImage, isUnityAlive, keepUnityAsset, unityClass } from "../il2cpp.js";
import { oggTotalSamples } from "./ogg.js";

export const AUDIO_LOADING = 1;
export const AUDIO_LOADED = 2;

export function createAudioApi() {
    const manager = findClass("RuntimeAudioClipLoader.Manager")!;
    const readerClass = findClass("RuntimeAudioClipLoader.CustomAudioFileReader")!;
    const display = manager.nested("<>c__DisplayClass12_0")!;
    const readCallback = display.method("<Load>b__0", 1);
    const seekCallback = display.method("<Load>b__1", 1);
    const displayCtor = display.method(".ctor");
    const displayReaderField = display.field<Il2Cpp.Object>("reader");

    const clipClass = unityClass("UnityEngine.AudioModule", "UnityEngine.AudioClip");
    const pcmReader = clipClass.nested("PCMReaderCallback")!;
    const pcmSeek = clipClass.nested("PCMSetPositionCallback")!;
    const delegateCtor = (k: Il2Cpp.Class) =>
        new NativeFunction(k.method(".ctor", 2).virtualAddress, "void", ["pointer", "pointer", "pointer", "pointer"]);
    const readerCtor = delegateCtor(pcmReader);
    const seekCtor = delegateCtor(pcmSeek);
    // 7인자 Create는 두 개(_3D판 포함)라 형으로 고른다. Manager.Load가 부르는 것과 같은 판(디스어셈블 0x433BEA4).
    const createStream = clipClass.method<Il2Cpp.Object>("Create").overload("System.String", "System.Int32", "System.Int32", "System.Int32",
        "System.Boolean", "UnityEngine.AudioClip.PCMReaderCallback", "UnityEngine.AudioClip.PCMSetPositionCallback");
    const createPlain = clipClass.method<Il2Cpp.Object>("Create").overload("System.String", "System.Int32", "System.Int32", "System.Int32", "System.Boolean");
    const clipGetLength = clipClass.method<number>("get_length");

    const vorbisClass = findClass("NVorbis.NAudioSupport.VorbisWaveReader")!;
    const vorbisCtor = vorbisClass.method(".ctor").overload("System.IO.Stream");
    const vorbisGetFormat = vorbisClass.method<Il2Cpp.Object>("get_WaveFormat");
    const vorbisReaderField = vorbisClass.field<Il2Cpp.Object>("_reader");
    const vorbisDispose = vorbisClass.method("Dispose", 0);
    const vorbisDecoderListField = vorbisReaderField.type.class.field<Il2Cpp.Object>("_decoders");

    const sampleChannelClass = findClass("NAudio.Wave.SampleProviders.SampleChannel")!;
    const sampleChannelCtor = sampleChannelClass.method(".ctor", 2);
    const sampleChannelGetFormat = sampleChannelClass.method<Il2Cpp.Object>("get_WaveFormat");
    const waveStreamClass = findClass("NAudio.Wave.WaveStream")!;
    const waveStreamCtor = new NativeFunction(waveStreamClass.method(".ctor", 0).virtualAddress, "void", ["pointer", "pointer"]);
    const waveFormatClass = findClass("NAudio.Wave.WaveFormat")!;
    const wfGetChannels = waveFormatClass.method<number>("get_Channels");
    const wfGetSampleRate = waveFormatClass.method<number>("get_SampleRate");
    const wfBitsPerSample = waveFormatClass.field<number>("bitsPerSample");

    const readerLockField = readerClass.field<Il2Cpp.Object>("lockObject");
    const readerStreamField = readerClass.field<Il2Cpp.Object>("readerStream");
    const readerSampleField = readerClass.field<Il2Cpp.Object>("sampleChannel");
    const readerSrcBpsField = readerClass.field<number>("sourceBytesPerSample");
    const readerDstBpsField = readerClass.field<number>("destBytesPerSample");
    const readerLengthField = readerClass.field<Int64>("length");

    const managerLoad = manager.method<Il2Cpp.Object>("Load", 4);
    const managerLoadState = manager.method<Il2Cpp.ValueType>("GetAudioClipLoadState", 1);
    const managerSetLoadType = manager.method("SetAudioClipLoadType", 2);
    const managerSetLoadState = manager.method("SetAudioClipLoadState", 2);
    const managerQueueField = manager.field<Il2Cpp.Object>("deferredLoadQueue");
    const managerRunLoader = manager.method("RunDeferredLoaderThread", 0);
    const managerEnsure = manager.method("EnsureInstanceExists", 0);

    const corlib = Il2Cpp.corlib;
    const objClass = corlib.class("System.Object");
    const objCtor = objClass.method(".ctor");
    const fileStreamClass = corlib.class("System.IO.FileStream");
    const fileStreamCtor = fileStreamClass.method(".ctor").overload("System.String", "System.IO.FileMode", "System.IO.FileAccess", "System.IO.FileShare", "System.Int32");
    const fileStreamDispose = fileStreamClass.method("Dispose", 0);
    const fileModeOpen = corlib.class("System.IO.FileMode").field<Il2Cpp.ValueType>("Open").value;
    const fileAccessRead = corlib.class("System.IO.FileAccess").field<Il2Cpp.ValueType>("Read").value;
    const fileShareRead = corlib.class("System.IO.FileShare").field<Il2Cpp.ValueType>("Read").value;

    const threadClass = corlib.class("System.Threading.Thread");
    const threadCtor = threadClass.method(".ctor").overload("System.Threading.ThreadStart");
    const threadSetIsBg = threadClass.method("set_IsBackground", 1);
    const threadStart = threadClass.method("Start", 0);
    const threadIsAlive = threadClass.method<boolean>("get_IsAlive");
    const threadStartClass = corlib.class("System.Threading.ThreadStart");
    const threadStartCtor = delegateCtor(threadStartClass);

    const decoderClass = findClass("NVorbis.VorbisStreamDecoder")!;
    const decoderPacketOffset = decoderClass.field("_packetProvider").offset;
    const readAllPages = findClass("NVorbis.Ogg.PacketReader")!.method("ReadAllPages", 0);

    const loadTypeDecompress = unityClass("UnityEngine.AudioModule", "UnityEngine.AudioClipLoadType").field<Il2Cpp.ValueType>("DecompressOnLoad").value;
    const loadStateLoading = unityClass("UnityEngine.AudioModule", "UnityEngine.AudioDataLoadState").field<Il2Cpp.ValueType>("Loading").value;
    const audioInstance = manager.nested("AudioInstance")!;
    const aiCtor = audioInstance.method(".ctor");
    const aiClipField = audioInstance.field<Il2Cpp.Object>("audioClip");
    const aiReaderField = audioInstance.field<Il2Cpp.Object>("reader");
    const aiSamplesField = audioInstance.field<number>("samplesCount");
    const monitor = corlib.class("System.Threading.Monitor");
    const monitorEnter = monitor.method("Enter", 1);
    const monitorExit = monitor.method("Exit", 1);

    const pins = new Map<string, Il2Cpp.GCHandle>();
    const pin = (o: Il2Cpp.Object) => {
        const key = o.handle.toString();
        if (!pins.has(key)) pins.set(key, o.ref(true));
        return o;
    };
    const unpin = (o: Il2Cpp.Object) => {
        const key = o.handle.toString();
        pins.get(key)?.free();
        pins.delete(key);
    };

    // useCache는 늘 false: Manager 캐시는 경로만 키로 써서 스트리밍 클립과 전체 디코드 클립을 구분하지 못하고, 지울 수도 없다.
    const fullDecode = (path: string, background: boolean): Il2Cpp.Object | null => {
        const clip = managerLoad.invoke(Il2Cpp.string(path), false, background, false);
        return clip && !clip.isNull() ? pin(clip) : null;
    };
    const streamLoad = (path: string): Il2Cpp.Object | null => {
        const clip = managerLoad.invoke(Il2Cpp.string(path), true, false, false);
        return clip && !clip.isNull() ? pin(clip) : null;
    };
    const clipLength = (clip: Il2Cpp.Object): number => {
        // @ts-ignore bind
        return (clipGetLength.bind(clip) as Il2Cpp.Method<number>).invoke();
    };
    // enum 반환값은 bridge가 숫자가 아니라 ValueType으로 준다 → value__ 를 읽는다.
    const state = (clip: Il2Cpp.Object): number => {
        const v = managerLoadState.invoke(clip);
        return v ? v.field<number>("value__").value : -1;
    };

    const disposeVorbis = (vorbis: Il2Cpp.Object): void => {
        try {
            // @ts-ignore bind
            (vorbisDispose.bind(vorbis) as Il2Cpp.Method).invoke();
        } catch (_) { /* 무시 */ }
    };

    /** OGG를 열어 VorbisWaveReader를 만든다(헤더·코드북만 읽음, 약 7 ms). 큰 버퍼: NVorbis가 작은 읽기·시크를 반복한다. */
    const openVorbis = (path: string): Il2Cpp.Object => {
        const stream = fileStreamClass.alloc();
        // @ts-ignore bind
        (fileStreamCtor.bind(stream) as Il2Cpp.Method).invoke(Il2Cpp.string(path), fileModeOpen, fileAccessRead, fileShareRead, 262144);
        const vorbis = vorbisClass.alloc();
        try {
            // @ts-ignore bind
            (vorbisCtor.bind(vorbis) as Il2Cpp.Method).invoke(stream);
            return vorbis;
        } catch (e) {
            // @ts-ignore bind
            try { (fileStreamDispose.bind(stream) as Il2Cpp.Method).invoke(); } catch (_) { /* 무시 */ }
            throw e;
        }
    };

    /** VorbisWaveReader → 첫 스트림 디코더의 PacketReader. */
    const packetReaderOf = (vorbis: Il2Cpp.Object): Il2Cpp.Object => {
        // @ts-ignore bind
        const reader = (vorbisReaderField.bind(vorbis) as Il2Cpp.Field<Il2Cpp.Object>).value;
        // @ts-ignore bind
        const decoders = (vorbisDecoderListField.bind(reader) as Il2Cpp.Field<Il2Cpp.Object>).value;
        const decoder = decoders.method<Il2Cpp.Object>("get_Item", 1).invoke(0);
        return new Il2Cpp.Object(decoder.handle.add(decoderPacketOffset).readPointer());
    };

    /** Manager.Load(Stream, …, doStream:true)와 같은 클립을 만든다. CustomAudioFileReader..ctor(0x1C8D4F8)를 그대로 따라 하되
     *  readerStream.get_Length(전체 페이지 스캔)만 granule로 대신한다. */
    const buildReader = (vorbis: Il2Cpp.Object, samples: number) => {
        const reader = readerClass.alloc();
        waveStreamCtor(reader.handle, NULL);   // base(): Stream 쪽 필드 초기화
        const lock = objClass.alloc();
        // @ts-ignore bind
        (objCtor.bind(lock) as Il2Cpp.Method).invoke();
        // @ts-ignore bind
        (readerLockField.bind(reader) as Il2Cpp.Field<Il2Cpp.Object>).value = lock;
        // @ts-ignore bind
        (readerStreamField.bind(reader) as Il2Cpp.Field<Il2Cpp.Object>).value = vorbis;
        // @ts-ignore bind
        const format = (vorbisGetFormat.bind(vorbis) as Il2Cpp.Method<Il2Cpp.Object>).invoke();
        // @ts-ignore bind
        const channels = (wfGetChannels.bind(format) as Il2Cpp.Method<number>).invoke();
        // @ts-ignore bind
        const rate = (wfGetSampleRate.bind(format) as Il2Cpp.Method<number>).invoke();
        // @ts-ignore bind
        const bits = (wfBitsPerSample.bind(format) as Il2Cpp.Field<number>).value;
        const sampleChannel = sampleChannelClass.alloc();
        // @ts-ignore bind
        (sampleChannelCtor.bind(sampleChannel) as Il2Cpp.Method).invoke(vorbis, false);
        // @ts-ignore bind
        const scFmt = (sampleChannelGetFormat.bind(sampleChannel) as Il2Cpp.Method<Il2Cpp.Object>).invoke();
        // @ts-ignore bind
        const destBytes = 4 * (wfGetChannels.bind(scFmt) as Il2Cpp.Method<number>).invoke();
        // @ts-ignore bind
        (readerSampleField.bind(reader) as Il2Cpp.Field<Il2Cpp.Object>).value = sampleChannel;
        // @ts-ignore bind
        (readerSrcBpsField.bind(reader) as Il2Cpp.Field<number>).value = (bits >> 3) * channels;
        // @ts-ignore bind
        (readerDstBpsField.bind(reader) as Il2Cpp.Field<number>).value = destBytes;
        // @ts-ignore bind
        (readerLengthField.bind(reader) as Il2Cpp.Field<Int64>).value = int64(samples * destBytes);
        return { reader, channels, rate };
    };

    const streamingClip = (vorbis: Il2Cpp.Object, samples: number, name: string): Il2Cpp.Object | null => {
        try {
            const { reader, channels, rate } = buildReader(vorbis, samples);
            const target = display.alloc();
            // @ts-ignore bind
            (displayCtor.bind(target) as Il2Cpp.Method).invoke();
            // @ts-ignore bind
            (displayReaderField.bind(target) as Il2Cpp.Field<Il2Cpp.Object>).value = reader;
            const onRead = pcmReader.alloc();
            readerCtor(onRead.handle, target.handle, readCallback.handle, NULL);
            const onSeek = pcmSeek.alloc();
            seekCtor(onSeek.handle, target.handle, seekCallback.handle, NULL);
            const clip = createStream.invoke(Il2Cpp.string(name), samples, channels, rate, true, onRead, onSeek);
            if (!clip || clip.isNull()) {
                disposeVorbis(vorbis);
                return null;
            }
            return pin(clip);
        } catch (e) {
            disposeVorbis(vorbis);
            throw e;
        }
    };

    const backgroundDecode = (path: string, name: string): Il2Cpp.Object | null => {
        const samples = oggTotalSamples(path);
        if (samples <= 0) return null;
        const vorbis = openVorbis(path);
        try {
            const { reader, channels, rate } = buildReader(vorbis, samples);
            const clip = createPlain.invoke(Il2Cpp.string(name), samples, channels, rate, false);
            if (!clip || clip.isNull()) {
                disposeVorbis(vorbis);
                return null;
            }
            const ai = audioInstance.alloc();
            // @ts-ignore bind
            (aiCtor.bind(ai) as Il2Cpp.Method).invoke();
            // @ts-ignore bind
            (aiClipField.bind(ai) as Il2Cpp.Field<Il2Cpp.Object>).value = clip;
            // @ts-ignore bind
            (aiReaderField.bind(ai) as Il2Cpp.Field<Il2Cpp.Object>).value = reader;
            // @ts-ignore bind
            (aiSamplesField.bind(ai) as Il2Cpp.Field<number>).value = samples * channels;
            managerSetLoadType.invoke(clip, loadTypeDecompress);
            managerSetLoadState.invoke(clip, loadStateLoading);
            const queue = managerQueueField.value;
            monitorEnter.invoke(queue);
            try {
                queue.method("Enqueue", 1).invoke(ai);
            } finally {
                monitorExit.invoke(queue);
            }
            managerRunLoader.invoke();
            managerEnsure.invoke();
            return pin(clip);
        } catch (e) {
            disposeVorbis(vorbis);
            throw e;
        }
    };

    const startThread = (target: Il2Cpp.Object, method: Il2Cpp.Method): Il2Cpp.Object => {
        const start = threadStartClass.alloc();
        threadStartCtor(start.handle, target.handle, method.handle, NULL);
        const thread = threadClass.alloc();
        // @ts-ignore bind
        (threadCtor.bind(thread) as Il2Cpp.Method).invoke(start);
        // @ts-ignore bind
        (threadSetIsBg.bind(thread) as Il2Cpp.Method).invoke(true);
        // @ts-ignore bind
        (threadStart.bind(thread) as Il2Cpp.Method).invoke();
        return thread;
    };

    const isThreadAlive = (thread: Il2Cpp.Object): boolean => {
        // @ts-ignore bind
        return (threadIsAlive.bind(thread) as Il2Cpp.Method<boolean>).invoke();
    };

    const preparation = gameImage().tryClass("PnlPreparation");
    return {
        destroy: destroyUnityObject, pin, unpin, isAlive: isUnityAlive, keepNative: keepUnityAsset,
        fullDecode, streamLoad, clipLength, state, openVorbis, disposeVorbis, packetReaderOf,
        streamingClip, backgroundDecode, startThread, isThreadAlive, readAllPages, preparation
    };
}
