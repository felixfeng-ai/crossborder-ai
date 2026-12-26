import {
  Activity,
  Box,
  Check,
  ChevronRight,
  MessageSquareText,
  Tag,
} from "lucide-react-native";
import {
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ImageSourcePropType,
} from "react-native";

import { API_BASE_URL } from "@/api/client";
import { colors, fonts } from "@/design/tokens";
import { buildQuietTaskRowCopy } from "@/features/activity/task-row-copy";
import { thumbnailsOf } from "@/features/commerce/labels";
import { PREVIEW_THUMBNAIL_DATA_URIS } from "@/features/commerce/preview-thumbnail-data";

type Props = {
  title: string;
  detail: string;
  onPress: () => void;
  last?: boolean;
  kind?: string;
  occurredAt?: string;
  thumbnails?: string[];
};

function thumbnailSource(uri: string): ImageSourcePropType {
  // Preview 数据沿用 Web 的 public 路径；data URI 可直接在原生与 Web 渲染。
  const previewData = PREVIEW_THUMBNAIL_DATA_URIS[uri];
  if (previewData) return { uri: previewData };
  if (/^https?:\/\//i.test(uri)) return { uri };
  // 生产后端正常返回绝对地址；兼容后续可能出现的 API 同源媒体路径。
  return {
    uri: `${API_BASE_URL}${uri.startsWith("/") ? "" : "/"}${uri}`,
  };
}

/**
 * 图标只按「业务对象」分类，不按优先级分类：
 * 评价是对话气泡（带两条线，和设计稿同款）、Listing 是吊牌、库存和订单是立方体箱子、Agent 动作是勾。
 * 同类对象在任何页面都用同一个图标，用户靠形状就能认出这是什么。
 */
function TaskIcon({ kind }: { kind?: string }) {
  const iconProps = {
    color: colors.mutedStrong,
    size: 17,
    strokeWidth: 1.7,
  };
  if (kind === "customer_reply") return <MessageSquareText {...iconProps} />;
  if (kind === "listing_action") return <Tag {...iconProps} />;
  if (kind === "inventory_update" || kind === "inventory_action") {
    return <Box {...iconProps} />;
  }
  if (kind === "agent_action") return <Check {...iconProps} />;
  if (kind === "order_exception") return <Box {...iconProps} />;
  return <Activity {...iconProps} />;
}

export function QuietTaskRow({
  title,
  detail,
  onPress,
  last,
  kind,
  occurredAt,
  thumbnails,
}: Props) {
  const shots = thumbnailsOf(thumbnails);
  // 带缩略图的行把宽度让给商品图，可见摘要不拼相对时间，避免截成「· 1…」；
  // 无障碍标签仍保留完整时间，屏幕阅读用户不会丢信息。
  const { detailText } = buildQuietTaskRowCopy(detail, occurredAt);
  const { detailText: visibleDetail } = buildQuietTaskRowCopy(
    detail,
    occurredAt,
    undefined,
    shots.length === 0,
  );

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}，${detailText}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        !last && styles.divider,
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.iconWell}>
        <TaskIcon kind={kind} />
      </View>
      <View style={styles.copy}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.detail} numberOfLines={1}>
          {visibleDetail}
        </Text>
      </View>
      {shots.length > 0 ? (
        <View style={styles.thumbs}>
          {shots.map((uri, index) => (
            <Image
              key={uri}
              source={thumbnailSource(uri)}
              style={[styles.thumb, index > 0 && styles.thumbOverlap]}
            />
          ))}
        </View>
      ) : null}
      <ChevronRight color={colors.faint} size={15} strokeWidth={2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 64,
    paddingVertical: 9,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  divider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.cardBorder,
  },
  pressed: {
    opacity: 0.55,
  },
  /**
   * 圆形描边容器只用来「框住」线性图标，不填色。
   * 填充色图标底会和状态抢注意力，这是设计稿里唯一的圆形元素。
   */
  iconWell: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 17,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.cardBorder,
    backgroundColor: colors.card,
  },
  copy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  title: {
    color: colors.ink,
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 21,
  },
  detail: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 18,
    fontVariant: ["tabular-nums"],
  },
  // 三张图轻微咬合，白色描边当分隔线，比留空隙更紧凑也更像商品串。
  thumbs: {
    flexDirection: "row",
    alignItems: "center",
  },
  thumb: {
    width: 38,
    height: 38,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: colors.card,
    backgroundColor: colors.graySoft,
  },
  thumbOverlap: {
    marginLeft: -8,
  },
});
