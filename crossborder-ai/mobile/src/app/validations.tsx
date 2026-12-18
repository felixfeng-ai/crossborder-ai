import { router, type Href } from "expo-router";
import { ChevronRight, FlaskConical } from "lucide-react-native";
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
import { useBootstrapQuery, useValidationsQuery } from "@/api/queries";
import type { ValidationSummary } from "@/api/types";
import { ModalScreenHeader } from "@/components/ModalScreenHeader";
import { OfflineReadNotice } from "@/components/OfflineReadNotice";
import { PageLoader } from "@/components/PageLoader";
import { QueryErrorState } from "@/components/QueryErrorState";
import { colors, fonts, radii, type as typeScale } from "@/design/tokens";
import {
  decisionLabel,
  evidenceTargetLabel,
  formatMoney,
  validationStatusLabel,
} from "@/features/validations/presentation";
import { useAuthStore } from "@/stores/auth";
import { useWorkspaceStore } from "@/stores/workspace";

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

function ValidationCard({
  item,
  onPress,
}: {
  item: ValidationSummary;
  onPress: () => void;
}) {
  const tone = statusTone(item.status);
  const hasDecision = Boolean(item.latest_decision);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`查看出海验证 ${item.product_name}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        pressed && styles.cardPressed,
      ]}
    >
      <View style={styles.cardTop}>
        <View style={styles.productRow}>
          <View style={styles.mark}>
            <FlaskConical
              color={colors.mutedStrong}
              size={17}
              strokeWidth={1.7}
            />
          </View>
          <View style={styles.productCopy}>
            <Text style={styles.productName} numberOfLines={2}>
              {item.product_name}
            </Text>
            <Text style={styles.meta} numberOfLines={1}>
              {item.market} · {evidenceTargetLabel(item.evidence_target)} ·{" "}
              {formatMoney(item.test_budget, item.test_budget_currency)}
            </Text>
          </View>
        </View>
        <ChevronRight color={colors.faint} size={17} strokeWidth={1.8} />
      </View>

      <View style={styles.statusRow}>
        <View style={[styles.statusBadge, { backgroundColor: tone.backgroundColor }]}>
          <Text style={[styles.statusText, { color: tone.color }]}>
            {validationStatusLabel(item.status)}
          </Text>
        </View>
        <Text style={styles.pageStatus}>
          {item.landing_page_status === "published"
            ? "验证页已发布"
            : item.landing_page_status
              ? "验证页待发布"
              : "未生成验证页"}
        </Text>
      </View>

      <View style={styles.decisionBox}>
        <Text style={styles.decisionLabel}>当前结论</Text>
        <Text style={styles.decisionTitle}>
          {decisionLabel(item.latest_decision)}
        </Text>
        <Text style={styles.decisionText} numberOfLines={2}>
          {hasDecision
            ? item.latest_decision_rationale
            : "还没有决策快照，进入详情后可按当前证据生成。"}
        </Text>
      </View>
    </Pressable>
  );
}

export default function ValidationsScreen() {
  const token = useAuthStore((state) => state.token);
  const storedWorkspaceId = useWorkspaceStore(
    (state) => state.activeWorkspaceId,
  );
  const effectiveToken = PREVIEW_MODE ? "preview" : token;
  const bootstrap = useBootstrapQuery(effectiveToken);
  const workspaceId =
    storedWorkspaceId ?? bootstrap.data?.workspaces[0]?.id ?? null;
  const validations = useValidationsQuery(effectiveToken, workspaceId);
  const result = validations.data;
  const items = result?.value.items ?? [];

  if (
    bootstrap.isLoading ||
    (validations.isLoading && !result)
  ) {
    return <PageLoader />;
  }

  if (validations.isError && !result) {
    return (
      <SafeAreaView style={styles.safe} edges={["left", "right", "bottom"]}>
        <ModalScreenHeader title="出海验证" onBack={() => router.back()} />
        <QueryErrorState
          error={validations.error}
          title="出海验证暂时无法同步"
          description="网络恢复后可以继续查看证据与结论。"
          onRetry={() => void validations.refetch()}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["left", "right", "bottom"]}>
      <ModalScreenHeader title="出海验证" onBack={() => router.back()} />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={validations.isRefetching}
            onRefresh={() => void validations.refetch()}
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
              手机查看证据进度、预算消耗和最新结论。实验编辑与验证页配置保留在 Web 工作台。
            </Text>
            {items.map((item) => (
              <ValidationCard
                key={item.id}
                item={item}
                onPress={() =>
                  router.push(
                    {
                      pathname: "/validation/[experimentId]",
                      params: { experimentId: item.id },
                    } as unknown as Href,
                  )
                }
              />
            ))}
          </>
        ) : (
          <View style={styles.empty}>
            <View style={styles.emptyMark}>
              <FlaskConical
                color={colors.mutedStrong}
                size={22}
                strokeWidth={1.6}
              />
            </View>
            <Text style={styles.emptyTitle}>还没有出海验证</Text>
            <Text style={styles.emptyText}>
              在 Web 工作台创建并启动验证实验后，手机端会同步证据、预算和结论。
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
  productRow: {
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
  productCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  productName: {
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
  pageStatus: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
  },
  decisionBox: {
    marginTop: 14,
    paddingTop: 12,
    gap: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  decisionLabel: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
  },
  decisionTitle: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 15,
    lineHeight: 21,
  },
  decisionText: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
    lineHeight: 18,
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
