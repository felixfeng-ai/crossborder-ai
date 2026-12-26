import { useQueryClient } from "@tanstack/react-query";
import { Redirect, router } from "expo-router";
import { Check, Lock, ShieldAlert } from "lucide-react-native";
import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextStyle,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError, deleteAccount, PREVIEW_MODE } from "@/api/client";
import { ModalScreenHeader } from "@/components/ModalScreenHeader";
import { colors, fonts, radii, type as typeScale } from "@/design/tokens";
import { clearUserRuntimeState } from "@/features/auth/session-scope";
import { clearOfflineCache } from "@/storage/offlineCache";
import { useAgentComposerStore } from "@/stores/agentComposer";
import { useAuthStore } from "@/stores/auth";
import { useWorkspaceStore } from "@/stores/workspace";

const webInputStyle =
  Platform.OS === "web"
    ? ({ outlineStyle: "none" } as unknown as TextStyle)
    : undefined;

export default function DeleteAccountScreen() {
  const queryClient = useQueryClient();
  const token = useAuthStore((state) => state.token);
  const logout = useAuthStore((state) => state.logout);
  const clearWorkspace = useWorkspaceStore((state) => state.clear);
  const resetComposer = useAgentComposerStore((state) => state.reset);
  const [password, setPassword] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const effectiveToken = PREVIEW_MODE ? "preview" : token;
  if (!effectiveToken) return <Redirect href="/sign-in" />;

  const submit = async () => {
    if (pending || !password || !confirmed) return;
    setPending(true);
    setError("");
    try {
      if (!PREVIEW_MODE) {
        await deleteAccount(token!, password);
      }
      await clearUserRuntimeState({
        cancelQueries: () => queryClient.cancelQueries(),
        clearQueries: () => queryClient.clear(),
        clearWorkspace,
        resetComposer,
        clearOfflineCache,
      }).catch(() => undefined);
      await logout().catch(() => undefined);
      router.replace("/sign-in");
    } catch (reason) {
      setError(
        reason instanceof ApiError
          ? reason.message
          : "注销失败，账号未发生变更",
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["left", "right", "bottom"]}>
      <ModalScreenHeader title="注销账号" onBack={() => router.back()} />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.title}>确认注销这个账号？</Text>
          <View style={styles.warning}>
            <ShieldAlert color={colors.danger} size={19} strokeWidth={1.8} />
            <Text style={styles.warningText}>
              注销后无法登录。店铺授权、设备推送、登录会话和本地缓存会停用；工作区业务数据按平台留存与合规策略处理。
            </Text>
          </View>
          <View style={styles.field}>
            <Lock color={colors.muted} size={18} strokeWidth={1.7} />
            <TextInput
              accessibilityLabel="输入当前密码"
              autoCapitalize="none"
              autoComplete="current-password"
              onChangeText={(value) => {
                setPassword(value);
                setError("");
              }}
              placeholder="输入当前密码"
              placeholderTextColor={colors.muted}
              secureTextEntry
              style={[styles.input, webInputStyle]}
              value={password}
            />
          </View>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityLabel="我已了解并同意注销账号"
            accessibilityState={{ checked: confirmed }}
            onPress={() => setConfirmed((current) => !current)}
            style={styles.checkRow}
          >
            <View
              style={[
                styles.checkbox,
                confirmed && styles.checkboxChecked,
              ]}
            >
              {confirmed && (
                <Check color={colors.white} size={13} strokeWidth={2.4} />
              )}
            </View>
            <Text style={styles.checkText}>我已了解并同意注销账号</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="确认注销账号"
            disabled={pending || !password || !confirmed}
            onPress={() => void submit()}
            style={({ pressed }) => [
              styles.dangerButton,
              (pending || !password || !confirmed) &&
                styles.dangerButtonDisabled,
              pressed && styles.pressed,
            ]}
          >
            {pending ? (
              <ActivityIndicator color={colors.white} size="small" />
            ) : (
              <Text style={styles.dangerButtonText}>确认注销账号</Text>
            )}
          </Pressable>
          {!!error && (
            <Text accessibilityLiveRegion="polite" style={styles.error}>
              {error}
            </Text>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  content: { paddingHorizontal: 24, paddingTop: 22, paddingBottom: 48 },
  title: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 25,
    lineHeight: 33,
  },
  warning: {
    marginTop: 16,
    padding: 16,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    borderRadius: radii.medium,
    backgroundColor: colors.dangerSoft,
  },
  warningText: {
    flex: 1,
    color: colors.danger,
    fontFamily: fonts.regular,
    fontSize: typeScale.meta,
    lineHeight: 21,
  },
  field: {
    height: 54,
    marginTop: 20,
    paddingLeft: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radii.medium,
    backgroundColor: colors.white,
  },
  input: {
    height: "100%",
    flex: 1,
    paddingVertical: 0,
    color: colors.ink,
    fontFamily: fonts.regular,
    fontSize: 15,
  },
  checkRow: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  checkbox: {
    width: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: 6,
    backgroundColor: colors.white,
  },
  checkboxChecked: {
    borderColor: colors.ink,
    backgroundColor: colors.ink,
  },
  checkText: {
    flex: 1,
    color: colors.ink,
    fontFamily: fonts.medium,
    fontSize: typeScale.meta,
    lineHeight: 20,
  },
  dangerButton: {
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.medium,
    backgroundColor: colors.danger,
  },
  dangerButtonDisabled: { opacity: 0.38 },
  dangerButtonText: {
    color: colors.white,
    fontFamily: fonts.semibold,
    fontSize: 16,
  },
  pressed: { opacity: 0.72 },
  error: {
    marginTop: 12,
    color: colors.danger,
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
  },
});
