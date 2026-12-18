import { router, type Href } from "expo-router";
import { ChevronRight, ShieldCheck } from "lucide-react-native";
import {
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
  useComplianceReportsQuery,
} from "@/api/queries";
import type { ComplianceReportSummary } from "@/api/types";
import { ModalScreenHeader } from "@/components/ModalScreenHeader";
import { OfflineReadNotice } from "@/components/OfflineReadNotice";
import { PageLoader } from "@/components/PageLoader";
import { QueryErrorState } from "@/components/QueryErrorState";
import { colors, fonts, radii, type as typeScale } from "@/design/tokens";
import {
  complianceStatusLabel,
  complianceSubjectLabel,
} from "@/features/compliance/presentation";
import { useAuthStore } from "@/stores/auth";
import { useWorkspaceStore } from "@/stores/workspace";

function formatCheckedAt(value: string | null) {
  if (!value) return "尚未检查";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "时间待同步";
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function statusTone(status: string) {
  if (status === "pass") {
    return { backgroundColor: colors.greenSoft, color: colors.greenInk };
  }
  if (status === "blocked") {
    return { backgroundColor: colors.dangerSoft, color: colors.danger };
  }
  return { backgroundColor: colors.amber, color: colors.amberInk };
}

function ComplianceCard({
  item,
  onPress,
}: {
  item: ComplianceReportSummary;
  onPress: () => void;
}) {
  const tone = statusTone(item.status);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`查看合规报告 ${item.title}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        pressed && styles.cardPressed,
      ]}
    >
      <View style={styles.cardTop}>
        <View style={styles.titleRow}>
          <View style={styles.mark}>
            <ShieldCheck color={colors.mutedStrong} size={17} strokeWidth={1.7} />
          </View>
          <View style={styles.titleCopy}>
            <Text style={styles.title} numberOfLines={2}>
              {item.title}
            </Text>
            <Text style={styles.meta} numberOfLines={1}>
              {complianceSubjectLabel(item.subject_type)} · v{item.subject_version}
            </Text>
          </View>
        </View>
        <ChevronRight color={colors.faint} size={17} strokeWidth={1.8} />
      </View>

      <View style={styles.statusRow}>
        <View style={[styles.statusBadge, { backgroundColor: tone.backgroundColor }]}>
          <Text style={[styles.statusText, { color: tone.color }]}>
            {complianceStatusLabel(item.status)}
          </Text>
        </View>
        {item.is_stale ? (
          <View style={styles.staleBadge}>
            <Text style={styles.staleText}>需要复检</Text>
          </View>
        ) : null}
        <Text style={styles.checkedAt}>{formatCheckedAt(item.checked_at)}</Text>
      </View>

      <View style={styles.bottomRow}>
        <Text style={styles.bottomText}>
          {item.finding_count} 项发现 · {item.blocking_count} 项阻断
        </Text>
        {item.manual_review_status === "pending" ? (
          <Text style={styles.reviewPending}>等待人工复核</Text>
        ) : null}
      </View>
    </Pressable>
  );
}

export default function ComplianceScreen() {
  const token = useAuthStore((state) => state.token);
  const storedWorkspaceId = useWorkspaceStore(
    (state) => state.activeWorkspaceId,
  );
  const effectiveToken = PREVIEW_MODE ? "preview" : token;
  const bootstrap = useBootstrapQuery(effectiveToken);
  const workspaceId =
    storedWorkspaceId ?? bootstrap.data?.workspaces[0]?.id ?? null;
  const reports = useComplianceReportsQuery(effectiveToken, workspaceId);
  const result = reports.data;
  const items = result?.value.items ?? [];

  if (bootstrap.isLoading || (reports.isLoading && !result)) {
    return <PageLoader />;
  }

  if (reports.isError && !result) {
    return (
      <SafeAreaView style={styles.safe} edges={["left", "right", "bottom"]}>
        <ModalScreenHeader title="合规报告" onBack={() => router.back()} />
        <QueryErrorState
          error={reports.error}
          title="合规报告暂时无法同步"
          description="网络恢复后可以继续查看风险依据和复检安排。"
          onRetry={() => void reports.refetch()}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["left", "right", "bottom"]}>
      <ModalScreenHeader title="合规报告" onBack={() => router.back()} />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={reports.isRefetching}
            onRefresh={() => void reports.refetch()}
            tintColor={colors.ink}
          />
        }
      >
        {result?.cached ? <OfflineReadNotice cachedAt={result.cachedAt} /> : null}

        {items.length ? (
          <>
            <Text style={styles.intro}>
              手机查看当前风险、检查覆盖和复检安排。人工复核与整改编辑继续在 Web 合规工作台完成。
            </Text>
            {items.map((item) => (
              <ComplianceCard
                key={item.id}
                item={item}
                onPress={() =>
                  router.push(
                    {
                      pathname: "/compliance/[reportId]",
                      params: {
                        reportId: item.id,
                        workspaceId: workspaceId ?? "",
                      },
                    } as unknown as Href,
                  )
                }
              />
            ))}
          </>
        ) : (
          <View style={styles.empty}>
            <View style={styles.emptyMark}>
              <ShieldCheck color={colors.mutedStrong} size={22} strokeWidth={1.6} />
            </View>
            <Text style={styles.emptyTitle}>还没有合规报告</Text>
            <Text style={styles.emptyText}>
              在 Web 工作台选择 Listing 或营销文案完成统一检查后，手机端会同步当前结论。
            </Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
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
    paddingBottom: 40,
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
  cardPressed: {
    backgroundColor: colors.surfaceQuiet,
  },
  cardTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  titleRow: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  mark: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 18,
    backgroundColor: colors.surface,
  },
  titleCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  title: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 16,
    lineHeight: 22,
  },
  meta: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
    lineHeight: 17,
  },
  statusRow: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  statusBadge: {
    minHeight: 26,
    paddingHorizontal: 9,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
  },
  statusText: {
    fontFamily: fonts.semibold,
    fontSize: typeScale.caption,
  },
  staleBadge: {
    minHeight: 26,
    paddingHorizontal: 9,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
  },
  staleText: {
    color: colors.mutedStrong,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
  },
  checkedAt: {
    marginLeft: "auto",
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
  },
  bottomRow: {
    marginTop: 12,
    paddingTop: 11,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  bottomText: {
    flex: 1,
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
  },
  reviewPending: {
    color: colors.amberInk,
    fontFamily: fonts.semibold,
    fontSize: typeScale.caption,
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
