import * as FileSystem from "expo-file-system/legacy";
import { useAudioStream, type AudioStreamBuffer } from "expo-audio";
import { useEffect, useRef } from "react";
import { Platform } from "react-native";

export type VoiceStreamFallbackAsset = {
  uri: string;
  name: string;
  type: string;
  durationMs: number;
  file?: Blob;
};

export type VoiceStreamRecorderController = {
  supported: boolean;
  start: () => Promise<void>;
  stop: () => Promise<VoiceStreamFallbackAsset | null>;
  cancel: () => Promise<void>;
  discardFallback: () => Promise<void>;
};

const SAMPLE_RATE = 16000;
const CHANNELS = 1;
const BYTES_PER_SECOND = SAMPLE_RATE * CHANNELS * 2;

function buildWav(chunks: Int16Array[]) {
  const dataSize = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  const writeText = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index += 1) {
      view.setUint8(offset + index, text.charCodeAt(index));
    }
  };
  writeText(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, CHANNELS, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, BYTES_PER_SECOND, true);
  view.setUint16(32, CHANNELS * 2, true);
  view.setUint16(34, 16, true);
  writeText(36, "data");
  view.setUint32(40, dataSize, true);
  const parts: BlobPart[] = [header];
  for (const chunk of chunks) {
    parts.push(chunk.slice().buffer as ArrayBuffer);
  }
  return new Blob(parts, { type: "audio/wav" });
}

/**
 * 流式录音适配器。
 *
 * 原生端用 expo-audio AudioStream 边采集 PCM16 边写 WAV 兜底；Web 预览用
 * Web Audio ScriptProcessor 输出同格式 PCM，保证真实浏览器页面也能验收流式链路。
 */
export function useVoiceStreamRecorder(options: {
  onChunk: (chunk: ArrayBuffer) => void;
}): VoiceStreamRecorderController {
  const onChunkRef = useRef(options.onChunk);
  useEffect(() => {
    onChunkRef.current = options.onChunk;
  }, [options.onChunk]);
  const native = useAudioStream({
    sampleRate: SAMPLE_RATE,
    channels: CHANNELS,
    encoding: "int16",
    onBuffer: (buffer: AudioStreamBuffer) => {
      onChunkRef.current(buffer.data);
    },
  });
  const nativeActiveRef = useRef(false);
  const nativeFileUriRef = useRef<string | null>(null);
  const webActiveRef = useRef(false);
  const webChunksRef = useRef<Int16Array[]>([]);
  const webProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const webSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const webGainRef = useRef<GainNode | null>(null);
  const webMediaRef = useRef<MediaStream | null>(null);
  const webContextRef = useRef<AudioContext | null>(null);
  const webBlobUrlRef = useRef<string | null>(null);

  const webSupported =
    Platform.OS === "web" &&
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof globalThis.AudioContext !== "undefined";
  const supported =
    Platform.OS === "web"
      ? webSupported
      : Boolean(native.stream);

  const cleanupWebNodes = async () => {
    const processor = webProcessorRef.current;
    if (processor) {
      processor.onaudioprocess = null;
      try {
        processor.disconnect();
      } catch {
        // 已断开的节点忽略重复释放。
      }
      webProcessorRef.current = null;
    }
    try {
      webSourceRef.current?.disconnect();
    } catch {
      // 忽略重复释放。
    }
    webSourceRef.current = null;
    try {
      webGainRef.current?.disconnect();
    } catch {
      // 忽略重复释放。
    }
    webGainRef.current = null;
    for (const track of webMediaRef.current?.getTracks() ?? []) {
      track.stop();
    }
    webMediaRef.current = null;
    const context = webContextRef.current;
    webContextRef.current = null;
    if (context) {
      await context.close().catch(() => undefined);
    }
  };

  const startWeb = async () => {
    if (!webSupported) {
      throw new Error("当前浏览器不支持流式语音");
    }
    const media = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: CHANNELS,
        sampleRate: SAMPLE_RATE,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    const AudioContextClass =
      globalThis.AudioContext ??
      (
        globalThis as typeof globalThis & {
          webkitAudioContext?: typeof AudioContext;
        }
      ).webkitAudioContext;
    if (!AudioContextClass) {
      for (const track of media.getTracks()) track.stop();
      throw new Error("当前浏览器不支持音频采集");
    }
    const context = new AudioContextClass({ sampleRate: SAMPLE_RATE });
    await context.resume();
    const source = context.createMediaStreamSource(media);
    const processor = context.createScriptProcessor(2048, 1, 1);
    const gain = context.createGain();
    gain.gain.value = 0;
    webChunksRef.current = [];
    webProcessorRef.current = processor;
    webSourceRef.current = source;
    webGainRef.current = gain;
    webMediaRef.current = media;
    webContextRef.current = context;
    processor.onaudioprocess = (event) => {
      const input = event.inputBuffer.getChannelData(0);
      const pcm = new Int16Array(input.length);
      for (let index = 0; index < input.length; index += 1) {
        const value = Math.max(-1, Math.min(1, input[index]));
        pcm[index] = value < 0 ? value * 0x8000 : value * 0x7fff;
      }
      webChunksRef.current.push(pcm);
      onChunkRef.current(pcm.buffer.slice(0));
    };
    source.connect(processor);
    processor.connect(gain);
    gain.connect(context.destination);
    webActiveRef.current = true;
  };

  const stopWeb = async (): Promise<VoiceStreamFallbackAsset | null> => {
    if (!webActiveRef.current) return null;
    webActiveRef.current = false;
    await cleanupWebNodes();
    const chunks = webChunksRef.current;
    webChunksRef.current = [];
    if (!chunks.length) return null;
    const blob = buildWav(chunks);
    const uri = URL.createObjectURL(blob);
    webBlobUrlRef.current = uri;
    const durationMs = Math.max(
      1,
      Math.round(
        chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0) /
          BYTES_PER_SECOND *
          1000,
      ),
    );
    return {
      uri,
      name: `voice-stream-${Date.now()}.wav`,
      type: "audio/wav",
      durationMs,
      file: blob,
    };
  };

  const cancelWeb = async () => {
    webActiveRef.current = false;
    await cleanupWebNodes();
    webChunksRef.current = [];
    if (webBlobUrlRef.current) {
      URL.revokeObjectURL(webBlobUrlRef.current);
      webBlobUrlRef.current = null;
    }
  };

  const start = async () => {
    if (Platform.OS === "web") {
      await startWeb();
      return;
    }
    if (!native.stream) throw new Error("原生录音流不可用");
    await native.stream.start();
    try {
      const result = await native.stream.startFileRecordingAsync({
        format: "wav",
      });
      nativeFileUriRef.current = result.uri;
      nativeActiveRef.current = true;
    } catch (reason) {
      try {
        native.stream.stop();
      } catch {
        // 忽略清理异常。
      }
      throw reason;
    }
  };

  const stop = async (): Promise<VoiceStreamFallbackAsset | null> => {
    if (Platform.OS === "web") return stopWeb();
    if (!nativeActiveRef.current || !native.stream) return null;
    nativeActiveRef.current = false;
    let asset: VoiceStreamFallbackAsset | null = null;
    try {
      const result = await native.stream.stopFileRecordingAsync();
      nativeFileUriRef.current = result.uri;
      asset = {
        uri: result.uri,
        name: `voice-stream-${Date.now()}.wav`,
        type: "audio/wav",
        durationMs: Math.max(1, Math.round(result.duration * 1000)),
      };
    } catch {
      asset = null;
    }
    try {
      native.stream.stop();
    } catch {
      // 已停止时忽略。
    }
    return asset;
  };

  const cancel = async () => {
    if (Platform.OS === "web") {
      await cancelWeb();
      return;
    }
    nativeActiveRef.current = false;
    try {
      native.stream?.stop();
    } catch {
      // 已停止时忽略。
    }
    await discardFallback();
  };

  const discardFallback = async () => {
    if (Platform.OS === "web") {
      if (webBlobUrlRef.current) {
        URL.revokeObjectURL(webBlobUrlRef.current);
        webBlobUrlRef.current = null;
      }
      return;
    }
    const uri = nativeFileUriRef.current;
    nativeFileUriRef.current = null;
    if (!uri) return;
    await FileSystem.deleteAsync(uri, { idempotent: true }).catch(
      () => undefined,
    );
  };

  return {
    supported,
    start,
    stop,
    cancel,
    discardFallback,
  };
}
