import { Redirect, router, useLocalSearchParams } from "expo-router";
import { Dot } from "lucide-react-native";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { PREVIEW_MODE } from "@/api/client";
import { useReleaseQuery } from "@/api/queries";
import { ModalScreenHeader } from "@/components/ModalScreenHeader";
import { QueryErrorState } from "@/components/QueryErrorState";
import { colors, fonts, type as typeScale } from "@/design/tokens";
import { resolveQueryState } from "@/features/query-state/query-state";
import { useAuthStore } from "@/stores/auth";

function formatReleasedAt(value: string | undefined) {
  if (!value) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  return `${Number(match[1])}年${Number(match[2])}月${Number(match[3])}日`;
}

export default function ReleaseVersionScreen() {
  const params = useLocalSearchParams<{ version?: string }>();
  const version = String(params.version || "");
  const token = useAuthStore((state) => state.token);
  const effectiveToken = PREVIEW_MODE ? "preview" : token;
  const release = useReleaseQuery(effectiveToken, version);
  const queryState = resolveQueryState({
    isLoading: release.isLoading,
    isError: release.isError,
    hasData: Boolean(release.data),
  });

  if (!effectiveToken) return <Redirect href="/sign-in" />;
  if (queryState === "loading") {
    return (
      <SafeAreaView style={styles.safe} edges={["left", "right", "bottom"]}>
        <ModalScreenHeader title="版本更新" onBack={() => router.back()} />
        <View style={styles.loading}>
          <ActivityIndicator color={colors.ink} />
        </View>
      </SafeAreaView>
    );
  }
  if (queryState === "error" || !release.data) {
    return (
      <SafeAreaView style={styles.safe} edges={["left", "right", "bottom"]}>
        <ModalScreenHeader title="版本更新" onBack={() => router.back()} />
        <QueryErrorState
          error={release.error}
          title="版本公告暂时无法读取"
          onRetry={() => void release.refetch()}
        />
      </SafeAreaView>
    );
  }

  const detail = release.data;
  return (
    <SafeAreaView style={styles.safe} edges={["left", "right", "bottom"]}>
      <ModalScreenHeader title="版本更新" onBack={() => router.back()} />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.meta}>
          {detail.version} · {formatReleasedAt(detail.released_at)}
        </Text>
        <Text style={styles.title}>{detail.title}</Text>
        <Text style={styles.summary}>{detail.summary}</Text>

        {detail.sections.map((section) => (
          <View key={`${section.kind}-${section.title}`} style={styles.section}>
            <Text style={styles.sectionTitle}>{section.title}</Text>
            <View style={styles.rule} />
            {section.items.map((item, index) => (
              <View key={`${section.title}-${index}`} style={styles.item}>
                <View style={styles.dotWrap}>
                  <Dot color={colors.muted} size={18} strokeWidth={2} />
                </View>
                <Text style={styles.itemText}>{item}</Text>
              </View>
            ))}
          </View>
        ))}
      </ScrollView>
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
    paddingTop: 18,
    paddingBottom: 48,
  },
  meta: {
    color: colors.muted,
    fontFamily: fonts.inter,
    fontSize: typeScale.caption,
    lineHeight: 18,
  },
  title: {
    marginTop: 10,
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 26,
    lineHeight: 34,
  },
  summary: {
    marginTop: 12,
    color: colors.mutedStrong,
    fontFamily: fonts.regular,
    fontSize: typeScale.body,
    lineHeight: 24,
  },
  section: {
    marginTop: 28,
  },
  sectionTitle: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: typeScale.body,
    lineHeight: 22,
  },
  rule: {
    height: StyleSheet.hairlineWidth,
    marginTop: 10,
    backgroundColor: colors.line,
  },
  item: {
    minHeight: 44,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 4,
  },
  dotWrap: {
    width: 18,
    height: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  itemText: {
    flex: 1,
    color: colors.inkSoft,
    fontFamily: fonts.regular,
    fontSize: typeScale.body,
    lineHeight: 22,
  },
});
