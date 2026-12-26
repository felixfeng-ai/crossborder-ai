import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import {
  ImagePickerAsset,
  launchCameraAsync,
  launchImageLibraryAsync,
  requestCameraPermissionsAsync,
  UIImagePickerPreferredAssetRepresentationMode,
} from "expo-image-picker";
import {
  ArrowUp,
  AudioLines,
  Camera,
  ImagePlus,
  Keyboard,
  Link2,
  Plus,
  RotateCcw,
  ScanLine,
  X,
} from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import type { ElementRef } from "react";
import {
  Alert,
  ActivityIndicator,
  AppState,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import type { TextStyle } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { colors, fonts } from "@/design/tokens";
import { resolveVoiceStreamUrl } from "@/api/client";
import type {
  VoiceStreamTicketResponse,
  VoiceTranscriptionResponse,
} from "@/api/types";
import { shouldShowSendButton } from "./composer-state";
import { describeVoiceFailure } from "@/features/media/voice-errors";
import {
  initialVoiceCaptureState,
  reduceVoiceCapture,
  type VoiceCaptureEvent,
} from "@/features/media/voice-capture-state";
import type { VoiceTranscriptDraft } from "@/features/media/voice-transcript";
import {
  VoiceStreamClient,
  shouldFallbackVoiceStream,
} from "@/features/media/voice-stream-client";
import {
  useVoiceStreamRecorder,
  type VoiceStreamFallbackAsset,
} from "@/features/media/voice-stream-recorder";

const webInputStyle =
  Platform.OS === "web"
    ? ({
        outlineColor: "transparent",
        outlineStyle: "none",
        outlineWidth: 0,
      } as unknown as TextStyle)
    : undefined;

export type AudioRecordingAsset = {
  uri: string;
  name: string;
  type: string;
  durationMs: number;
  file?: unknown;
};

type Props = {
  sending?: boolean;
  voiceProcessing?: boolean;
  voiceTranscript?: VoiceTranscriptDraft | null;
  voiceSubmitting?: boolean;
  voiceSubmitError?: string;
  onSendText: (text: string) => Promise<boolean | void> | boolean | void;
  onPickedImage?: (asset: ImagePickerAsset) => void;
  onRecorded?: (asset: AudioRecordingAsset) => Promise<void> | void;
  requestVoiceStreamTicket?: () => Promise<VoiceStreamTicketResponse>;
  onVoiceStreamFinal?: (transcription: VoiceTranscriptionResponse) => void;
  onSubmitVoiceDraft?: (text: string) => Promise<boolean>;
  onVoiceTranscriptChange?: (text: string) => void;
  onCancelVoiceDraft?: () => void;
  draft?: { id: number; text: string } | null;
  onDraftApplied?: (id: number) => void;
};

function audioFileDescriptor(uri: string) {
  const clean = uri.split("?", 1)[0];
  const extension = clean.split(".").pop()?.toLowerCase();
  if (extension === "wav") {
    return { name: `voice-${Date.now()}.wav`, type: "audio/wav" };
  }
  if (extension === "webm") {
    return { name: `voice-${Date.now()}.webm`, type: "audio/webm" };
  }
  if (extension === "ogg") {
    return { name: `voice-${Date.now()}.ogg`, type: "audio/ogg" };
  }
  if (extension === "mp3") {
    return { name: `voice-${Date.now()}.mp3`, type: "audio/mpeg" };
  }
  return { name: `voice-${Date.now()}.m4a`, type: "audio/mp4" };
}

export function Composer({
  sending,
  voiceProcessing,
  voiceTranscript,
  voiceSubmitting,
  voiceSubmitError,
  onSendText,
  onPickedImage,
  onRecorded,
  requestVoiceStreamTicket,
  onVoiceStreamFinal,
  onSubmitVoiceDraft,
  onVoiceTranscriptChange,
  onCancelVoiceDraft,
  draft,
  onDraftApplied,
}: Props) {
  const [value, setValue] = useState("");
  const [capture, setCapture] = useState(initialVoiceCaptureState);
  const [cancelArmed, setCancelArmed] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [mediaOpen, setMediaOpen] = useState(false);
  const [voiceMode, setVoiceMode] = useState(false);
  const [streamPartialText, setStreamPartialText] = useState("");
  const [streamFinalizing, setStreamFinalizing] = useState(false);
  const [voiceDraftInputHeight, setVoiceDraftInputHeight] = useState(42);
  const [inputMode, setInputMode] = useState<"default" | "link" | "order">(
    "default",
  );
  const captureRef = useRef(initialVoiceCaptureState);
  const recorderActiveRef = useRef(false);
  const stoppingRef = useRef(false);
  const autoStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const pressStartYRef = useRef(0);
  const cancelArmedRef = useRef(false);
  const appliedVoiceAssetRef = useRef<string | null>(null);
  const recordingSessionRef = useRef(0);
  const inputRef = useRef<ElementRef<typeof TextInput>>(null);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder, 250);
  const streamSessionRef = useRef<{
    client: VoiceStreamClient;
    sessionId: string;
  } | null>(null);
  const streamRecordingRef = useRef(false);
  const streamErrorRef = useRef<unknown>(null);
  const permissionPendingRef = useRef(false);
  const voiceStreamRecorder = useVoiceStreamRecorder({
    onChunk: (chunk) => {
      const session = streamSessionRef.current;
      if (
        !session ||
        !streamRecordingRef.current ||
        session.sessionId !== captureRef.current.sessionId
      ) {
        return;
      }
      try {
        session.client.sendAudio(chunk);
      } catch (reason) {
        streamErrorRef.current = reason;
      }
    },
  });
  const streamRecorderRef = useRef(voiceStreamRecorder);
  const onVoiceStreamFinalRef = useRef(onVoiceStreamFinal);
  useEffect(() => {
    streamRecorderRef.current = voiceStreamRecorder;
    onVoiceStreamFinalRef.current = onVoiceStreamFinal;
  });
  const recording = capture.phase === "recording";
  const starting = capture.phase === "starting";
  const processingVoice = Boolean(voiceProcessing || streamFinalizing);
  const busyWithVoice =
    processingVoice || capture.phase === "stopping";

  const transition = (event: VoiceCaptureEvent) => {
    const next = reduceVoiceCapture(captureRef.current, event);
    captureRef.current = next;
    setCapture(next);
    return next;
  };

  const clearAutoStop = () => {
    if (autoStopTimerRef.current) {
      clearTimeout(autoStopTimerRef.current);
      autoStopTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!draft?.text) return;
    const timer = setTimeout(() => {
      setValue(draft.text);
      setInputMode("default");
      inputRef.current?.focus();
      onDraftApplied?.(draft.id);
    }, 220);
    return () => clearTimeout(timer);
  }, [draft, onDraftApplied]);

  useEffect(() => {
    if (!voiceTranscript) {
      appliedVoiceAssetRef.current = null;
      return;
    }
    if (appliedVoiceAssetRef.current === voiceTranscript.assetId) return;
    appliedVoiceAssetRef.current = voiceTranscript.assetId;
    setValue(voiceTranscript.transcript);
    setVoiceMode(false);
    setInputMode("default");
    const timer = setTimeout(() => inputRef.current?.focus(), 120);
    return () => clearTimeout(timer);
  }, [voiceTranscript]);

  useEffect(() => {
    const stopOnBackground = (nextState: string) => {
      if (nextState === "active") return;
      if (nextState !== "unmount" && permissionPendingRef.current) return;
      clearAutoStop();
      captureRef.current = initialVoiceCaptureState;
      setCapture(initialVoiceCaptureState);
      setCancelArmed(false);
      cancelArmedRef.current = false;
      stoppingRef.current = false;
      streamRecordingRef.current = false;
      streamSessionRef.current?.client.cancel();
      streamSessionRef.current = null;
      void streamRecorderRef.current.cancel().catch(() => undefined);
      setStreamPartialText("");
      setStreamFinalizing(false);
      if (recorderActiveRef.current) {
        recorderActiveRef.current = false;
        void recorder.stop().catch(() => undefined);
        void setAudioModeAsync({ allowsRecording: false }).catch(
          () => undefined,
        );
      }
    };
    const subscription = AppState.addEventListener(
      "change",
      stopOnBackground,
    );
    return () => {
      subscription.remove();
      stopOnBackground("unmount");
    };
  }, [recorder]);

  const submit = async () => {
    const text = value.trim();
    if (!text || sending) return;
    setInputMode("default");
    if (voiceTranscript) {
      if (!onSubmitVoiceDraft) return;
      const submitted = await onSubmitVoiceDraft(text);
      if (!submitted) return;
      appliedVoiceAssetRef.current = null;
      setVoiceDraftInputHeight(42);
      setValue("");
      return;
    }
    const accepted = await onSendText(text);
    // 报价取消、余额不足或发送失败时保留原文，避免用户重新输入。
    if (accepted !== false) setValue("");
  };

  const pickImage = async () => {
    setMediaOpen(false);
    const result = await launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: false,
      // iOS 默认可能返回 HEIC；统一转换为服务端可处理的兼容图片。
      preferredAssetRepresentationMode:
        UIImagePickerPreferredAssetRepresentationMode.Compatible,
      quality: 0.85,
      selectionLimit: 1,
    });
    if (!result.canceled && result.assets[0]) {
      onPickedImage?.(result.assets[0]);
    }
  };

  const takePhoto = async () => {
    const permission = await requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert("无法打开相机", "请在系统设置中允许相机权限。");
      return;
    }
    setMediaOpen(false);
    const result = await launchCameraAsync({
      mediaTypes: ["images"],
      preferredAssetRepresentationMode:
        UIImagePickerPreferredAssetRepresentationMode.Compatible,
      quality: 0.85,
    });
    if (!result.canceled && result.assets[0]) {
      onPickedImage?.(result.assets[0]);
    }
  };

  const useLinkInput = () => {
    setMoreOpen(false);
    setInputMode("link");
    setTimeout(() => inputRef.current?.focus(), 220);
  };

  const useOrderInput = () => {
    setMoreOpen(false);
    setInputMode("order");
    setTimeout(() => inputRef.current?.focus(), 220);
  };

  const restoreAudioMode = async () => {
    await setAudioModeAsync({ allowsRecording: false }).catch(
      () => undefined,
    );
  };

  async function cancelStreamSession(sessionId?: string) {
    const session = streamSessionRef.current;
    if (session && (!sessionId || session.sessionId === sessionId)) {
      streamSessionRef.current = null;
      session.client.cancel();
      streamRecordingRef.current = false;
      await streamRecorderRef.current.cancel().catch(() => undefined);
      setStreamPartialText("");
      setStreamFinalizing(false);
    }
  }

  async function finishStreamRecording(
    sessionId: string,
    session: { client: VoiceStreamClient; sessionId: string },
  ) {
    setStreamFinalizing(true);
    streamRecordingRef.current = false;
    let fallbackAsset: VoiceStreamFallbackAsset | null = null;
    try {
      fallbackAsset = await streamRecorderRef.current
        .stop()
        .catch(() => null);
      await restoreAudioMode();
      if (streamErrorRef.current) {
        throw streamErrorRef.current;
      }
      const transcription = await session.client.finish();
      streamSessionRef.current = null;
      streamErrorRef.current = null;
      setStreamPartialText("");
      transition({ type: "recording_stopped", sessionId });
      onVoiceStreamFinalRef.current?.(transcription);
    } catch (reason) {
      streamSessionRef.current = null;
      if (
        shouldFallbackVoiceStream(reason) &&
        fallbackAsset &&
        onRecorded
      ) {
        try {
          await onRecorded({
            uri: fallbackAsset.uri,
            name: fallbackAsset.name,
            type: fallbackAsset.type,
            durationMs: fallbackAsset.durationMs,
            file: fallbackAsset.file,
          });
          streamErrorRef.current = null;
          setStreamPartialText("");
          transition({ type: "recording_stopped", sessionId });
          return;
        } catch (fallbackReason) {
          streamErrorRef.current = null;
          transition({ type: "cancel_requested" });
          Alert.alert(
            "语音识别失败",
            describeVoiceFailure(fallbackReason),
          );
          return;
        }
      }
      const code = (reason as { code?: string } | null)?.code;
      streamErrorRef.current = null;
      transition({ type: "cancel_requested" });
      if (code !== "CANCELLED") {
        Alert.alert("语音识别失败", describeVoiceFailure(reason));
      }
    } finally {
      await streamRecorderRef.current
        .discardFallback()
        .catch(() => undefined);
      setStreamFinalizing(false);
      setStreamPartialText("");
      await restoreAudioMode();
    }
  }

  async function cancelActiveRecording() {
    clearAutoStop();
    transition({ type: "cancel_requested" });
    setCancelArmed(false);
    cancelArmedRef.current = false;
    stoppingRef.current = false;
    if (streamSessionRef.current || streamRecordingRef.current) {
      await cancelStreamSession();
    }
    if (recorderActiveRef.current) {
      recorderActiveRef.current = false;
      await recorder.stop().catch(() => undefined);
    }
    await restoreAudioMode();
  }

  async function finishRecording() {
    const current = captureRef.current;
    if (
      current.phase === "idle" ||
      current.phase === "stopping" ||
      !current.sessionId
    ) {
      return;
    }
    if (cancelArmedRef.current) {
      await cancelActiveRecording();
      return;
    }
    const sessionId = current.sessionId;
    const next = transition({
      type: "stop_requested",
      sessionId,
    });
    clearAutoStop();
    setCancelArmed(false);
    cancelArmedRef.current = false;
    if (next.phase === "idle") {
      await restoreAudioMode();
      return;
    }
    if (stoppingRef.current) return;
    stoppingRef.current = true;
    const streamSession = streamSessionRef.current;
    if (streamSession && streamSession.sessionId === sessionId) {
      try {
        await finishStreamRecording(sessionId, streamSession);
      } finally {
        stoppingRef.current = false;
      }
      return;
    }
    const durationMs = Math.max(
      500,
      Math.min(60_000, Math.round(recorderState.durationMillis || 0)),
    );
    try {
      await recorder.stop();
      recorderActiveRef.current = false;
      await restoreAudioMode();
      transition({ type: "recording_stopped", sessionId });
      const uri = recorder.uri;
      if (!uri) return;
      const descriptor = audioFileDescriptor(uri);
      if (onRecorded) {
        await onRecorded({
          uri,
          durationMs,
          ...descriptor,
        });
      } else {
        Alert.alert(
          "语音已录制",
          "当前页面还未开通语音转写。",
        );
      }
    } catch (reason) {
      transition({ type: "cancel_requested" });
      Alert.alert(
        "语音识别失败",
        describeVoiceFailure(reason),
      );
    } finally {
      stoppingRef.current = false;
    }
  }

  async function startRecording() {
    if (
      captureRef.current.phase !== "idle" ||
      sending ||
      processingVoice
    ) {
      return;
    }
    recordingSessionRef.current += 1;
    const sessionId = `voice-${recordingSessionRef.current}`;
    transition({ type: "start_requested", sessionId });
    try {
      permissionPendingRef.current = true;
      let permission;
      try {
        permission = await requestRecordingPermissionsAsync();
      } finally {
        permissionPendingRef.current = false;
      }
      if (!permission.granted) {
        transition({ type: "cancel_requested" });
        Alert.alert(
          "无法录音",
          "请在系统设置中允许麦克风权限。",
        );
        return;
      }
      if (captureRef.current.sessionId !== sessionId) {
        return;
      }
      if (AppState.currentState !== "active") {
        transition({ type: "cancel_requested" });
        await restoreAudioMode();
        return;
      }
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });
      if (captureRef.current.sessionId !== sessionId) {
        await restoreAudioMode();
        return;
      }
      if (
        requestVoiceStreamTicket &&
        onVoiceStreamFinal &&
        voiceStreamRecorder.supported
      ) {
        try {
          const ticket = await requestVoiceStreamTicket();
          if (captureRef.current.sessionId !== sessionId) {
            await restoreAudioMode();
            return;
          }
          const client = new VoiceStreamClient({
            url: resolveVoiceStreamUrl(ticket.ws_path),
            ticket: ticket.ticket,
            subprotocol: ticket.subprotocol,
            onPartial: (text) => {
              if (captureRef.current.sessionId === sessionId) {
                setStreamPartialText(text);
              }
            },
          });
          streamSessionRef.current = { client, sessionId };
          streamErrorRef.current = null;
          setStreamPartialText("");
          await client.connect();
          if (captureRef.current.sessionId !== sessionId) {
            await cancelStreamSession(sessionId);
            await restoreAudioMode();
            return;
          }
          streamRecordingRef.current = true;
          await streamRecorderRef.current.start();
          if (captureRef.current.sessionId !== sessionId) {
            streamRecordingRef.current = false;
            await cancelStreamSession(sessionId);
            await restoreAudioMode();
            return;
          }
          transition({ type: "recording_started", sessionId });
          autoStopTimerRef.current = setTimeout(() => {
            void finishRecording();
          }, 60_000);
          return;
        } catch {
          streamRecordingRef.current = false;
          await cancelStreamSession(sessionId);
          streamErrorRef.current = null;
          setStreamPartialText("");
          if (captureRef.current.sessionId !== sessionId) {
            await restoreAudioMode();
            return;
          }
          // 流式能力不可用时静默回退第一阶段批处理录音。
        }
      }
      await recorder.prepareToRecordAsync();
      if (captureRef.current.sessionId !== sessionId) {
        await restoreAudioMode();
        return;
      }
      recorder.record({ forDuration: 61 });
      recorderActiveRef.current = true;
      transition({ type: "recording_started", sessionId });
      autoStopTimerRef.current = setTimeout(() => {
        void finishRecording();
      }, 60_000);
    } catch (reason) {
      recorderActiveRef.current = false;
      transition({ type: "cancel_requested" });
      await restoreAudioMode();
      Alert.alert("无法录音", describeVoiceFailure(reason));
    }
  }

  const cancelVoiceTranscript = () => {
    appliedVoiceAssetRef.current = null;
    setVoiceDraftInputHeight(42);
    onCancelVoiceDraft?.();
    setValue("");
    setVoiceMode(false);
  };

  const rerecordVoice = () => {
    appliedVoiceAssetRef.current = null;
    setVoiceDraftInputHeight(42);
    onCancelVoiceDraft?.();
    setValue("");
    setVoiceMode(true);
    setInputMode("default");
  };

  const placeholder = processingVoice
    ? "正在识别语音"
    : voiceTranscript
      ? "语音已转写，可以直接修改"
      : recording
        ? `正在录音 ${Math.ceil(recorderState.durationMillis / 1000)} 秒`
        : inputMode === "link"
          ? "粘贴商品或订单链接"
          : inputMode === "order"
            ? "输入订单号或物流单号"
            : "告诉小 Veya 要做什么";
  const showSendButton = shouldShowSendButton({ value, voiceMode });

  return (
    <View style={styles.outer}>
      {(streamFinalizing || streamPartialText) && !voiceTranscript ? (
        <View style={styles.streamPartialBar}>
          <AudioLines
            color={colors.mutedStrong}
            size={15}
            strokeWidth={1.8}
          />
          <Text style={styles.streamPartialText} numberOfLines={2}>
            {streamFinalizing ? "正在整理语音…" : streamPartialText}
          </Text>
        </View>
      ) : null}
      {voiceTranscript && (
        <View style={styles.voiceTranscriptBar}>
          <View style={styles.voiceTranscriptCopy}>
            <AudioLines
              color={colors.inkSoft}
              size={16}
              strokeWidth={1.8}
            />
            <Text style={styles.voiceTranscriptLabel}>
              语音已转写，可修改后发送
            </Text>
          </View>
          <View style={styles.voiceTranscriptActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="重新录制语音"
              disabled={sending}
              onPress={rerecordVoice}
              style={({ pressed }) => [
                styles.voiceTranscriptClose,
                pressed && styles.pressed,
              ]}
            >
              <RotateCcw
                color={colors.inkSoft}
                size={16}
                strokeWidth={1.8}
              />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="取消语音转写"
              disabled={sending}
              onPress={cancelVoiceTranscript}
              style={({ pressed }) => [
                styles.voiceTranscriptClose,
                pressed && styles.pressed,
              ]}
            >
              <X color={colors.mutedStrong} size={16} strokeWidth={1.9} />
            </Pressable>
          </View>
        </View>
      )}
      {voiceSubmitError ? (
        <Text style={styles.voiceSubmitError}>{voiceSubmitError}</Text>
      ) : null}
      <View style={styles.composer}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="拍照或添加图片"
          onPress={() => setMediaOpen(true)}
          style={({ pressed }) => [
            styles.iconButton,
            pressed && styles.pressed,
          ]}
        >
          <Camera color={colors.inkSoft} size={22} strokeWidth={1.7} />
        </Pressable>
        {voiceMode ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="按住说话"
            accessibilityState={{
              busy: busyWithVoice || starting || recording,
            }}
            onPressIn={(event) => {
              pressStartYRef.current = event.nativeEvent.pageY;
              cancelArmedRef.current = false;
              setCancelArmed(false);
            }}
            onTouchMove={(event) => {
              if (
                captureRef.current.phase !== "recording" &&
                captureRef.current.phase !== "starting"
              ) {
                return;
              }
              const movedUp =
                pressStartYRef.current - event.nativeEvent.pageY;
              const armed = movedUp >= 48;
              if (armed !== cancelArmedRef.current) {
                cancelArmedRef.current = armed;
                setCancelArmed(armed);
              }
            }}
            onLongPress={() => void startRecording()}
            onPressOut={() => {
              if (cancelArmedRef.current) {
                void cancelActiveRecording();
              } else {
                void finishRecording();
              }
            }}
            disabled={sending || voiceSubmitting || processingVoice}
            delayLongPress={180}
            style={({ pressed }) => [
              styles.voiceHold,
              recording && styles.voiceHoldActive,
              cancelArmed && styles.voiceHoldCancel,
              processingVoice && styles.voiceHoldProcessing,
              pressed && styles.voiceHoldPressed,
            ]}
          >
            {processingVoice ? (
              <ActivityIndicator color={colors.mutedStrong} size="small" />
            ) : (
              <AudioLines
                color={recording ? colors.white : colors.mutedStrong}
                size={18}
                strokeWidth={1.8}
              />
            )}
            <Text
              style={[
                styles.voiceHoldText,
                recording && styles.voiceHoldTextActive,
                cancelArmed && styles.voiceHoldTextActive,
              ]}
            >
              {processingVoice
                ? "正在识别语音"
                : cancelArmed
                  ? "松手取消"
                  : recording
                    ? "松开结束"
                    : starting
                      ? "正在准备录音"
                      : "按住 说话"}
            </Text>
          </Pressable>
        ) : (
          <TextInput
            ref={inputRef}
            accessibilityLabel="给 Veya 发消息"
            value={value}
            multiline={Boolean(voiceTranscript)}
            onContentSizeChange={(event) => {
              if (!voiceTranscript) return;
              const nextHeight = Math.max(
                42,
                Math.min(108, Math.ceil(event.nativeEvent.contentSize.height + 16)),
              );
              setVoiceDraftInputHeight(nextHeight);
            }}
            onChangeText={(nextValue) => {
              setValue(nextValue);
              if (voiceTranscript) {
                onVoiceTranscriptChange?.(nextValue);
              }
            }}
            onSubmitEditing={voiceTranscript ? undefined : submit}
            editable={
              !recording &&
              !processingVoice &&
              !voiceSubmitting &&
              !sending
            }
            placeholder={placeholder}
            placeholderTextColor={colors.muted}
            returnKeyType={voiceTranscript ? "default" : "send"}
            style={[
              styles.input,
              webInputStyle,
              voiceTranscript && styles.voiceDraftInput,
              voiceTranscript && { height: voiceDraftInputHeight },
            ]}
          />
        )}
        {showSendButton ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="发送"
            disabled={sending || voiceSubmitting}
            onPress={() => void submit()}
            style={({ pressed }) => [
              styles.sendButton,
              pressed && !sending && styles.pressed,
            ]}
          >
            {sending ? (
              <ActivityIndicator color={colors.white} size="small" />
            ) : (
              <ArrowUp color={colors.white} size={20} strokeWidth={2} />
            )}
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={voiceMode ? "切换到文字输入" : "语音输入"}
            onPress={() => {
              if (voiceTranscript) {
                cancelVoiceTranscript();
                setVoiceMode(true);
                return;
              }
              setVoiceMode((current) => !current);
              setInputMode("default");
            }}
            disabled={sending || recording || starting || voiceSubmitting}
            style={({ pressed }) => [
              styles.voiceIconButton,
              pressed && styles.pressed,
            ]}
          >
            {voiceMode ? (
              <Keyboard color={colors.inkSoft} size={20} strokeWidth={1.8} />
            ) : (
              <AudioLines color={colors.inkSoft} size={21} strokeWidth={1.8} />
            )}
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="更多输入方式"
          onPress={() => setMoreOpen(true)}
          style={({ pressed }) => [
            styles.moreButton,
            pressed && styles.pressed,
          ]}
        >
          <Plus color={colors.white} size={20} strokeWidth={1.8} />
        </Pressable>
      </View>
      <Modal
        transparent
        visible={mediaOpen}
        animationType="fade"
        onRequestClose={() => setMediaOpen(false)}
      >
        <Pressable
          style={styles.backdrop}
          onPress={() => setMediaOpen(false)}
        />
        <SafeAreaView style={styles.sheet} edges={["bottom"]}>
          <View style={styles.sheetHandle} />
          <Text style={styles.sheetTitle}>添加商品或单据图片</Text>
          <Pressable
            accessibilityRole="button"
            onPress={takePhoto}
            style={({ pressed }) => [
              styles.actionRow,
              pressed && styles.actionPressed,
            ]}
          >
            <Camera color={colors.ink} size={21} strokeWidth={1.7} />
            <Text style={styles.actionLabel}>拍照或扫描单据</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={pickImage}
            style={({ pressed }) => [
              styles.actionRow,
              pressed && styles.actionPressed,
            ]}
          >
            <ImagePlus color={colors.ink} size={21} strokeWidth={1.7} />
            <Text style={styles.actionLabel}>从相册选择</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => setMediaOpen(false)}
            style={styles.cancel}
          >
            <Text style={styles.cancelText}>取消</Text>
          </Pressable>
        </SafeAreaView>
      </Modal>

      <Modal
        transparent
        visible={moreOpen}
        animationType="fade"
        onRequestClose={() => setMoreOpen(false)}
      >
        <Pressable
          style={styles.backdrop}
          onPress={() => setMoreOpen(false)}
        />
        <SafeAreaView style={styles.sheet} edges={["bottom"]}>
          <View style={styles.sheetHandle} />
          <Text style={styles.sheetTitle}>添加链接或订单信息</Text>
          <Pressable
            accessibilityRole="button"
            onPress={useLinkInput}
            style={({ pressed }) => [
              styles.actionRow,
              pressed && styles.actionPressed,
            ]}
          >
            <Link2 color={colors.ink} size={21} strokeWidth={1.7} />
            <Text style={styles.actionLabel}>粘贴商品或订单链接</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={useOrderInput}
            style={({ pressed }) => [
              styles.actionRow,
              pressed && styles.actionPressed,
            ]}
          >
            <ScanLine color={colors.ink} size={21} strokeWidth={1.7} />
            <Text style={styles.actionLabel}>输入订单号或物流单号</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => setMoreOpen(false)}
            style={styles.cancel}
          >
            <Text style={styles.cancelText}>取消</Text>
          </Pressable>
        </SafeAreaView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    paddingHorizontal: 16,
    paddingTop: 6,
    backgroundColor: colors.background,
  },
  streamPartialBar: {
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.cardBorder,
    backgroundColor: colors.card,
  },
  streamPartialText: {
    minWidth: 0,
    flex: 1,
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
  },
  voiceTranscriptBar: {
    minHeight: 44,
    marginBottom: 8,
    paddingLeft: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.cardBorder,
    backgroundColor: colors.card,
  },
  voiceTranscriptCopy: {
    minWidth: 0,
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  voiceTranscriptLabel: {
    color: colors.inkSoft,
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 18,
  },
  voiceTranscriptActions: {
    flexDirection: "row",
    alignItems: "center",
  },
  voiceTranscriptClose: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  voiceSubmitError: {
    marginBottom: 7,
    paddingHorizontal: 4,
    color: colors.danger,
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 18,
  },
  composer: {
    minHeight: 58,
    paddingVertical: 6,
    paddingHorizontal: 7,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 29,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.white,
    shadowColor: colors.ink,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.07,
    shadowRadius: 16,
    elevation: 3,
  },
  iconButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  moreButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.black,
  },
  sendButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.black,
  },
  pressed: {
    opacity: 0.72,
    transform: [{ scale: 0.96 }],
  },
  input: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 4,
    paddingVertical: 10,
    color: colors.ink,
    fontFamily: fonts.medium,
    fontSize: 13.5,
  },
  voiceDraftInput: {
    paddingVertical: 8,
    textAlignVertical: "top",
  },
  voiceIconButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  voiceHold: {
    minHeight: 42,
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    borderRadius: 21,
    backgroundColor: colors.surface,
  },
  voiceHoldActive: {
    backgroundColor: colors.ink,
  },
  voiceHoldCancel: {
    backgroundColor: colors.danger,
  },
  voiceHoldProcessing: {
    backgroundColor: colors.surfaceQuiet,
  },
  voiceHoldPressed: {
    opacity: 0.72,
  },
  voiceHoldText: {
    color: colors.mutedStrong,
    fontFamily: fonts.medium,
    fontSize: 13,
  },
  voiceHoldTextActive: {
    color: colors.white,
    fontFamily: fonts.semibold,
  },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(10, 13, 18, 0.2)",
  },
  sheet: {
    paddingHorizontal: 22,
    paddingTop: 10,
    paddingBottom: 8,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    backgroundColor: colors.white,
  },
  sheetHandle: {
    width: 38,
    height: 4,
    alignSelf: "center",
    borderRadius: 2,
    backgroundColor: colors.line,
  },
  sheetTitle: {
    marginTop: 20,
    marginBottom: 8,
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 18,
  },
  actionRow: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  actionPressed: {
    opacity: 0.55,
  },
  actionLabel: {
    color: colors.ink,
    fontFamily: fonts.medium,
    fontSize: 14,
  },
  cancel: {
    minHeight: 48,
    marginTop: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  cancelText: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: 13,
  },
});
