import { router, useLocalSearchParams } from "expo-router";
import {
  Activity,
  Check,
  ChevronRight,
  Circle,
  RotateCcw,
  TriangleAlert,
} from "lucide-react-native";
import type { ImagePickerAsset } from "expo-image-picker";
import { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import {
  PREVIEW_MODE,
  transcribeVoiceAsset,
  uploadImageAsset,
} from "@/api/client";
import {
  useAgentQuoteMutation,
  useAgentTurnQuery,
  useBootstrapQuery,
  useCancelAgentTurnMutation,
  useRetryAgentTurnMutation,
  useSubmitAgentTurnMutation,
  useWorkItemQuery,
} from "@/api/queries";
import type { AgentStep } from "@/api/types";
import { AgentMarkdown } from "@/components/AgentMarkdown";
import {
  Composer,
  type AudioRecordingAsset,
} from "@/components/Composer";
import { ModalScreenHeader } from "@/components/ModalScreenHeader";
import { QueryErrorState } from "@/components/QueryErrorState";
import { SourceSupplierList } from "@/components/SourceSupplierList";
import {
  colors,
  fonts,
  radii,
  type as typeScale,
} from "@/design/tokens";
import { resolveQueryState } from "@/features/query-state/query-state";
import { confirmAgentQuote } from "@/features/agent/quote-confirmation";
import { buildSourceProfitPrompt } from "@/features/sourcing/prompt";
import {
  buildAgentFollowUpText,
  turnNeedsUserInput,
} from "@/features/agent/result-presentation";
import { useAgentComposerStore } from "@/stores/agentComposer";
import { useAuthStore } from "@/stores/auth";
import { useWorkspaceStore } from "@/stores/workspace";

function stepIcon(status: string) {
  if (status === "completed") {
    return <Check color={colors.greenInk} size={13} strokeWidth={2.2} />;
  }
  if (status === "running") {
    return <Activity color={colors.mutedStrong} size={13} strokeWidth={1.9} />;
  }
  if (status === "needs_input") {
    return <Circle color={colors.amberDot} size={11} strokeWidth={1.9} />;
  }
  return <Circle color={colors.faint} size={11} strokeWidth={1.7} />;
}

function stepStatusLabel(status: string) {
  if (status === "completed") return "完成";
  if (status === "running") return "进行中";
  if (status === "needs_input") return "待补充";
  return "待执行";
}

function createIdempotencyKey(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function AgentTurnScreen() {
  const params = useLocalSearchParams<{
    turnId: string;
    workspaceId?: string;
    workItemId?: string;
  }>();
  const token = useAuthStore((state) => state.token);
  const requestComposerDraft = useAgentComposerStore(
    (state) => state.requestDraft,
  );
  const storedWorkspaceId = useWorkspaceStore(
    (state) => state.activeWorkspaceId,
  );
  const workspaceId = params.workspaceId || storedWorkspaceId;
  const turnId = typeof params.turnId === "string" ? params.turnId : "";
  const effectiveToken = PREVIEW_MODE ? "preview" : token;
  const bootstrap = useBootstrapQuery(effectiveToken);
  const detail = useAgentTurnQuery(effectiveToken, workspaceId, turnId);
  const item = detail.data;
  const requestedWorkItemId =
    typeof params.workItemId === "string" ? params.workItemId : "";
  const workItemId =
    requestedWorkItemId || item?.created_work_item_ids[0] || "";
  const linkedWorkItem = useWorkItemQuery(
    effectiveToken,
    workspaceId,
    workItemId,
  );
  const sendTurn = useSubmitAgentTurnMutation(effectiveToken, workspaceId);
  const quoteMutation = useAgentQuoteMutation(effectiveToken, workspaceId);
  const cancelTurn = useCancelAgentTurnMutation(effectiveToken, workspaceId);
  const retryTurn = useRetryAgentTurnMutation(effectiveToken, workspaceId);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [voiceProcessing, setVoiceProcessing] = useState(false);
  const activeWorkspace = bootstrap.data?.workspaces.find(
    (workspace) => workspace.id === workspaceId,
  );
  const canOperate =
    activeWorkspace?.role === "owner" ||
    activeWorkspace?.role === "admin" ||
    activeWorkspace?.role === "operator";
  const queryState = resolveQueryState({
    isLoading: detail.isLoading,
    isError: detail.isError,
    hasData: Boolean(detail.data),
  });

  if (queryState === "loading") {
    return (
      <SafeAreaView style={styles.safe} edges={["left", "right", "bottom"]}>
        <View style={styles.loading}>
          <ActivityIndicator color={colors.ink} />
        </View>
      </SafeAreaView>
    );
  }
  if (queryState === "error" || !item) {
    return (
      <SafeAreaView style={styles.safe} edges={["left", "right", "bottom"]}>
        <ModalScreenHeader title="执行结果" onBack={() => router.back()} />
        <QueryErrorState
          error={detail.error}
          title="执行结果暂时无法同步"
          description="当前不会把请求失败当成 Agent 仍在处理。"
          onRetry={() => void detail.refetch()}
        />
      </SafeAreaView>
    );
  }

  const needsUserInput = turnNeedsUserInput(item.status, item.steps);
  const isWorking =
    item.status === "pending" || item.status === "running";
  const completedStepCount =
    item?.steps.filter((step) => step.status === "completed").length ?? 0;
  const totalStepCount = item?.steps.length ?? 0;
  const pendingWorkCount = item?.created_work_item_ids.length ?? 0;
  const sourceReports = ((item?.steps ?? []) as AgentStep[]).flatMap((step) =>
    step.action === "find_1688_sources" && step.structured
      ? [step.structured]
      : [],
  );
  const failed = item?.status === "failed";
  const cancelled = item?.status === "cancelled";
  const retryReady =
    Boolean(item.can_retry) || failed || cancelled;
  const resultCopy = isWorking
    ? "小 Veya 正在处理这条指令"
    : failed
      ? "这件事需要你接手"
      : cancelled
        ? "任务已停止，输入和上下文已经保留。"
      : item?.result_summary || "结果已经整理好，可以查看下一步。";
  const resultMeta = isWorking
    ? "进度会自动保留"
    : needsUserInput
      ? null
    : failed
      ? "执行没有完成，仍然保留了当前上下文"
      : cancelled
        ? "已释放本次积分，可以重新处理"
      : [
          totalStepCount > 0 ? `${completedStepCount} 步已完成` : null,
          pendingWorkCount > 0 ? `${pendingWorkCount} 项待确认` : null,
        ]
          .filter(Boolean)
          .join(" · ");

  const confirmFollowUpCost = async () => {
    if (!workspaceId) {
      Alert.alert("工作区尚未准备好", "请稍候再继续这项任务。");
      return false;
    }
    try {
      const quote = await quoteMutation.mutateAsync();
      return await confirmAgentQuote(quote);
    } catch (reason) {
      Alert.alert(
        "无法确认本次费用",
        reason instanceof Error ? reason.message : "请稍后重试。",
      );
      return false;
    }
  };

  const sendFollowUpPayload = async (payload: {
    input_type: "text" | "voice" | "image" | "link";
    text?: string;
    source_url?: string;
    asset_ids?: string[];
    audio_asset_id?: string;
  }) => {
    if (!workspaceId) return false;
    try {
      const turn = await sendTurn.mutateAsync({
        ...payload,
        work_item_id: workItemId || undefined,
        conversation_id: item.conversation_id ?? undefined,
        idempotencyKey: createIdempotencyKey("follow-up"),
      });
      router.replace({
        pathname: "/agent/[turnId]",
        params: {
          turnId: turn.agent_turn_id,
          workspaceId,
          workItemId: turn.created_work_item_ids[0] ?? "",
        },
      });
      return true;
    } catch (reason) {
      const message =
        reason instanceof Error ? reason.message : "补充信息没有提交，请重试。";
      Alert.alert("没有发送", message);
      return false;
    }
  };

  const submitFollowUpText = async (reply: string) => {
    const cleanReply = reply.trim();
    if (!cleanReply || !(await confirmFollowUpCost())) return false;
    const isLink = /^https?:\/\/\S+$/i.test(cleanReply);
    return sendFollowUpPayload({
      input_type: isLink ? "link" : "text",
      text: isLink
        ? undefined
        : buildAgentFollowUpText({
            previousInput: item.text,
            previousResult: item.result_summary,
            reply: cleanReply,
          }),
      source_url: isLink ? cleanReply : undefined,
    });
  };

  const submitFollowUpImage = async (asset: ImagePickerAsset) => {
    if (uploadingImage || !workspaceId || !effectiveToken) return;
    if (!(await confirmFollowUpCost())) return;
    setUploadingImage(true);
    try {
      const assetId = PREVIEW_MODE
        ? "66666666-6666-4666-8666-666666666666"
        : (
            await uploadImageAsset(effectiveToken, workspaceId, {
              uri: asset.uri,
              name: asset.fileName ?? "agent-follow-up.jpg",
              type: asset.mimeType ?? "image/jpeg",
              file: asset.file,
            })
          ).id;
      await sendFollowUpPayload({
        input_type: "image",
        text: buildAgentFollowUpText({
          previousInput: item.text,
          previousResult: item.result_summary,
          reply: "请结合我刚上传的图片继续处理。",
        }),
        asset_ids: [assetId],
      });
    } catch (reason) {
      Alert.alert(
        "图片没有发送",
        reason instanceof Error ? reason.message : "请重新选择图片。",
      );
    } finally {
      setUploadingImage(false);
    }
  };

  const submitFollowUpVoice = async (asset: AudioRecordingAsset) => {
    if (voiceProcessing || !workspaceId || !effectiveToken) return;
    if (!(await confirmFollowUpCost())) return;
    setVoiceProcessing(true);
    try {
      const transcription = PREVIEW_MODE
        ? {
            asset_id: "77777777-7777-4777-8777-777777777777",
            transcript: "请继续处理这个任务",
          }
        : await transcribeVoiceAsset(
            effectiveToken,
            workspaceId,
            {
              uri: asset.uri,
              name: asset.name,
              type: asset.type,
              durationMs: asset.durationMs,
              file: asset.file,
            },
            createIdempotencyKey("voice-asset"),
          );
      await sendFollowUpPayload({
        input_type: "voice",
        text: buildAgentFollowUpText({
          previousInput: item.text,
          previousResult: item.result_summary,
          reply: transcription.transcript,
        }),
        audio_asset_id: transcription.asset_id,
      });
    } finally {
      setVoiceProcessing(false);
    }
  };

  const stopTask = () => {
    Alert.alert(
      "停止这条任务？",
      "停止后不会扣除本次积分，输入和上下文会保留。",
      [
        { text: "继续处理", style: "cancel" },
        {
          text: "停止",
          style: "destructive",
          onPress: () => {
            void cancelTurn.mutateAsync(turnId).catch((reason) => {
              Alert.alert(
                "暂时无法停止",
                reason instanceof Error
                  ? reason.message
                  : "请稍后重试。",
              );
            });
          },
        },
      ],
    );
  };

  const retryTask = async () => {
    try {
      const next = await retryTurn.mutateAsync({
        turnId,
        idempotencyKey: createIdempotencyKey("retry"),
      });
      router.replace({
        pathname: "/agent/[turnId]",
        params: {
          turnId: next.agent_turn_id,
          workspaceId: workspaceId ?? "",
          workItemId: next.created_work_item_ids[0] ?? "",
        },
      });
    } catch (reason) {
      Alert.alert(
        "暂时无法重新处理",
        reason instanceof Error ? reason.message : "请稍后重试。",
      );
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.keyboard}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <SafeAreaView style={styles.safe} edges={["left", "right", "bottom"]}>
        <ModalScreenHeader title="执行结果" onBack={() => router.back()} />

        <ScrollView
          contentContainerStyle={[
            styles.content,
            needsUserInput && canOperate && styles.contentWithComposer,
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
        <View style={styles.receipt}>
          <View style={styles.statusLine}>
            {isWorking ? (
              <ActivityIndicator color={colors.muted} size="small" />
            ) : needsUserInput ? (
              <View style={styles.inputDot} />
            ) : failed || cancelled ? (
              <TriangleAlert color={colors.danger} size={12} strokeWidth={1.9} />
            ) : (
              <View style={styles.greenDot} />
            )}
            <Text
              style={[
                styles.statusLineText,
                needsUserInput && styles.statusLineTextNeedsInput,
                (failed || cancelled) && styles.statusLineTextFailed,
              ]}
            >
              {isWorking
                ? "处理中"
                : needsUserInput
                  ? "待补充"
                  : failed
                    ? "需接手"
                    : cancelled
                      ? "已停止"
                    : "已完成"}
            </Text>
          </View>

          <Text style={styles.headline} numberOfLines={3}>
            {isWorking
              ? "还在处理这条指令"
              : needsUserInput
                ? "补充一项信息后继续"
              : failed
                ? "这件事需要你接手"
                : cancelled
                  ? "任务已停止"
                : "结果已整理好"}
          </Text>

          {!canOperate && (
            <View style={styles.readOnly}>
              <Text style={styles.readOnlyText}>
                当前角色只能查看结果，不能继续输入、停止或重新处理。
              </Text>
            </View>
          )}

          {!!item?.text && (
            <Text style={styles.subcopy} numberOfLines={3}>
              {item.text}
            </Text>
          )}

          <View style={styles.resultSection}>
            <Text style={styles.sectionLabel}>执行结果</Text>
            <View style={styles.resultContent}>
              <AgentMarkdown content={resultCopy} />
            </View>
            {!!resultMeta && (
              <Text style={styles.resultMeta}>{resultMeta}</Text>
            )}
          </View>

          {!!item?.steps.length && (
            <View style={styles.stepsSection}>
              <View style={styles.stepsHeader}>
                <Text style={styles.sectionLabel}>执行过程</Text>
                <Text style={styles.stepsCount}>
                  {completedStepCount}/{totalStepCount}
                </Text>
              </View>
              <View style={styles.steps}>
                {item.steps.map((step: AgentStep) => (
                  <View
                    key={`${step.label}-${step.status}`}
                    style={styles.stepRow}
                  >
                    <View
                      style={[
                        styles.stepMarker,
                        step.status === "completed" &&
                          styles.stepMarkerComplete,
                        step.status === "running" &&
                          styles.stepMarkerRunning,
                        step.status === "needs_input" &&
                          styles.stepMarkerNeedsInput,
                      ]}
                    >
                      {stepIcon(step.status)}
                    </View>
                    <Text style={styles.stepText}>{step.label}</Text>
                    <Text
                      style={[
                        styles.stepStatus,
                        step.status === "completed" &&
                          styles.stepStatusComplete,
                        step.status === "running" &&
                          styles.stepStatusRunning,
                        step.status === "needs_input" &&
                          styles.stepStatusNeedsInput,
                      ]}
                    >
                      {stepStatusLabel(step.status)}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          )}

          {sourceReports.map((report, index) => (
            <SourceSupplierList
              key={`${report.keyword}-${index}`}
              report={report}
              onUseSource={(source) => {
                requestComposerDraft(buildSourceProfitPrompt(source));
                router.replace("/");
              }}
            />
          ))}

          {item?.error && (
            <View style={styles.error}>
              <Text style={styles.errorText}>{item.error}</Text>
            </View>
          )}

          {!isWorking && workItemId && canOperate && (
            <View style={styles.followUpSection}>
              <View style={styles.stepsHeader}>
                <Text style={styles.sectionLabel}>待确认事项</Text>
                <Text style={styles.stepsCount}>{pendingWorkCount}</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="打开待确认事项"
                onPress={() =>
                  router.replace({
                    pathname: "/task/[workItemId]",
                    params: {
                      workItemId,
                      workspaceId: workspaceId ?? "",
                    },
                  })
                }
                style={({ pressed }) => [
                  styles.followUpRow,
                  pressed && styles.followUpPressed,
                ]}
              >
                <View style={styles.followUpStatus} />
                <View style={styles.followUpCopy}>
                  <Text style={styles.followUpTitle} numberOfLines={2}>
                    {linkedWorkItem.data
                      ? linkedWorkItem.data.title.replace(/\n/g, " ")
                      : linkedWorkItem.isError
                        ? "处理方案暂时无法读取"
                        : "正在整理待确认事项…"}
                  </Text>
                  <Text style={styles.followUpMeta} numberOfLines={1}>
                    {linkedWorkItem.data?.current_step ||
                      "打开查看 Agent 准备的处理方案"}
                  </Text>
                </View>
                {linkedWorkItem.isLoading ? (
                  <ActivityIndicator color={colors.muted} size="small" />
                ) : (
                  <ChevronRight
                    color={colors.muted}
                    size={17}
                    strokeWidth={1.8}
                  />
                )}
              </Pressable>
            </View>
          )}
        </View>
        </ScrollView>

        {needsUserInput && canOperate ? (
          <View style={styles.followUpComposer}>
            <Composer
              sending={
                sendTurn.isPending ||
                quoteMutation.isPending ||
                uploadingImage ||
                voiceProcessing
              }
              voiceProcessing={voiceProcessing}
              onSendText={submitFollowUpText}
              onPickedImage={submitFollowUpImage}
              onRecorded={submitFollowUpVoice}
            />
          </View>
        ) : (
          !isWorking && (retryReady || workItemId) && (
            <View style={styles.footer}>
              <View style={styles.footerActions}>
                {retryReady && canOperate && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="重新处理"
                    disabled={retryTurn.isPending}
                    onPress={() => void retryTask()}
                    style={({ pressed }) => [
                      styles.primary,
                      pressed && styles.pressed,
                    ]}
                  >
                    {retryTurn.isPending ? (
                      <ActivityIndicator color={colors.white} size="small" />
                    ) : (
                      <>
                        <RotateCcw
                          color={colors.white}
                          size={16}
                          strokeWidth={2}
                        />
                        <Text style={styles.primaryText}>重新处理</Text>
                      </>
                    )}
                  </Pressable>
                )}
                {!!workItemId && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="查看完整记录"
                    onPress={() =>
                      router.replace({
                        pathname: "/task/[workItemId]",
                        params: {
                          workItemId,
                          workspaceId: workspaceId ?? "",
                        },
                      })
                    }
                    style={({ pressed }) => [
                      retryReady && canOperate
                        ? styles.secondary
                        : styles.primary,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text
                      style={
                        retryReady && canOperate
                          ? styles.secondaryText
                          : styles.primaryText
                      }
                    >
                      查看完整记录
                    </Text>
                  </Pressable>
                )}
              </View>
            </View>
          )
        )}

        {isWorking && canOperate && (
          <View style={styles.footer}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="停止处理"
              disabled={cancelTurn.isPending}
              onPress={stopTask}
              style={({ pressed }) => [
                styles.stopButton,
                pressed && styles.pressed,
              ]}
            >
              {cancelTurn.isPending ? (
                <ActivityIndicator color={colors.danger} size="small" />
              ) : (
                <Text style={styles.stopButtonText}>停止处理</Text>
              )}
            </Pressable>
          </View>
        )}
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  keyboard: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  safe: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  loading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 12,
    // 为停止/重试双按钮和底部安全区留出固定空间，避免正文被遮挡。
    paddingBottom: 168,
  },
  contentWithComposer: {
    paddingBottom: 28,
  },
  receipt: {
    padding: 16,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.medium,
    backgroundColor: colors.white,
    shadowColor: colors.ink,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.035,
    shadowRadius: 18,
    elevation: 1,
  },
  readOnly: {
    marginTop: 14,
    padding: 12,
    borderRadius: radii.small,
    backgroundColor: colors.surface,
  },
  readOnlyText: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 18,
  },
  statusLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  greenDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.green,
  },
  inputDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.amberDot,
  },
  statusLineText: {
    color: colors.mutedStrong,
    fontFamily: fonts.medium,
    fontSize: 13,
    lineHeight: 18,
  },
  statusLineTextFailed: {
    color: colors.danger,
  },
  statusLineTextNeedsInput: {
    color: colors.amberInk,
  },
  headline: {
    marginTop: 10,
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 24,
    lineHeight: 32,
  },
  subcopy: {
    marginTop: 10,
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 23,
  },
  statusBadge: {
    minHeight: 26,
    paddingHorizontal: 9,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderColor: colors.greenSoft,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
  },
  statusBadgeWorking: {
    borderColor: colors.infoLine,
    backgroundColor: colors.infoSoft,
  },
  statusBadgeFailed: {
    borderColor: colors.dangerLine,
    backgroundColor: colors.dangerSoft,
  },
  statusBadgeText: {
    color: colors.greenInk,
    fontFamily: fonts.semibold,
    fontSize: 12,
    lineHeight: 14,
  },
  statusBadgeTextWorking: {
    color: colors.infoInk,
  },
  statusBadgeTextFailed: {
    color: colors.danger,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 16,
    backgroundColor: colors.line,
  },
  command: {
    padding: 13,
    borderRadius: 14,
    backgroundColor: colors.surface,
  },
  sectionLabel: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 15,
  },
  commandText: {
    marginTop: 6,
    color: colors.ink,
    fontFamily: fonts.medium,
    fontSize: 14,
    lineHeight: 22,
  },
  resultSection: {
    marginTop: 22,
  },
  resultContent: {
    marginTop: 9,
  },
  resultMeta: {
    marginTop: 6,
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 18,
  },
  stepsSection: {
    marginTop: 22,
  },
  stepsHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  stepsCount: {
    color: colors.muted,
    fontFamily: fonts.inter,
    fontSize: 12,
    fontVariant: ["tabular-nums"],
  },
  steps: {
    marginTop: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  stepRow: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  stepMarker: {
    width: 22,
    height: 22,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 11,
    backgroundColor: colors.surface,
  },
  stepMarkerComplete: {
    borderColor: colors.greenSoft,
    backgroundColor: colors.greenSoft,
  },
  stepMarkerRunning: {
    borderColor: colors.infoLine,
    backgroundColor: colors.infoSoft,
  },
  stepMarkerNeedsInput: {
    borderColor: colors.amberLine,
    backgroundColor: colors.amber,
  },
  stepText: {
    flex: 1,
    minWidth: 0,
    color: colors.inkSoft,
    fontFamily: fonts.medium,
    fontSize: 13,
    lineHeight: 20,
  },
  stepStatus: {
    color: colors.faint,
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 14,
  },
  stepStatusComplete: {
    color: colors.greenInk,
  },
  stepStatusRunning: {
    color: colors.infoInk,
  },
  stepStatusNeedsInput: {
    color: colors.amberInk,
  },
  error: {
    marginTop: 20,
    padding: 14,
    borderRadius: 14,
    backgroundColor: colors.dangerSoft,
  },
  errorText: {
    color: colors.danger,
    fontFamily: fonts.medium,
    fontSize: 13,
    lineHeight: 21,
  },
  followUpSection: {
    marginTop: 18,
  },
  followUpRow: {
    minHeight: 64,
    marginTop: 7,
    paddingHorizontal: 12,
    paddingVertical: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 14,
    backgroundColor: colors.surface,
  },
  followUpPressed: {
    backgroundColor: colors.surface,
  },
  followUpStatus: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.amberDot,
  },
  followUpCopy: {
    flex: 1,
    minWidth: 0,
  },
  followUpTitle: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 13,
    lineHeight: 19,
  },
  followUpMeta: {
    marginTop: 3,
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 16,
  },
  followUpComposer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    backgroundColor: colors.surface,
  },
  composerField: {
    minHeight: 52,
    paddingLeft: 14,
    paddingRight: 5,
    paddingVertical: 5,
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: 16,
    backgroundColor: colors.white,
  },
  composerInput: {
    flex: 1,
    minHeight: 40,
    maxHeight: 104,
    paddingTop: 8,
    paddingBottom: 8,
    color: colors.ink,
    fontFamily: fonts.regular,
    fontSize: typeScale.body,
    lineHeight: 22,
  },
  composerSend: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    backgroundColor: colors.ink,
  },
  composerSendDisabled: {
    backgroundColor: colors.graySoft,
  },
  footer: {
    position: "absolute",
    right: 18,
    bottom: 18,
    left: 18,
    paddingTop: 10,
    backgroundColor: colors.surface,
  },
  footerActions: {
    gap: 8,
  },
  primary: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    borderRadius: 14,
    backgroundColor: colors.black,
  },
  primaryText: {
    color: colors.white,
    fontFamily: fonts.semibold,
    fontSize: 17,
  },
  secondary: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.cardBorder,
    borderRadius: 14,
    backgroundColor: colors.white,
  },
  secondaryText: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 16,
  },
  stopButton: {
    minHeight: 50,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.dangerLine,
    borderRadius: 14,
    backgroundColor: colors.dangerSoft,
  },
  stopButtonText: {
    color: colors.danger,
    fontFamily: fonts.semibold,
    fontSize: 16,
  },
  pressed: {
    opacity: 0.88,
    transform: [{ scale: 0.995 }],
  },
});
