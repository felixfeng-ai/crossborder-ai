import Constants from "expo-constants";
import * as Updates from "expo-updates";
import { useEffect, useRef } from "react";
import {
  Alert,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useMobileAppConfigQuery } from "@/api/queries";
import { VeyaShipWordmark } from "@/components/VeyaShipWordmark";
import { colors, fonts, radii, type as typeScale } from "@/design/tokens";
import { reportClientEvent } from "@/features/observability/client-events";
import { evaluateAppUpdate } from "@/features/updates/version";

/** 强制最低版本、建议更新和 OTA 检查集中在这里，不阻塞普通业务页面。 */
export function AppUpdateGate() {
  const config = useMobileAppConfigQuery();
  const currentVersion = Constants.expoConfig?.version ?? "1.0.0";
  const promptedVersion = useRef<string | null>(null);
  const evaluation = config.data
    ? evaluateAppUpdate(currentVersion, config.data)
    : null;

  useEffect(() => {
    reportClientEvent("app_lifecycle", "cold_start", 1, "/");
  }, []);

  useEffect(() => {
    if (
      evaluation?.status !== "recommended" ||
      promptedVersion.current === config.data?.recommended_version
    ) {
      return;
    }
    promptedVersion.current = config.data?.recommended_version ?? null;
    Alert.alert(evaluation.title, evaluation.message, [
      { text: "稍后", style: "cancel" },
      {
        text: "前往更新",
        onPress: () => void Linking.openURL(evaluation.downloadUrl),
      },
    ]);
  }, [config.data?.recommended_version, evaluation]);

  useEffect(() => {
    if (Platform.OS === "web" || !Updates.isEnabled) return;
    let mounted = true;
    const check = async () => {
      try {
        const checked = await Updates.checkForUpdateAsync();
        if (!mounted || !checked.isAvailable) return;
        await Updates.fetchUpdateAsync();
        if (!mounted) return;
        Alert.alert(
          "更新已准备好",
          "重启 App 后生效；当前任务和输入不会丢失。",
          [
            { text: "稍后", style: "cancel" },
            {
              text: "立即重启",
              onPress: () => void Updates.reloadAsync(),
            },
          ],
        );
      } catch {
        reportClientEvent("client_error", "ota_error", 1, "/updates");
      }
    };
    void check();
    return () => {
      mounted = false;
    };
  }, []);

  if (evaluation?.status !== "force") return null;
  return (
    <SafeAreaView style={styles.overlay} edges={["top", "bottom"]}>
      <View style={styles.brand}>
        <VeyaShipWordmark width={128} />
      </View>
      <View style={styles.content}>
        <Text style={styles.title}>{evaluation.title}</Text>
        <Text style={styles.message}>{evaluation.message}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="前往下载更新"
          onPress={() => void Linking.openURL(evaluation.downloadUrl)}
          style={({ pressed }) => [
            styles.button,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.buttonText}>前往下载更新</Text>
        </Pressable>
        <Text style={styles.version}>当前版本 {currentVersion}</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 100,
    paddingHorizontal: 24,
    backgroundColor: colors.background,
  },
  brand: {
    paddingTop: 20,
    alignItems: "center",
  },
  content: {
    flex: 1,
    justifyContent: "center",
    paddingBottom: 72,
  },
  title: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 28,
    lineHeight: 36,
    textAlign: "center",
  },
  message: {
    marginTop: 12,
    color: colors.mutedStrong,
    fontFamily: fonts.regular,
    fontSize: typeScale.body,
    lineHeight: 24,
    textAlign: "center",
  },
  button: {
    minHeight: 52,
    marginTop: 28,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.medium,
    backgroundColor: colors.ink,
  },
  buttonText: {
    color: colors.white,
    fontFamily: fonts.semibold,
    fontSize: 16,
  },
  pressed: { opacity: 0.72 },
  version: {
    marginTop: 14,
    color: colors.faint,
    fontFamily: fonts.inter,
    fontSize: typeScale.caption,
    textAlign: "center",
  },
});
