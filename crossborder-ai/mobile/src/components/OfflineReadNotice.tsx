import { WifiOff } from "lucide-react-native";
import { StyleSheet, Text, View } from "react-native";

import { colors, fonts, radii, type as typeScale } from "@/design/tokens";

function formatCacheTime(value: string | null) {
  if (!value) return "最近一次同步";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "最近一次同步";
  return parsed.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function OfflineReadNotice({ cachedAt }: { cachedAt: string | null }) {
  return (
    <View style={styles.notice} accessibilityRole="text">
      <WifiOff color={colors.amberInk} size={15} strokeWidth={1.8} />
      <Text style={styles.text}>当前离线 · 显示 {formatCacheTime(cachedAt)} 的缓存</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  notice: {
    minHeight: 44,
    marginBottom: 12,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: colors.amberLine,
    borderRadius: radii.small,
    backgroundColor: colors.amber,
  },
  text: {
    flex: 1,
    color: colors.amberInk,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
    lineHeight: 18,
  },
});
