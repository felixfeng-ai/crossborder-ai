import { router, useLocalSearchParams } from "expo-router";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react-native";
import {
  Linking,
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
  useComplianceReportDetailQuery,
} from "@/api/queries";
import { ModalScreenHeader } from "@/components/ModalScreenHeader";
import { OfflineReadNotice } from "@/components/OfflineReadNotice";
import { PageLoader } from "@/components/PageLoader";
import { QueryErrorState } from "@/components/QueryErrorState";
import { colors, fonts, radii, type as typeScale } from "@/design/tokens";
import {
  complianceSeverityLabel,
  complianceSourceLabel,
  complianceStatusLabel,
  complianceSubjectLabel,
} from "@/features/compliance/presentation";
import { useAuthStore } from "@/stores/auth";
import { useWorkspaceStore } from "@/stores/workspace";

const COVERAGE_LABELS: Record<string, string> = {
  listing_text: "Listing 文案",
  manual_text: "直接输入内容",
  ip_text: "IP 文本",
  ip_image: "图片检查",
  marketing_copy_text: "营销文案",
  policy_reference: "政策依据",
};

function formatDateTime(value: string | null) {
  if (!value) return "尚未记录";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "时间待同步";
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function coverageText(value: string) {
  if (value === "checked") return "已检查";
  if (value === "failed") return "检查失败";
  if (value === "matched") return "已匹配";
  if (value === "not_found") return "未匹配";
  return "尚未检查";
}

export default function ComplianceDetailScreen() {
  const params = useLocalSearchParams<{
    reportId?: string;
    workspaceId?: string;
  }>();
  const reportId = String(params.reportId || "");
  const token = useAuthStore((state) => state.token);
  const storedWorkspaceId = useWorkspaceStore(
    (state) => state.activeWorkspaceId,
  );
  const effectiveToken = PREVIEW_MODE ? "preview" : token;
  const bootstrap = useBootstrapQuery(effectiveToken);
  const workspaceId =
    String(params.workspaceId || "") ||
    storedWorkspaceId ||
    bootstrap.data?.workspaces[0]?.id ||
    null;
  const detail = useComplianceReportDetailQuery(
    effectiveToken,
    workspaceId,
    reportId,
  );
  const result = detail.data;
  const report = result?.value;

  if (detail.isLoading && !result) return <PageLoader />;

  if (detail.isError && !result) {
    return (
      <SafeAreaView style={styles.safe} edges={["left", "right", "bottom"]}>
        <ModalScreenHeader title="合规详情" onBack={() => router.back()} />
        <QueryErrorState
          error={detail.error}
          title="合规详情暂时无法同步"
          description="网络恢复后可以继续查看风险发现与复检安排。"
          onRetry={() => void detail.refetch()}
        />
      </SafeAreaView>
    );
  }

  if (!report) return <PageLoader />;

  const pass = report.status === "pass";
  const blocked = report.status === "blocked";
  const statusColor = pass
    ? colors.greenInk
    : blocked
      ? colors.danger
      : colors.amberInk;
  const statusBg = pass
    ? colors.greenSoft
    : blocked
      ? colors.dangerSoft
      : colors.amber;
  const [platformLabel, ...titleParts] = report.title.split(" · ");
  const productTitle = titleParts.join(" · ") || report.title;

  return (
    <SafeAreaView style={styles.safe} edges={["left", "right", "bottom"]}>
      <ModalScreenHeader title="合规详情" onBack={() => router.back()} />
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
        {result?.cached ? <OfflineReadNotice cachedAt={result.cachedAt} /> : null}

        <View style={styles.hero}>
          <View style={[styles.heroMark, { backgroundColor: statusBg }]}>
            {pass ? (
              <ShieldCheck color={statusColor} size={23} strokeWidth={1.8} />
            ) : blocked ? (
              <ShieldAlert color={statusColor} size={23} strokeWidth={1.8} />
            ) : (
              <AlertTriangle color={statusColor} size={23} strokeWidth={1.8} />
            )}
          </View>
          <Text style={styles.heroPlatform}>{platformLabel}</Text>
          <Text style={styles.heroTitle}>{productTitle}</Text>
          <View style={styles.heroBadges}>
            <View style={[styles.statusBadge, { backgroundColor: statusBg }]}>
              <Text style={[styles.statusText, { color: statusColor }]}>
                {complianceStatusLabel(report.status)}
              </Text>
            </View>
            {report.is_stale ? (
              <View style={styles.neutralBadge}>
                <Text style={styles.neutralBadgeText}>需要复检</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.heroMeta}>
            {complianceSubjectLabel(report.subject_type)} · 当前版本 v
            {report.subject_version} · 检查于 {formatDateTime(report.checked_at)}
          </Text>
        </View>

        {blocked ? (
          <View style={styles.alert}>
            <ShieldAlert color={colors.danger} size={17} strokeWidth={1.8} />
            <Text style={styles.alertText}>
              当前报告存在硬阻断，需要修改内容或补充凭证后重新复检，手机端不会绕过硬规则。
            </Text>
          </View>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.sectionLabel}>风险发现</Text>
          {report.findings.length ? (
            report.findings.map((finding, index) => (
              <View
                key={finding.id}
                style={[styles.finding, index > 0 && styles.findingBorder]}
              >
                <View style={styles.findingHeader}>
                  {finding.severity === "high" ? (
                    <XCircle color={colors.danger} size={17} strokeWidth={1.8} />
                  ) : finding.severity === "medium" ? (
                    <AlertTriangle
                      color={colors.amberInk}
                      size={17}
                      strokeWidth={1.8}
                    />
                  ) : (
                    <AlertTriangle
                      color={colors.mutedStrong}
                      size={17}
                      strokeWidth={1.8}
                    />
                  )}
                  <Text style={styles.findingTitle}>{finding.title}</Text>
                </View>
                <Text style={styles.findingMeta}>
                  {complianceSeverityLabel(finding.severity)}风险 ·{" "}
                  {complianceSourceLabel(finding.source)}
                </Text>
                <Text style={styles.findingDetail}>{finding.detail}</Text>
                <Text style={styles.remediation}>{finding.remediation}</Text>
              </View>
            ))
          ) : (
            <View style={styles.clearState}>
              <CheckCircle2 color={colors.greenInk} size={20} strokeWidth={1.8} />
              <Text style={styles.clearTitle}>没有需要处理的风险</Text>
              <Text style={styles.clearText}>
                当前规则与已检查范围内未发现阻断项，未检查范围会在下方如实标注。
              </Text>
            </View>
          )}
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionLabel}>检查覆盖</Text>
          <View style={styles.coverageGrid}>
            {Object.entries(report.coverage).map(([key, value]) => (
              <View key={key} style={styles.coverageItem}>
                <Text style={styles.coverageLabel}>
                  {COVERAGE_LABELS[key] || key}
                </Text>
                <Text style={styles.coverageValue}>{coverageText(value)}</Text>
              </View>
            ))}
          </View>
          <View style={styles.dueRow}>
            <Text style={styles.dueLabel}>下次复检</Text>
            <Text style={styles.dueValue}>
              {formatDateTime(report.recheck_due_at)}
            </Text>
          </View>
        </View>

        {report.policy_sources.length ? (
          <View style={styles.card}>
            <Text style={styles.sectionLabel}>平台政策依据</Text>
            {report.policy_sources.map((source, index) => (
              <Pressable
                key={source.id}
                accessibilityRole="link"
                accessibilityLabel={`打开政策来源 ${source.title}`}
                onPress={() => void Linking.openURL(source.source_url)}
                style={({ pressed }) => [
                  styles.policyRow,
                  index > 0 && styles.findingBorder,
                  pressed && styles.pressed,
                ]}
              >
                <View style={styles.policyCopy}>
                  <Text style={styles.policyTitle}>{source.title}</Text>
                  <Text style={styles.policyMeta}>
                    {source.platform} · {source.market} · {source.version}
                  </Text>
                </View>
                <ExternalLink color={colors.faint} size={16} strokeWidth={1.8} />
              </Pressable>
            ))}
          </View>
        ) : null}

        {report.reviews.length ? (
          <View style={styles.card}>
            <Text style={styles.sectionLabel}>人工复核记录</Text>
            {report.reviews.map((review, index) => (
              <View
                key={review.id}
                style={[styles.reviewRow, index > 0 && styles.findingBorder]}
              >
                <Text style={styles.reviewDecision}>
                  {review.decision === "approve" ? "确认通过" : "要求整改"}
                </Text>
                <Text style={styles.reviewNote}>{review.note}</Text>
                <Text style={styles.reviewTime}>
                  {formatDateTime(review.created_at)}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        <Text style={styles.footer}>
          报告规则版本 {report.ruleset_version}。人工复核、整改编辑和立即复检在 Web 合规工作台完成。
        </Text>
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
  hero: {
    padding: 18,
    alignItems: "center",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.cardBorder,
    borderRadius: radii.large,
    backgroundColor: colors.card,
  },
  heroMark: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 24,
  },
  heroTitle: {
    marginTop: 4,
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: typeScale.pageTitle,
    lineHeight: 29,
    textAlign: "center",
  },
  heroPlatform: {
    marginTop: 12,
    color: colors.mutedStrong,
    fontFamily: fonts.semibold,
    fontSize: typeScale.caption,
    lineHeight: 18,
    textAlign: "center",
  },
  heroBadges: {
    marginTop: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  statusBadge: {
    minHeight: 28,
    paddingHorizontal: 10,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
  },
  statusText: {
    fontFamily: fonts.semibold,
    fontSize: typeScale.caption,
  },
  neutralBadge: {
    minHeight: 28,
    paddingHorizontal: 10,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
  },
  neutralBadgeText: {
    color: colors.mutedStrong,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
  },
  heroMeta: {
    marginTop: 12,
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
    lineHeight: 19,
    textAlign: "center",
  },
  alert: {
    marginTop: 12,
    padding: 14,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.dangerLine,
    borderRadius: radii.medium,
    backgroundColor: colors.dangerSoft,
  },
  alertText: {
    flex: 1,
    color: colors.danger,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
    lineHeight: 19,
  },
  card: {
    marginTop: 12,
    padding: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.cardBorder,
    borderRadius: radii.large,
    backgroundColor: colors.card,
  },
  sectionLabel: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 15,
    lineHeight: 21,
  },
  finding: {
    paddingTop: 14,
  },
  findingBorder: {
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  findingHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  findingTitle: {
    flex: 1,
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: typeScale.body,
    lineHeight: 22,
  },
  findingMeta: {
    marginTop: 6,
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
    lineHeight: 18,
  },
  findingDetail: {
    marginTop: 8,
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.meta,
    lineHeight: 21,
  },
  remediation: {
    marginTop: 8,
    color: colors.inkSoft,
    fontFamily: fonts.medium,
    fontSize: typeScale.meta,
    lineHeight: 21,
  },
  clearState: {
    paddingTop: 18,
    alignItems: "center",
  },
  clearTitle: {
    marginTop: 10,
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: typeScale.body,
  },
  clearText: {
    marginTop: 6,
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
    lineHeight: 19,
    textAlign: "center",
  },
  coverageGrid: {
    marginTop: 12,
    flexDirection: "row",
    flexWrap: "wrap",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
  coverageItem: {
    width: "50%",
    minHeight: 58,
    padding: 10,
    justifyContent: "center",
    gap: 4,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
  coverageLabel: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
  },
  coverageValue: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: typeScale.caption,
  },
  dueRow: {
    marginTop: 14,
    paddingTop: 12,
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  dueLabel: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
  },
  dueValue: {
    color: colors.inkSoft,
    fontFamily: fonts.semibold,
    fontSize: typeScale.caption,
  },
  policyRow: {
    minHeight: 52,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  pressed: {
    opacity: 0.55,
  },
  policyCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  policyTitle: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: typeScale.meta,
    lineHeight: 19,
  },
  policyMeta: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
  },
  reviewRow: {
    paddingTop: 12,
  },
  reviewDecision: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: typeScale.meta,
  },
  reviewNote: {
    marginTop: 5,
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.meta,
    lineHeight: 21,
  },
  reviewTime: {
    marginTop: 5,
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
  },
  footer: {
    marginTop: 16,
    paddingHorizontal: 6,
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
    lineHeight: 19,
    textAlign: "center",
  },
});
