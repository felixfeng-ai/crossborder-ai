import { router, useLocalSearchParams } from "expo-router";
import {
  Alert,
  ActivityIndicator,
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
  useBootstrapQuery,
  useGenerateValidationDecisionMutation,
  useValidationDetailQuery,
} from "@/api/queries";
import { ModalScreenHeader } from "@/components/ModalScreenHeader";
import { OfflineReadNotice } from "@/components/OfflineReadNotice";
import { PageLoader } from "@/components/PageLoader";
import { QueryErrorState } from "@/components/QueryErrorState";
import { colors, fonts, radii, type as typeScale } from "@/design/tokens";
import {
  decisionLabel,
  evidenceEventLabel,
  evidenceTargetLabel,
  formatMoney,
  validationStatusLabel,
} from "@/features/validations/presentation";
import { useAuthStore } from "@/stores/auth";
import { useWorkspaceStore } from "@/stores/workspace";

function formatDate(value?: string | null) {
  if (!value) return "尚未生成";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function statusTone(status: string) {
  if (status === "completed") {
    return { backgroundColor: colors.greenSoft, color: colors.greenInk };
  }
  if (status === "running") {
    return { backgroundColor: colors.amber, color: colors.amberInk };
  }
  if (status === "stopped") {
    return { backgroundColor: colors.dangerSoft, color: colors.danger };
  }
  return { backgroundColor: colors.graySoft, color: colors.grayInk };
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

export default function ValidationDetailScreen() {
  const params = useLocalSearchParams<{
    experimentId: string;
    workspaceId?: string;
  }>();
  const experimentId = Array.isArray(params.experimentId)
    ? params.experimentId[0]
    : params.experimentId;
  const routeWorkspaceId = Array.isArray(params.workspaceId)
    ? params.workspaceId[0]
    : params.workspaceId;
  const token = useAuthStore((state) => state.token);
  const storedWorkspaceId = useWorkspaceStore(
    (state) => state.activeWorkspaceId,
  );
  const effectiveToken = PREVIEW_MODE ? "preview" : token;
  const bootstrap = useBootstrapQuery(effectiveToken);
  const workspaceId =
    routeWorkspaceId ||
    storedWorkspaceId ||
    bootstrap.data?.workspaces[0]?.id ||
    null;
  const detail = useValidationDetailQuery(
    effectiveToken,
    workspaceId,
    experimentId ?? null,
  );
  const decision = useGenerateValidationDecisionMutation(
    effectiveToken,
    workspaceId,
    experimentId ?? null,
  );
  const result = detail.data;
  const item = result?.value;
  const role = bootstrap.data?.workspaces.find(
    (workspace) => workspace.id === workspaceId,
  )?.role;
  const canDecide = ["owner", "admin", "operator"].includes(role ?? "");

  if (detail.isLoading && !result) return <PageLoader />;
  if (detail.isError && !result) {
    return (
      <SafeAreaView style={styles.safe} edges={["left", "right", "bottom"]}>
        <ModalScreenHeader title="验证详情" onBack={() => router.back()} />
        <QueryErrorState
          error={detail.error}
          title="验证详情暂时无法同步"
          description="网络恢复后可以继续查看证据和结论。"
          onRetry={() => void detail.refetch()}
        />
      </SafeAreaView>
    );
  }
  if (!item) return null;
  const heroTone = statusTone(item.status);

  const confirmDecision = () => {
    Alert.alert(
      "生成最新结论",
      "将根据当前证据和预算生成一条不可变决策快照。证据没有变化时会复用已有结论。",
      [
        { text: "取消", style: "cancel" },
        {
          text: "生成",
          onPress: () => {
            decision.mutate(undefined, {
              onSuccess: () =>
                Alert.alert("已生成", "最新结论已同步到验证详情。"),
              onError: (error: unknown) =>
                Alert.alert(
                  "没有生成",
                  error instanceof Error ? error.message : "请稍后重试。",
                ),
            });
          },
        },
      ],
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={["left", "right", "bottom"]}>
      <ModalScreenHeader title="验证详情" onBack={() => router.back()} />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={detail.isRefetching}
            onRefresh={() => void detail.refetch()}
            tintColor={colors.ink}
          />
        }
      >
        {result?.cached ? (
          <OfflineReadNotice cachedAt={result.cachedAt} />
        ) : null}

        <View style={styles.hero}>
          <View style={styles.heroTop}>
            <View
              style={[
                styles.statusBadge,
                { backgroundColor: heroTone.backgroundColor },
              ]}
            >
              <Text style={[styles.status, { color: heroTone.color }]}>
                {validationStatusLabel(item.status)}
              </Text>
            </View>
            <Text style={styles.updated}>更新 {formatDate(item.updated_at)}</Text>
          </View>
          <Text style={styles.productName}>{item.product_name}</Text>
          <Text style={styles.hypothesis}>{item.hypothesis}</Text>
          <View style={styles.heroMeta}>
            <Text style={styles.metaText}>{item.market}</Text>
            <Text style={styles.metaDot}>·</Text>
            <Text style={styles.metaText}>
              {evidenceTargetLabel(item.evidence_target)}
            </Text>
            <Text style={styles.metaDot}>·</Text>
            <Text style={styles.metaText}>
              {formatMoney(item.test_budget, item.test_budget_currency)}
            </Text>
          </View>
        </View>

        <Section title="证据进度">
          <View style={styles.evidenceHeadline}>
            <View>
              <Text style={styles.evidenceLabel}>目标证据</Text>
              <Text style={styles.evidenceValue}>
                {item.evidence_summary.target_count} /{" "}
                {item.evidence_summary.required_count}
              </Text>
            </View>
            <View style={styles.targetLevel}>
              <Text style={styles.targetLevelText}>
                {item.evidence_summary.target_level}
              </Text>
            </View>
          </View>
          <View style={styles.levelRow}>
            {["E0", "E1", "E2", "E3", "E4"].map((level) => (
              <View key={level} style={styles.levelItem}>
                <Text style={styles.levelName}>{level}</Text>
                <Text style={styles.levelCount}>
                  {item.evidence_summary.by_level[level] ?? 0}
                </Text>
              </View>
            ))}
          </View>
          <View style={styles.budgetGrid}>
            <BudgetCell
              label="已消耗"
              value={formatMoney(
                item.evidence_summary.budget_spent,
                item.evidence_summary.budget_currency,
              )}
            />
            <BudgetCell
              label="已承诺"
              value={formatMoney(
                item.evidence_summary.committed_budget,
                item.evidence_summary.budget_currency,
              )}
            />
            <BudgetCell
              label="可用预算"
              value={formatMoney(
                item.evidence_summary.available_budget,
                item.evidence_summary.budget_currency,
              )}
            />
          </View>
        </Section>

        <Section title="投放摘要">
          {item.delivery.linked_draft_count > 0 ? (
            <>
              <View style={styles.deliveryGrid}>
                <BudgetCell
                  label="投放中"
                  value={`${item.delivery.active_draft_count}`}
                />
                <BudgetCell
                  label="暂停草稿"
                  value={`${item.delivery.paused_ready_count}`}
                />
                <BudgetCell label="点击" value={`${item.delivery.clicks}`} />
              </View>
              <Text style={styles.deliveryNote}>
                曝光 {item.delivery.impressions.toLocaleString("zh-CN")}，剩余实验预算{" "}
                {formatMoney(
                  item.delivery.remaining_budget,
                  item.delivery.budget_currency,
                )}
              </Text>
            </>
          ) : (
            <Text style={styles.mutedText}>还没有关联投放草稿。</Text>
          )}
        </Section>

        <Section title="最新结论">
          <Text style={styles.decisionTitle}>
            {decisionLabel(item.latest_decision?.decision)}
          </Text>
          <Text style={styles.decisionText}>
            {item.latest_decision?.rationale ??
              "尚未生成决策快照，可以根据当前证据生成最新结论。"}
          </Text>
          {item.latest_decision ? (
            <Text style={styles.decisionTime}>
              生成于 {formatDate(item.latest_decision.created_at)}
            </Text>
          ) : null}
          {canDecide ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="生成最新结论"
              disabled={decision.isPending}
              onPress={confirmDecision}
              style={({ pressed }) => [
                styles.primary,
                pressed && styles.primaryPressed,
                decision.isPending && styles.primaryDisabled,
              ]}
            >
              {decision.isPending ? (
                <ActivityIndicator color={colors.white} size="small" />
              ) : (
                <Text style={styles.primaryText}>生成最新结论</Text>
              )}
            </Pressable>
          ) : (
            <Text style={styles.permissionText}>
              仅所有者、管理员和运营成员可以生成结论。
            </Text>
          )}
        </Section>

        <Section title="最近证据">
          {item.recent_evidence.length ? (
            item.recent_evidence.map((event, index) => (
              <View
                key={event.id}
                style={[styles.evidenceRow, index > 0 && styles.rowDivider]}
              >
                <View style={styles.eventLevel}>
                  <Text style={styles.eventLevelText}>{event.level}</Text>
                </View>
                <View style={styles.eventCopy}>
                  <Text style={styles.eventTitle}>
                    {evidenceEventLabel(event.event_type)}
                  </Text>
                  <Text style={styles.eventMeta}>
                    {formatDate(event.occurred_at)} ·{" "}
                    {event.verification_status === "unverified"
                      ? "待核实"
                      : "已记录"}
                  </Text>
                </View>
              </View>
            ))
          ) : (
            <Text style={styles.mutedText}>暂时还没有证据事件。</Text>
          )}
        </Section>

        <Text style={styles.boundaryNote}>
          手机端用于查看证据和生成结论；编辑假设、预算和验证页请回到 Web 工作台。
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function BudgetCell({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.budgetCell}>
      <Text style={styles.budgetLabel}>{label}</Text>
      <Text style={styles.budgetValue}>{value}</Text>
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
  hero: {
    padding: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.cardBorder,
    borderRadius: radii.large,
    backgroundColor: colors.card,
  },
  heroTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  status: {
    fontFamily: fonts.semibold,
    fontSize: typeScale.caption,
  },
  statusBadge: {
    minHeight: 26,
    paddingHorizontal: 9,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
  },
  updated: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: 11,
  },
  productName: {
    marginTop: 12,
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 21,
    lineHeight: 28,
  },
  hypothesis: {
    marginTop: 8,
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: 14,
    lineHeight: 22,
  },
  heroMeta: {
    marginTop: 14,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  metaText: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
  },
  metaDot: {
    color: colors.muted,
    fontSize: typeScale.caption,
  },
  section: {
    marginTop: 12,
    padding: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.cardBorder,
    borderRadius: radii.large,
    backgroundColor: colors.card,
  },
  sectionTitle: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 15,
    lineHeight: 21,
  },
  evidenceHeadline: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  evidenceLabel: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
  },
  evidenceValue: {
    marginTop: 2,
    color: colors.ink,
    fontFamily: fonts.interSemibold,
    fontSize: 26,
    lineHeight: 32,
  },
  targetLevel: {
    minWidth: 52,
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.small,
    backgroundColor: colors.surface,
  },
  targetLevelText: {
    color: colors.inkSoft,
    fontFamily: fonts.interSemibold,
    fontSize: 15,
  },
  levelRow: {
    marginTop: 14,
    flexDirection: "row",
    gap: 8,
  },
  levelItem: {
    flex: 1,
    minHeight: 54,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    borderRadius: radii.small,
    backgroundColor: colors.surface,
  },
  levelName: {
    color: colors.muted,
    fontFamily: fonts.inter,
    fontSize: 11,
  },
  levelCount: {
    color: colors.ink,
    fontFamily: fonts.interSemibold,
    fontSize: 15,
  },
  budgetGrid: {
    marginTop: 14,
    flexDirection: "row",
    gap: 8,
  },
  deliveryGrid: {
    marginTop: 12,
    flexDirection: "row",
    gap: 8,
  },
  budgetCell: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: radii.small,
    backgroundColor: colors.surface,
  },
  budgetLabel: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: 11,
  },
  budgetValue: {
    marginTop: 4,
    color: colors.ink,
    fontFamily: fonts.interSemibold,
    fontSize: 13,
  },
  deliveryNote: {
    marginTop: 10,
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
    lineHeight: 18,
  },
  decisionTitle: {
    marginTop: 10,
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 18,
    lineHeight: 24,
  },
  decisionText: {
    marginTop: 6,
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: 13,
    lineHeight: 20,
  },
  decisionTime: {
    marginTop: 8,
    color: colors.faint,
    fontFamily: fonts.inter,
    fontSize: 11,
  },
  primary: {
    minHeight: 50,
    marginTop: 14,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
    backgroundColor: colors.ink,
  },
  primaryPressed: {
    opacity: 0.76,
  },
  primaryDisabled: {
    opacity: 0.55,
  },
  primaryText: {
    color: colors.white,
    fontFamily: fonts.semibold,
    fontSize: typeScale.body,
  },
  permissionText: {
    marginTop: 12,
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
    lineHeight: 18,
  },
  mutedText: {
    marginTop: 10,
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: 13,
    lineHeight: 20,
  },
  evidenceRow: {
    minHeight: 58,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  rowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  eventLevel: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 17,
    backgroundColor: colors.surface,
  },
  eventLevelText: {
    color: colors.inkSoft,
    fontFamily: fonts.interSemibold,
    fontSize: 11,
  },
  eventCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  eventTitle: {
    color: colors.ink,
    fontFamily: fonts.medium,
    fontSize: 14,
    lineHeight: 20,
  },
  eventMeta: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: 11,
    lineHeight: 16,
  },
  boundaryNote: {
    marginTop: 16,
    paddingHorizontal: 8,
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
    lineHeight: 19,
    textAlign: "center",
  },
});
