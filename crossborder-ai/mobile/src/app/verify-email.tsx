import { router, useLocalSearchParams } from "expo-router";
import { MailCheck } from "lucide-react-native";
import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import {
  ApiError,
  requestEmailVerification,
} from "@/api/client";
import { colors, fonts } from "@/design/tokens";

export default function VerifyEmailScreen() {
  const params = useLocalSearchParams<{ email?: string }>();
  const initialEmail =
    typeof params.email === "string" ? params.email.trim() : "";
  const [email, setEmail] = useState(initialEmail);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const resend = async () => {
    if (!email.trim() || !email.includes("@")) {
      setError("请输入有效邮箱");
      return;
    }
    setSending(true);
    setError("");
    setMessage("");
    try {
      const result = await requestEmailVerification(email.trim());
      setMessage(result.message);
    } catch (reason) {
      setError(
        reason instanceof ApiError
          ? reason.message
          : "暂时无法发送，请检查网络后重试",
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.content}
      >
        <View style={styles.card}>
          <View style={styles.icon}>
            <MailCheck color={colors.ink} size={28} strokeWidth={1.7} />
          </View>
          <Text style={styles.title}>验证你的邮箱</Text>
          <Text style={styles.description}>
            验证邮件已发送。点击邮件中的安全链接后，账号才可以登录
            VeyaShip。
          </Text>

          <Text style={styles.label}>注册邮箱</Text>
          <TextInput
            accessibilityLabel="注册邮箱"
            autoCapitalize="none"
            autoComplete="email"
            autoCorrect={false}
            keyboardType="email-address"
            onChangeText={setEmail}
            placeholder="name@company.com"
            placeholderTextColor={colors.muted}
            style={styles.input}
            value={email}
          />

          {!!message && <Text style={styles.success}>{message}</Text>}
          {!!error && <Text style={styles.error}>{error}</Text>}

          <Pressable
            accessibilityRole="button"
            disabled={sending}
            onPress={() => void resend()}
            style={({ pressed }) => [
              styles.primaryButton,
              pressed && !sending && styles.pressed,
            ]}
          >
            {sending ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text style={styles.primaryButtonText}>重新发送验证邮件</Text>
            )}
          </Pressable>

          <Text style={styles.hint}>
            没有收到？请检查垃圾邮件目录。验证链接只能在有效期内使用一次。
          </Text>

          <Pressable
            accessibilityRole="button"
            onPress={() => router.replace("/sign-in")}
            style={styles.secondaryButton}
          >
            <Text style={styles.secondaryButtonText}>返回登录</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  card: {
    width: "100%",
    maxWidth: 420,
    alignSelf: "center",
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: 14,
    backgroundColor: colors.surface,
    padding: 24,
  },
  icon: {
    width: 52,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 26,
    backgroundColor: colors.background,
  },
  title: {
    marginTop: 18,
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 27,
    fontWeight: "600",
    lineHeight: 36,
  },
  description: {
    marginTop: 10,
    color: colors.muted,
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 23,
  },
  label: {
    marginTop: 24,
    marginBottom: 8,
    color: colors.ink,
    fontFamily: fonts.medium,
    fontSize: 13,
    fontWeight: "500",
  },
  input: {
    height: 50,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: 9,
    backgroundColor: colors.white,
    paddingHorizontal: 14,
    color: colors.ink,
    fontFamily: fonts.regular,
    fontSize: 15,
  },
  success: {
    marginTop: 12,
    color: colors.greenInk,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 18,
  },
  error: {
    marginTop: 12,
    color: colors.danger,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 18,
  },
  primaryButton: {
    height: 50,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 18,
    borderRadius: 9,
    backgroundColor: colors.ink,
  },
  primaryButtonText: {
    color: colors.white,
    fontFamily: fonts.semibold,
    fontSize: 15,
    fontWeight: "600",
  },
  pressed: {
    opacity: 0.72,
  },
  hint: {
    marginTop: 16,
    color: colors.muted,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 19,
  },
  secondaryButton: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 10,
  },
  secondaryButtonText: {
    color: colors.ink,
    fontFamily: fonts.medium,
    fontSize: 13,
    fontWeight: "500",
  },
});
