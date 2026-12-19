import { Image } from "expo-image";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { API_BASE_URL } from "@/api/client";
import { colors } from "@/design/tokens";

type Props = {
  size?: number;
  uri?: string | null;
  headers?: Record<string, string>;
};

function resolveAvatarUrl(uri: string) {
  if (/^https?:\/\//i.test(uri)) return uri;
  return `${API_BASE_URL}${uri.startsWith("/") ? "" : "/"}${uri}`;
}

export function AgentAvatar({
  size = 38,
  uri,
  headers,
}: Props) {
  const [failedUri, setFailedUri] = useState<string | null>(null);

  return (
    <View
      style={[
        styles.frame,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
        },
      ]}
    >
      {uri && failedUri !== uri ? (
        <Image
          accessibilityLabel="用户头像"
          contentFit="cover"
          onError={() => setFailedUri(uri)}
          source={{
            uri: resolveAvatarUrl(uri),
            headers,
          }}
          style={StyleSheet.absoluteFill}
          transition={120}
        />
      ) : (
        <View
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          style={StyleSheet.absoluteFill}
        >
          <Svg
            focusable={false}
            height={size}
            viewBox="0 0 256 256"
            width={size}
          >
            {/* 方案 A「白瓷灵伴」：与 Web 共用同一个实心机器人标识。 */}
            <Path
              d="M132 42C132 39.7909 130.209 38 128 38C125.791 38 124 39.7909 124 42V64C124 66.2091 125.791 68 128 68C130.209 68 132 66.2091 132 64V42Z"
              fill={colors.gray}
            />
            <Path
              d="M128 16C130 16 131 25 135 29C139 33 148 34 148 36C148 38 139 39 135 43C131 47 130 56 128 56C126 56 125 47 121 43C117 39 108 38 108 36C108 34 117 33 121 29C125 25 126 16 128 16Z"
              fill={colors.brandStar}
            />
            <Path
              d="M39 116H37C30.3726 116 25 121.373 25 128V153C25 159.627 30.3726 165 37 165H39C45.6274 165 51 159.627 51 153V128C51 121.373 45.6274 116 39 116Z"
              fill={colors.gray}
            />
            <Path
              d="M40 123.5C40 119.358 36.6421 116 32.5 116C28.3579 116 25 119.358 25 123.5V150.5C25 154.642 28.3579 158 32.5 158C36.6421 158 40 154.642 40 150.5V123.5Z"
              fill={colors.robotShell}
            />
            <Path
              d="M219 116H217C210.373 116 205 121.373 205 128V153C205 159.627 210.373 165 217 165H219C225.627 165 231 159.627 231 153V128C231 121.373 225.627 116 219 116Z"
              fill={colors.gray}
            />
            <Path
              d="M231 123.5C231 119.358 227.642 116 223.5 116C219.358 116 216 119.358 216 123.5V150.5C216 154.642 219.358 158 223.5 158C227.642 158 231 154.642 231 150.5V123.5Z"
              fill={colors.robotShell}
            />
            <Path
              d="M128 59C161 59 185 59 201 75C217 91 217 114 217 140C217 170 217 192 201 208C185 224 161 224 128 224C95 224 71 224 55 208C39 192 39 170 39 140C39 114 39 91 55 75C71 59 95 59 128 59Z"
              fill={colors.gray}
            />
            <Path
              d="M128 59C161 59 185 59 201 75C216 90 217 113 217 139C217 165 215 186 200 200C184 215 160 216 128 216C96 216 72 215 56 200C41 186 39 165 39 139C39 113 40 90 55 75C71 59 95 59 128 59Z"
              fill={colors.robotShell}
            />
            <Path
              d="M128 86C150 86 171 86 184 97C197 108 197 123 197 140C197 157 195 170 184 180C172 191 151 193 128 193C105 193 84 191 72 180C61 170 59 157 59 140C59 123 59 108 72 97C85 86 106 86 128 86Z"
              fill={colors.black}
            />
            <Path
              d="M101 118H92C86.4772 118 82 122.477 82 128V139C82 144.523 86.4772 149 92 149H101C106.523 149 111 144.523 111 139V128C111 122.477 106.523 118 101 118Z"
              fill={colors.brandStar}
            />
            <Path
              d="M164 118H155C149.477 118 145 122.477 145 128V139C145 144.523 149.477 149 155 149H164C169.523 149 174 144.523 174 139V128C174 122.477 169.523 118 164 118Z"
              fill={colors.brandStar}
            />
          </Svg>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    overflow: "hidden",
    backgroundColor: "transparent",
  },
});
