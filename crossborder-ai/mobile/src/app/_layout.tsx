import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useFonts } from "expo-font";
import { Stack, type ErrorBoundaryProps } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { BrandBootScreen } from "@/components/BrandBootScreen";
import { AppUpdateGate } from "@/components/AppUpdateGate";
import { fontsToLoad } from "@/design/assets";
import { isStartupReady } from "@/design/startup-state";
import { colors, fonts } from "@/design/tokens";
import { OfflineBanner } from "@/components/OfflineBanner";
import { WorkspaceEventBridge } from "@/components/WorkspaceEventBridge";
import { useNetworkStatus } from "@/features/connectivity/useNetworkStatus";
import { LEGAL_CENTER_PATH } from "@/features/legal/documents";
import { NotificationBridge } from "@/notifications/NotificationBridge";
import { reportClientEvent } from "@/features/observability/client-events";
import { useAuthStore } from "@/stores/auth";
import { useWorkspaceStore } from "@/stores/workspace";

if (Platform.OS !== "web") {
  // 原生启动图保持到字体和本地状态准备完成，避免露出中间空白页。
  void SplashScreen.preventAutoHideAsync().catch(() => undefined);
  SplashScreen.setOptions({ duration: 180, fade: true });
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 2,
      refetchOnWindowFocus: false,
    },
    mutations: {
      retry: 0,
    },
  },
});

export default function RootLayout() {
  const hydrateAuth = useAuthStore((state) => state.hydrate);
  const hydrateWorkspace = useWorkspaceStore((state) => state.hydrate);
  const [coreHydrated, setCoreHydrated] = useState(false);
  const [fontsLoaded, fontError] = useFonts(fontsToLoad);
  const { online, recheck } = useNetworkStatus();

  useEffect(() => {
    let mounted = true;
    void Promise.allSettled([hydrateAuth(), hydrateWorkspace()]).finally(() => {
      if (mounted) setCoreHydrated(true);
    });

    return () => {
      mounted = false;
    };
  }, [hydrateAuth, hydrateWorkspace]);

  const startupReady = isStartupReady({
    fontsLoaded,
    fontFailed: Boolean(fontError),
    coreHydrated,
  });

  useEffect(() => {
    if (startupReady && Platform.OS !== "web") {
      void SplashScreen.hideAsync().catch(() => undefined);
    }
  }, [startupReady]);

  if (!startupReady) return <BrandBootScreen />;

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <WorkspaceEventBridge />
          <NotificationBridge />
          <AppUpdateGate />
          <StatusBar style="dark" />
          <View style={[styles.shell, Platform.OS === "web" && styles.webShell]}>
            <OfflineBanner visible={!online} onRetry={recheck} />
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: colors.background },
                animation: "slide_from_right",
              }}
            >
              <Stack.Screen name="index" />
              <Stack.Screen name="sign-in" />
              <Stack.Screen name="forgot-password" />
              <Stack.Screen name="task/[workItemId]" />
              <Stack.Screen name="t/[taskId]" />
              <Stack.Screen name="agent/[turnId]" />
              <Stack.Screen
                name="functions"
                options={{
                  presentation: "modal",
                  animation: "slide_from_bottom",
                }}
              />
              <Stack.Screen name="plan" />
              <Stack.Screen name="validations" />
              <Stack.Screen name="validation/[experimentId]" />
              <Stack.Screen name="advertising" />
              <Stack.Screen name="compliance" />
              <Stack.Screen name="compliance/[reportId]" />
              <Stack.Screen
                name="releases/[version]"
                options={{ animation: "slide_from_right" }}
              />
              <Stack.Screen
                name="activity"
                options={{
                  presentation: "modal",
                  animation: "slide_from_bottom",
                }}
              />
              <Stack.Screen
                name="notification-settings"
                options={{
                  presentation: "modal",
                  animation: "slide_from_bottom",
                }}
              />
              <Stack.Screen name="stores" />
              <Stack.Screen
                name={LEGAL_CENTER_PATH}
                options={{
                  presentation: "modal",
                  animation: "slide_from_bottom",
                }}
              />
              <Stack.Screen
                name="legal/[slug]"
                options={{ animation: "slide_from_right" }}
              />
              <Stack.Screen
                name="account"
                options={{
                  presentation: "modal",
                  animation: "slide_from_bottom",
                }}
              />
              <Stack.Screen
                name="change-password"
                options={{ animation: "slide_from_right" }}
              />
              <Stack.Screen
                name="delete-account"
                options={{ animation: "slide_from_right" }}
              />
            </Stack>
          </View>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => {
    reportClientEvent("client_error", "white_screen", 1, "/error");
  }, [error]);
  return (
    <View style={styles.errorScreen}>
      <Text style={styles.errorTitle}>页面暂时无法显示</Text>
      <Text style={styles.errorCopy}>
        当前数据不会丢失，请重新载入这一页。
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="重新载入"
        onPress={() => void retry()}
        style={styles.errorButton}
      >
        <Text style={styles.errorButtonText}>重新载入</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  shell: {
    flex: 1,
    width: "100%",
  },
  webShell: {
    maxWidth: 390,
    alignSelf: "center",
    overflow: "hidden",
  },
  errorScreen: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    backgroundColor: colors.background,
  },
  errorTitle: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 22,
    lineHeight: 30,
  },
  errorCopy: {
    marginTop: 8,
    color: colors.muted,
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 22,
    textAlign: "center",
  },
  errorButton: {
    minWidth: 132,
    minHeight: 48,
    marginTop: 24,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: colors.ink,
  },
  errorButtonText: {
    color: colors.white,
    fontFamily: fonts.semibold,
    fontSize: 15,
  },
});
