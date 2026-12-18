import { router, type Href } from "expo-router";
import { CirclePause, Megaphone } from "lucide-react-native";
import { useRef } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { PREVIEW_MODE } from "@/api/client";
import {
  useAdLaunchDraftsQuery,
  useBootstrapQuery,
  usePauseAdLaunchDraftMutation,
} from "@/api/queries";
import type { MobileAdLaunchDraft } from "@/api/types";
import { ModalScreenHeader } from "@/components/ModalScreenHeader";
import { OfflineReadNotice } from "@/components/OfflineReadNotice";
import { PageLoader } from "@/components/PageLoader";
import { QueryErrorState } from "@/components/QueryErrorState";
import { colors, fonts, radii, type as typeScale } from "@/design/tokens";
import {
  adChannelLabel,
  adLaunchStatusLabel,
  canPauseAdLaunch,
} from "@/features/ad-launches/presentation";
import { formatMoney } from "@/features/validations/presentation";
import { useAuthStore } from "@/stores/auth";
import { useWorkspaceStore } from "@/stores/workspace";

function createIdempotencyKey(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function AdvertisingScreen() {
  const token = useAuthStore((state) => state.token);
  const storedWorkspaceId = useWorkspaceStore(
    (state) => state.activeWorkspaceId,
  );
  const effectiveToken = PREVIEW_MODE ? "preview" : token;
  const bootstrap = useBootstrapQuery(effectiveToken);
  const workspaceId =
    storedWorkspaceId ?? bootstrap.data?.workspaces[0]?.id ?? null;
  const draftsQuery = useAdLaunchDraftsQuery(effectiveToken, workspaceId);
  const pauseMutation = usePauseAdLaunchDraftMutation(
    effectiveToken,
    workspaceId,
  );
  const pauseKeys = useRef<Record<string, string>>({});
  const result = draftsQuery.data;
  const items = result?.value.items ?? [];

  if (bootstrap.isLoading || (draftsQuery.isLoading && !result)) {
    return <PageLoader />;
  }
  if (draftsQuery.isError && !result) {
    return (
      <SafeAreaView style={styles.safe} edges={["left", "right", "bottom"]}>
        <ModalScreenHeader title="投放状态" onBack={() => router.back()} />
        <QueryErrorState
          error={draftsQuery.error}
          title="投放状态暂时无法同步"
          description="网络恢复后可以继续查看草稿和待确认动作。"
          onRetry={() => void draftsQuery.refetch()}
        />
      </SafeAreaView>
    );
  }

  const confirmPause = (draft: MobileAdLaunchDraft) => {
    Alert.alert(
      "暂停投放",
      `将暂停「${draft.title}」，当前日预算 ${formatMoney(
        draft.daily_budget,
        draft.currency,
      )}。暂停动作会记录到受控执行链。`,
      [
        { text: "取消", style: "cancel" },
        {
          text: "确认暂停",
          style: "destructive",
          onPress: () => {
            const key =
              pauseKeys.current[draft.id] ??
              createIdempotencyKey("mobile-pause");
            pauseKeys.current[draft.id] = key;
            pauseMutation.mutate(
              { draftId: draft.id, idempotencyKey: key },
              {
                onSuccess: () => {
                  delete pauseKeys.current[draft.id];
                  Alert.alert("已提交暂停", "状态会在平台回读后更新。");
                },
                onError: (error: unknown) =>
                  Alert.alert(
                    "没有暂停",
                    error instanceof Error ? error.message : "请稍后重试。",
                  ),
              },
            );
          },
        },
      ],
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={["left", "right", "bottom"]}>
      <ModalScreenHeader title="投放状态" onBack={() => router.back()} />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={draftsQuery.isRefetching}
            onRefresh={() => void draftsQuery.refetch()}
            tintColor={colors.ink}
          />
        }
      >
        {result?.cached ? (
          <OfflineReadNotice cachedAt={result.cachedAt} />
        ) : null}

        {items.length ? (
          <>
            <Text style={styles.intro}>
              手机端用于查看投放状态、处理待确认动作和紧急暂停。新建草稿、受众和账户配置请回到 Web 投放中心。
            </Text>
            {items.map((draft) => {
              const pauseAllowed = canPauseAdLaunch({
                channel: draft.channel,
                status: draft.status,
                provider_status: draft.provider_status,
              });
              const statusText = adLaunchStatusLabel(
                draft.status,
                draft.provider_status,
              );
              const pausing =
                pauseMutation.isPending &&
                pauseMutation.variables?.draftId === draft.id;
              return (
                <View key={draft.id} style={styles.card}>
                  <View style={styles.cardHead}>
                    <View style={styles.channelIcon}>
                      <Megaphone
                        color={colors.mutedStrong}
                        size={17}
                        strokeWidth={1.7}
                      />
                    </View>
                    <View style={styles.headCopy}>
                      <View style={styles.channelRow}>
                        <Text style={styles.channel} numberOfLines={1}>
                          {adChannelLabel(draft.channel)} · {draft.market}
                        </Text>
                        <View style={styles.statusBadge}>
                          <Text style={styles.statusText}>{statusText}</Text>
                        </View>
                      </View>
                      <Text style={styles.title} numberOfLines={2}>
                        {draft.title}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.metrics}>
                    <Metric
                      label="日预算"
                      value={formatMoney(draft.daily_budget, draft.currency)}
                    />
                    <Metric
                      label="总预算"
                      value={formatMoney(draft.total_budget, draft.currency)}
                    />
                    <Metric label="天数" value={`${draft.duration_days} 天`} />
                  </View>

                  {draft.validation_product_name ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`查看关联验证 ${draft.validation_product_name}`}
                      disabled={!draft.validation_experiment_id}
                      onPress={() =>
                        draft.validation_experiment_id &&
                        router.push(
                          {
                            pathname: "/validation/[experimentId]",
                            params: {
                              experimentId: draft.validation_experiment_id,
                            },
                          } as unknown as Href,
                        )
                      }
                      style={styles.linkRow}
                    >
                      <Text style={styles.linkLabel}>关联验证</Text>
                      <Text style={styles.linkValue} numberOfLines={1}>
                        {draft.validation_product_name}
                      </Text>
                    </Pressable>
                  ) : null}

                  {draft.error ? (
                    <Text style={styles.errorText}>{draft.error}</Text>
                  ) : null}

                  <View style={styles.actions}>
                    {draft.pending_work_item_id ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`处理投放待确认 ${draft.title}`}
                        onPress={() =>
                          router.push({
                            pathname: "/task/[workItemId]",
                            params: {
                              workItemId: draft.pending_work_item_id!,
                            },
                          })
                        }
                        style={({ pressed }) => [
                          styles.primaryAction,
                          pressed && styles.actionPressed,
                        ]}
                      >
                        <Text style={styles.primaryActionText}>处理待确认</Text>
                      </Pressable>
                    ) : null}

                    {pauseAllowed ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`暂停投放 ${draft.title}`}
                        disabled={pausing}
                        onPress={() => confirmPause(draft)}
                        style={({ pressed }) => [
                          styles.dangerAction,
                          pressed && styles.actionPressed,
                          pausing && styles.actionDisabled,
                        ]}
                      >
                        {pausing ? (
                          <ActivityIndicator color={colors.danger} size="small" />
                        ) : (
                          <>
                            <CirclePause
                              color={colors.danger}
                              size={16}
                              strokeWidth={1.8}
                            />
                            <Text style={styles.dangerActionText}>暂停投放</Text>
                          </>
                        )}
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </>
        ) : (
          <View style={styles.empty}>
            <View style={styles.emptyMark}>
              <Megaphone
                color={colors.mutedStrong}
                size={22}
                strokeWidth={1.6}
              />
            </View>
            <Text style={styles.emptyTitle}>暂无投放草稿</Text>
            <Text style={styles.emptyText}>
              在 Web 投放中心准备视频和预算后，手机端可以查看状态并处理待确认动作。
            </Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 44,
  },
  intro: {
    marginBottom: 14,
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
    lineHeight: 19,
  },
  card: {
    marginBottom: 12,
    padding: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.cardBorder,
    borderRadius: radii.large,
    backgroundColor: colors.card,
  },
  cardHead: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  channelIcon: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 18,
    backgroundColor: colors.surface,
  },
  headCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  channelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  channel: {
    flex: 1,
    minWidth: 0,
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
  },
  title: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 16,
    lineHeight: 22,
  },
  statusBadge: {
    minHeight: 24,
    paddingHorizontal: 8,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
    backgroundColor: colors.graySoft,
  },
  statusText: {
    color: colors.grayInk,
    fontFamily: fonts.semibold,
    fontSize: typeScale.caption,
  },
  metrics: {
    marginTop: 14,
    flexDirection: "row",
    gap: 8,
  },
  metric: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: radii.small,
    backgroundColor: colors.surface,
  },
  metricLabel: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: 11,
  },
  metricValue: {
    marginTop: 4,
    color: colors.ink,
    fontFamily: fonts.interSemibold,
    fontSize: 13,
  },
  linkRow: {
    minHeight: 44,
    marginTop: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  linkLabel: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
  },
  linkValue: {
    flex: 1,
    color: colors.ink,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
  },
  errorText: {
    marginTop: 8,
    color: colors.danger,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
    lineHeight: 18,
  },
  actions: {
    marginTop: 12,
    flexDirection: "row",
    gap: 10,
  },
  primaryAction: {
    minHeight: 46,
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
    backgroundColor: colors.ink,
  },
  primaryActionText: {
    color: colors.white,
    fontFamily: fonts.semibold,
    fontSize: 14,
  },
  dangerAction: {
    minHeight: 46,
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: colors.dangerLine,
    borderRadius: radii.pill,
    backgroundColor: colors.dangerSoft,
  },
  dangerActionText: {
    color: colors.danger,
    fontFamily: fonts.semibold,
    fontSize: 14,
  },
  actionPressed: {
    opacity: 0.72,
  },
  actionDisabled: {
    opacity: 0.55,
  },
  empty: {
    paddingHorizontal: 24,
    paddingTop: 112,
    alignItems: "center",
  },
  emptyMark: {
    width: 52,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 26,
    backgroundColor: colors.surface,
  },
  emptyTitle: {
    marginTop: 16,
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 18,
    lineHeight: 25,
  },
  emptyText: {
    marginTop: 8,
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: 13,
    lineHeight: 21,
    textAlign: "center",
  },
});
