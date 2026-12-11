import { router } from "expo-router";
import { ChevronRight, Megaphone } from "lucide-react-native";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { PREVIEW_MODE } from "@/api/client";
import {
  useBootstrapQuery,
  useMarketingCampaignsQuery,
} from "@/api/queries";
import { ModalScreenHeader } from "@/components/ModalScreenHeader";
import { QueryErrorState } from "@/components/QueryErrorState";
import { colors, fonts, radii } from "@/design/tokens";
import { useAgentComposerStore } from "@/stores/agentComposer";
import { useAuthStore } from "@/stores/auth";
import { useWorkspaceStore } from "@/stores/workspace";

const CAMPAIGN_PROMPT = "为这个营销活动生成三条短视频文案";

export default function CampaignsScreen() {
  const token = useAuthStore((state) => state.token);
  const storedWorkspaceId = useWorkspaceStore(
    (state) => state.activeWorkspaceId,
  );
  const requestDraft = useAgentComposerStore((state) => state.requestDraft);
  const effectiveToken = PREVIEW_MODE ? "preview" : token;
  const bootstrap = useBootstrapQuery(effectiveToken);
  const workspaceId =
    storedWorkspaceId ?? bootstrap.data?.workspaces[0]?.id ?? null;
  const campaigns = useMarketingCampaignsQuery(
    effectiveToken,
    workspaceId,
  );

  const selectCampaign = (campaign: {
    id: string;
    title: string;
  }) => {
    requestDraft(
      CAMPAIGN_PROMPT,
      campaign.id,
      campaign.title,
      workspaceId ?? undefined,
    );
    // 从「全部功能」进入时直接回到 Agent 首页，避免把选择结果留在二级页。
    router.replace("/");
  };

  return (
    <SafeAreaView style={styles.safe} edges={["left", "right", "bottom"]}>
      <ModalScreenHeader title="营销活动" onBack={() => router.back()} />

      {campaigns.isLoading ? (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.ink} />
        </View>
      ) : campaigns.isError ? (
        <QueryErrorState
          error={campaigns.error}
          title="营销活动暂时无法同步"
          description="网络恢复后可以继续选择。"
          onRetry={() => void campaigns.refetch()}
        />
      ) : campaigns.data?.length ? (
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.list}>
            {campaigns.data.map((campaign, index) => (
              <Pressable
                key={campaign.id}
                accessibilityRole="button"
                accessibilityLabel={`选择营销活动 ${campaign.title}`}
                onPress={() => selectCampaign(campaign)}
                style={({ pressed }) => [
                  styles.row,
                  index > 0 && styles.rowDivider,
                  pressed && styles.rowPressed,
                ]}
              >
                <View style={styles.icon}>
                  <Megaphone
                    color={colors.inkSoft}
                    size={18}
                    strokeWidth={1.7}
                  />
                </View>
                <View style={styles.copy}>
                  <Text style={styles.title} numberOfLines={2}>
                    {campaign.title}
                  </Text>
                  <Text style={styles.meta} numberOfLines={1}>
                    {campaign.platform.toUpperCase()} · {campaign.market} ·{" "}
                    {campaign.language.toUpperCase()}
                  </Text>
                </View>
                <ChevronRight
                  color={colors.faint}
                  size={17}
                  strokeWidth={1.8}
                />
              </Pressable>
            ))}
          </View>
        </ScrollView>
      ) : (
        <View style={styles.empty}>
          <View style={styles.emptyMark}>
            <Megaphone
              color={colors.mutedStrong}
              size={22}
              strokeWidth={1.6}
            />
          </View>
          <Text style={styles.emptyTitle}>还没有营销活动</Text>
          <Text style={styles.emptyText}>
            在 Web 营销工作台创建活动后，可以在这里继续交给小 Veya。
          </Text>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  loading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 40,
  },
  list: {
    overflow: "hidden",
    borderRadius: radii.large,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.cardBorder,
    backgroundColor: colors.white,
  },
  row: {
    minHeight: 78,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  rowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  rowPressed: {
    backgroundColor: colors.surfaceQuiet,
  },
  icon: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 17,
    backgroundColor: colors.surface,
  },
  copy: {
    minWidth: 0,
    flex: 1,
  },
  title: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 16,
    lineHeight: 22,
  },
  meta: {
    marginTop: 4,
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: 11,
    lineHeight: 16,
  },
  empty: {
    flex: 1,
    paddingHorizontal: 44,
    alignItems: "center",
    justifyContent: "center",
    transform: [{ translateY: -36 }],
  },
  emptyMark: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 24,
    backgroundColor: colors.surface,
  },
  emptyTitle: {
    marginTop: 16,
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 18,
    lineHeight: 24,
  },
  emptyText: {
    marginTop: 7,
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: 13,
    lineHeight: 21,
    textAlign: "center",
  },
});
