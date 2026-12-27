import { router, useLocalSearchParams } from "expo-router";
import { Check, Eye, EyeOff, Lock, Mail } from "lucide-react-native";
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

import {
  ApiError,
  confirmPasswordReset,
  requestPasswordReset,
} from "@/api/client";
import { ModalScreenHeader } from "@/components/ModalScreenHeader";
import {
  SIGN_IN_COLORS,
  SIGN_IN_LAYOUT,
  SIGN_IN_TYPE,
} from "@/design/auth-layout";
import { colors, fonts, radii, type as typeScale } from "@/design/tokens";

const webInputStyle =
  Platform.OS === "web"
    ? ({ outlineStyle: "none" } as unknown as TextStyle)
    : undefined;

export default function ForgotPasswordScreen() {
  const params = useLocalSearchParams<{ token?: string }>();
  const initialToken =
    typeof params.token === "string" ? params.token : "";
  const [email, setEmail] = useState("");
  const [token, setToken] = useState(initialToken);
  const [step, setStep] = useState<"request" | "reset">(
    initialToken ? "reset" : "request",
  );
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [visible, setVisible] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [completed, setCompleted] = useState(false);

  const requestReset = async () => {
    if (pending) return;
    if (!email.trim()) {
      setError("请输入注册邮箱");
      return;
    }
    setPending(true);
    setError("");
    try {
      const result = await requestPasswordReset(email.trim());
      setMessage(result.message);
      // 本地调试构建会返回测试令牌，生产环境只通过邮件链接携带。
      if (result.reset_token) setToken(result.reset_token);
    } catch (reason) {
      setError(
        reason instanceof ApiError
          ? reason.message
          : "暂时无法发送重置邮件，请稍后重试",
      );
    } finally {
      setPending(false);
    }
  };

  const confirmReset = async () => {
    if (pending) return;
    if (!token.trim()) {
      setError("请打开邮件中的重置链接");
      return;
    }
    if (newPassword.length < 8) {
      setError("新密码至少需要 8 位");
      return;
    }
    if (newPassword !== confirm) {
      setError("两次输入的密码不一致");
      return;
    }
    setPending(true);
    setError("");
    try {
      await confirmPasswordReset(token.trim(), newPassword);
      setCompleted(true);
    } catch (reason) {
      setError(
        reason instanceof ApiError
          ? reason.message
          : "重置链接无效或已过期",
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["left", "right", "bottom"]}>
      <ModalScreenHeader title="找回密码" onBack={() => router.back()} />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {completed ? (
            <View style={styles.success}>
              <View style={styles.successIcon}>
                <Check color={colors.white} size={22} strokeWidth={2.2} />
              </View>
              <Text style={styles.title}>密码已更新</Text>
              <Text style={styles.detail}>
                请使用新密码重新登录，其他设备上的旧会话已经退出。
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="返回登录"
                onPress={() => router.replace("/sign-in")}
                style={({ pressed }) => [
                  styles.primary,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.primaryText}>返回登录</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <Text style={styles.title}>
                {step === "reset" ? "设置新密码" : "找回你的账号"}
              </Text>
              <Text style={styles.detail}>
                {step === "reset"
                  ? "新密码至少 8 位，保存后旧密码立即失效。"
                  : "输入注册邮箱，我们会发送一条 30 分钟内有效的重置链接。"}
              </Text>

              {step === "request" ? (
                <>
                  <View style={styles.field}>
                    <Mail
                      color={SIGN_IN_COLORS.placeholder}
                      size={18}
                      strokeWidth={1.7}
                    />
                    <TextInput
                      accessibilityLabel="注册邮箱"
                      autoCapitalize="none"
                      autoComplete="email"
                      autoCorrect={false}
                      keyboardType="email-address"
                      onChangeText={(value) => {
                        setEmail(value);
                        setError("");
                      }}
                      placeholder="name@company.com"
                      placeholderTextColor={SIGN_IN_COLORS.placeholder}
                      style={[styles.input, webInputStyle]}
                      value={email}
                    />
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="发送重置邮件"
                    disabled={pending}
                    onPress={() => void requestReset()}
                    style={({ pressed }) => [
                      styles.primary,
                      pressed && styles.pressed,
                    ]}
                  >
                    {pending ? (
                      <ActivityIndicator color={colors.white} size="small" />
                    ) : (
                      <Text style={styles.primaryText}>发送重置邮件</Text>
                    )}
                  </Pressable>
                  {!!message && (
                    <Text accessibilityLiveRegion="polite" style={styles.message}>
                      {message}
                    </Text>
                  )}
                  {!!token && (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        setError("");
                        setStep("reset");
                      }}
                      style={styles.devContinue}
                    >
                      <Text style={styles.devContinueText}>继续重置密码</Text>
                    </Pressable>
                  )}
                </>
              ) : (
                <>
                  <View style={styles.field}>
                    <Lock
                      color={SIGN_IN_COLORS.placeholder}
                      size={18}
                      strokeWidth={1.7}
                    />
                    <TextInput
                      accessibilityLabel="输入新密码"
                      autoCapitalize="none"
                      autoComplete="new-password"
                      onChangeText={(value) => {
                        setNewPassword(value);
                        setError("");
                      }}
                      placeholder="输入新密码"
                      placeholderTextColor={SIGN_IN_COLORS.placeholder}
                      secureTextEntry={!visible}
                      style={[styles.input, webInputStyle]}
                      value={newPassword}
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={visible ? "隐藏密码" : "显示密码"}
                      onPress={() => setVisible((current) => !current)}
                      style={styles.eye}
                    >
                      {visible ? (
                        <EyeOff color={colors.muted} size={18} />
                      ) : (
                        <Eye color={colors.muted} size={18} />
                      )}
                    </Pressable>
                  </View>
                  <View style={[styles.field, styles.fieldGap]}>
                    <Lock
                      color={SIGN_IN_COLORS.placeholder}
                      size={18}
                      strokeWidth={1.7}
                    />
                    <TextInput
                      accessibilityLabel="再次输入新密码"
                      autoCapitalize="none"
                      autoComplete="new-password"
                      onChangeText={(value) => {
                        setConfirm(value);
                        setError("");
                      }}
                      placeholder="再次输入新密码"
                      placeholderTextColor={SIGN_IN_COLORS.placeholder}
                      secureTextEntry={!visible}
                      style={[styles.input, webInputStyle]}
                      value={confirm}
                    />
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="确认新密码"
                    disabled={pending}
                    onPress={() => void confirmReset()}
                    style={({ pressed }) => [
                      styles.primary,
                      pressed && styles.pressed,
                    ]}
                  >
                    {pending ? (
                      <ActivityIndicator color={colors.white} size="small" />
                    ) : (
                      <Text style={styles.primaryText}>确认新密码</Text>
                    )}
                  </Pressable>
                </>
              )}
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
  content: {
    paddingHorizontal: 24,
    paddingTop: 22,
    paddingBottom: 48,
  },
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
    height: SIGN_IN_LAYOUT.fieldHeight,
    marginTop: 28,
    paddingLeft: 16,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radii.medium,
    backgroundColor: colors.white,
  },
  fieldGap: { marginTop: 10 },
  input: {
    height: "100%",
    flex: 1,
    marginLeft: 12,
    paddingVertical: 0,
    color: colors.ink,
    fontFamily: fonts.regular,
    fontSize: SIGN_IN_TYPE.input,
  },
  eye: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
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
  message: {
    marginTop: 16,
    color: colors.mutedStrong,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 21,
    textAlign: "center",
  },
  devContinue: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  devContinueText: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 14,
  },
  success: {
    paddingTop: 52,
    alignItems: "center",
  },
  successIcon: {
    width: 54,
    height: 54,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 27,
    backgroundColor: colors.ink,
  },
  successText: { textAlign: "center" },
});
