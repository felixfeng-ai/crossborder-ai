import { WifiOff } from "lucide-react-native";
import { StyleSheet, Text, View } from "react-native";

import { colors, fonts, radii, type as typeScale } from "@/design/tokens";

function formatCacheTime(value: string | null) {
  if (!value) return "最近一次同步";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "最近一次同步";
  // Hermes 在部分 Android 机型上会把 zh-CN 回退成英文 12 小时制，这里固定为
  // 与其余业务时间一致的 24 小时中文格式。
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const day = String(parsed.getDate()).padStart(2, "0");
  const hour = String(parsed.getHours()).padStart(2, "0");
  const minute = String(parsed.getMinutes()).padStart(2, "0");
  return `${month}-${day} ${hour}:${minute}`;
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
