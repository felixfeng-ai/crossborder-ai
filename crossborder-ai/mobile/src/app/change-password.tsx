import { Redirect, router } from "expo-router";
import { Check, Lock } from "lucide-react-native";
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

import { ApiError, changePassword, PREVIEW_MODE } from "@/api/client";
import { ModalScreenHeader } from "@/components/ModalScreenHeader";
import { colors, fonts, radii, type as typeScale } from "@/design/tokens";
import { useAuthStore } from "@/stores/auth";

const webInputStyle =
  Platform.OS === "web"
    ? ({ outlineStyle: "none" } as unknown as TextStyle)
    : undefined;

export default function ChangePasswordScreen() {
  const token = useAuthStore((state) => state.token);
  const setSession = useAuthStore((state) => state.setSession);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  const effectiveToken = PREVIEW_MODE ? "preview" : token;
  if (!effectiveToken) return <Redirect href="/sign-in" />;

  const submit = async () => {
    if (pending) return;
    if (!currentPassword) {
      setError("请输入当前密码");
      return;
    }
    if (newPassword.length < 8) {
      setError("新密码至少需要 8 位");
      return;
    }
    if (newPassword !== confirm) {
      setError("两次输入的新密码不一致");
      return;
    }
    setPending(true);
    setError("");
    try {
      if (PREVIEW_MODE) {
        setSaved(true);
        return;
      }
      const tokens = await changePassword(
        token!,
        currentPassword,
        newPassword,
      );
      await setSession(tokens);
      setSaved(true);
    } catch (reason) {
      setError(
        reason instanceof ApiError
          ? reason.message
          : "密码修改失败，请稍后重试",
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["left", "right", "bottom"]}>
      <ModalScreenHeader title="修改密码" onBack={() => router.back()} />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {saved ? (
            <View style={styles.success}>
              <View style={styles.successIcon}>
                <Check color={colors.white} size={22} strokeWidth={2.2} />
              </View>
              <Text style={styles.title}>密码已更新</Text>
              <Text style={styles.detail}>
                其他设备上的旧会话已退出，当前设备保持登录。
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="返回账号"
                onPress={() => router.back()}
                style={({ pressed }) => [
                  styles.primary,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.primaryText}>返回账号</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <Text style={styles.title}>更新登录密码</Text>
              <Text style={styles.detail}>
                修改后其他设备需要重新登录，当前设备会自动续接新会话。
              </Text>
              <View style={styles.field}>
                <Lock color={colors.muted} size={18} strokeWidth={1.7} />
                <TextInput
                  accessibilityLabel="输入当前密码"
                  autoCapitalize="none"
                  autoComplete="current-password"
                  onChangeText={(value) => {
                    setCurrentPassword(value);
                    setError("");
                  }}
                  placeholder="输入当前密码"
                  placeholderTextColor={colors.muted}
                  secureTextEntry
                  style={[styles.input, webInputStyle]}
                  value={currentPassword}
                />
              </View>
              <View style={[styles.field, styles.fieldGap]}>
                <Lock color={colors.muted} size={18} strokeWidth={1.7} />
                <TextInput
                  accessibilityLabel="输入新密码"
                  autoCapitalize="none"
                  autoComplete="new-password"
                  onChangeText={(value) => {
                    setNewPassword(value);
                    setError("");
                  }}
                  placeholder="输入新密码"
                  placeholderTextColor={colors.muted}
                  secureTextEntry
                  style={[styles.input, webInputStyle]}
                  value={newPassword}
                />
              </View>
              <View style={[styles.field, styles.fieldGap]}>
                <Lock color={colors.muted} size={18} strokeWidth={1.7} />
                <TextInput
                  accessibilityLabel="再次输入新密码"
                  autoCapitalize="none"
                  autoComplete="new-password"
                  onChangeText={(value) => {
                    setConfirm(value);
                    setError("");
                  }}
                  placeholder="再次输入新密码"
                  placeholderTextColor={colors.muted}
                  secureTextEntry
                  style={[styles.input, webInputStyle]}
                  value={confirm}
                />
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="确认修改"
                disabled={pending}
                onPress={() => void submit()}
                style={({ pressed }) => [
                  styles.primary,
                  pressed && styles.pressed,
                ]}
              >
                {pending ? (
                  <ActivityIndicator color={colors.white} size="small" />
                ) : (
                  <Text style={styles.primaryText}>确认修改</Text>
                )}
              </Pressable>
              {!!error && (
                <Text accessibilityLiveRegion="polite" style={styles.error}>
                  {error}
                </Text>
              )}
            </>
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
    fontSize: 26,
    lineHeight: 34,
  },
  detail: {
    marginTop: 10,
    color: colors.muted,
    fontFamily: fonts.regular,
    fontSize: typeScale.body,
    lineHeight: 23,
  },
  field: {
    height: 54,
    marginTop: 28,
    paddingLeft: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radii.medium,
    backgroundColor: colors.white,
  },
  fieldGap: { marginTop: 10 },
  input: {
    height: "100%",
    flex: 1,
    paddingVertical: 0,
    color: colors.ink,
    fontFamily: fonts.regular,
    fontSize: 15,
  },
  primary: {
    minHeight: 52,
    marginTop: 24,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.medium,
    backgroundColor: colors.ink,
  },
  primaryText: {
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
  success: { paddingTop: 52, alignItems: "center" },
  successIcon: {
    width: 54,
    height: 54,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 27,
    backgroundColor: colors.ink,
  },
});
