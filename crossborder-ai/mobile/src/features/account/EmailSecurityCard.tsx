import { useQuery } from "@tanstack/react-query";
import { AtSign, MailCheck, ShieldAlert } from "lucide-react-native";
import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import {
  ApiError,
  getEmailStatus,
  requestCurrentEmailVerification,
  requestEmailChange,
} from "@/api/client";
import { colors, fonts } from "@/design/tokens";

const SOURCE_LABELS: Record<string, string> = {
  email_link: "邮件验证",
  legacy_backfill: "历史账号",
  registration_pending: "待验证",
};

export function EmailSecurityCard({
  token,
  previewMode,
}: {
  token: string | null;
  previewMode: boolean;
}) {
  const [formOpen, setFormOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const statusQuery = useQuery({
    queryKey: ["mobile", "email-status", token],
    queryFn: () => getEmailStatus(token as string),
    enabled: Boolean(token) && !previewMode,
  });
  const status = statusQuery.data ?? null;
  const loading = statusQuery.isLoading;
  const statusError =
    statusQuery.error instanceof ApiError
      ? statusQuery.error.message
      : statusQuery.isError
        ? "邮箱状态暂时无法读取"
        : "";

  const verifyCurrent = async () => {
    if (!token || previewMode) return;
    setPending(true);
    setMessage("");
    setError("");
    try {
      const result = await requestCurrentEmailVerification(token);
      setMessage(result.message);
    } catch (reason) {
      setError(
        reason instanceof ApiError
          ? reason.message
          : "验证邮件发送失败，请稍后重试",
      );
    } finally {
      setPending(false);
    }
  };

  const submitChange = async () => {
    if (!token || previewMode) return;
    if (!currentPassword || !newEmail.includes("@")) {
      setError("请输入当前密码和有效的新邮箱");
      return;
    }
    setPending(true);
    setMessage("");
    setError("");
    try {
      const result = await requestEmailChange(
        token,
        currentPassword,
        newEmail.trim(),
      );
      setMessage(result.message);
      setCurrentPassword("");
      setNewEmail("");
      setFormOpen(false);
      await statusQuery.refetch();
    } catch (reason) {
      setError(
        reason instanceof ApiError
          ? reason.message
          : "换绑邮件发送失败，请稍后重试",
      );
    } finally {
      setPending(false);
    }
  };

  const source = status?.verification_source || "legacy_backfill";
  const canVerify =
    !previewMode &&
    token &&
    (!status?.is_verified || source === "legacy_backfill");

  return (
    <View style={styles.card}>
      <View style={styles.heading}>
        <AtSign color={colors.mutedStrong} size={17} strokeWidth={1.7} />
        <Text style={styles.title}>邮箱与找回密码</Text>
      </View>
      <Text style={styles.description}>
        用于登录和找回密码。新邮箱验证完成前，旧邮箱继续有效。
      </Text>

      {loading ? (
        <ActivityIndicator color={colors.mutedStrong} style={styles.loading} />
      ) : (
        <>
          <View style={styles.emailRow}>
            <View style={styles.emailCopy}>
              <Text style={styles.label}>当前邮箱</Text>
              <Text style={styles.email}>{status?.email || "暂不可用"}</Text>
            </View>
            <Text style={styles.source}>
              {SOURCE_LABELS[source] || source}
            </Text>
          </View>

          {!!status?.pending_email && (
            <View style={styles.pendingBox}>
              <Text style={styles.pendingText}>
                待确认新邮箱：{status.pending_email}
              </Text>
            </View>
          )}

          <View style={styles.actions}>
            {canVerify ? (
              <Pressable
                accessibilityRole="button"
                disabled={pending}
                onPress={() => void verifyCurrent()}
                style={({ pressed }) => [
                  styles.outlineButton,
                  pressed && styles.pressed,
                ]}
              >
                <MailCheck
                  color={colors.ink}
                  size={15}
                  strokeWidth={1.8}
                />
                <Text style={styles.outlineText}>验证当前邮箱</Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setFormOpen((open) => !open);
                setMessage("");
                setError("");
              }}
              style={({ pressed }) => [
                styles.outlineButton,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.outlineText}>更换邮箱</Text>
            </Pressable>
          </View>
        </>
      )}

      {formOpen && (
        <View style={styles.form}>
          <TextInput
            accessibilityLabel="当前密码"
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setCurrentPassword}
            placeholder="当前密码"
            placeholderTextColor={colors.muted}
            secureTextEntry
            style={styles.input}
            value={currentPassword}
          />
          <TextInput
            accessibilityLabel="新邮箱"
            autoCapitalize="none"
            autoComplete="email"
            autoCorrect={false}
            keyboardType="email-address"
            onChangeText={setNewEmail}
            placeholder="new@company.com"
            placeholderTextColor={colors.muted}
            style={styles.input}
            value={newEmail}
          />
          <Pressable
            accessibilityRole="button"
            disabled={pending}
            onPress={() => void submitChange()}
            style={({ pressed }) => [
              styles.primaryButton,
              pressed && styles.pressed,
            ]}
          >
            {pending ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text style={styles.primaryText}>发送换绑确认邮件</Text>
            )}
          </Pressable>
        </View>
      )}

      {!!message && <Text style={styles.success}>{message}</Text>}
      {!!(error || statusError) && (
        <View style={styles.errorRow}>
          <ShieldAlert color={colors.danger} size={14} strokeWidth={1.8} />
          <Text style={styles.error}>{error || statusError}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.card,
    padding: 18,
  },
  heading: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  title: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 16,
    fontWeight: "600",
  },
  description: {
    marginTop: 8,
    color: colors.muted,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 19,
  },
  loading: {
    marginTop: 20,
    alignSelf: "flex-start",
  },
  emailRow: {
    marginTop: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: colors.cardBorder,
    paddingTop: 14,
  },
  emailCopy: {
    flex: 1,
  },
  label: {
    color: colors.muted,
    fontFamily: fonts.regular,
    fontSize: 11,
  },
  email: {
    marginTop: 4,
    color: colors.ink,
    fontFamily: fonts.medium,
    fontSize: 14,
    fontWeight: "500",
  },
  source: {
    color: colors.grayInk,
    fontFamily: fonts.medium,
    fontSize: 11,
    fontWeight: "500",
  },
  pendingBox: {
    marginTop: 12,
    borderRadius: 8,
    backgroundColor: colors.surface,
    padding: 10,
  },
  pendingText: {
    color: colors.grayInk,
    fontFamily: fonts.regular,
    fontSize: 11,
    lineHeight: 17,
  },
  actions: {
    marginTop: 14,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  outlineButton: {
    minHeight: 38,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: 9,
    paddingHorizontal: 12,
  },
  outlineText: {
    color: colors.ink,
    fontFamily: fonts.medium,
    fontSize: 12,
    fontWeight: "500",
  },
  form: {
    marginTop: 14,
    gap: 9,
    borderTopWidth: 1,
    borderTopColor: colors.cardBorder,
    paddingTop: 14,
  },
  input: {
    height: 46,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: 9,
    backgroundColor: colors.white,
    paddingHorizontal: 12,
    color: colors.ink,
    fontFamily: fonts.regular,
    fontSize: 14,
  },
  primaryButton: {
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    backgroundColor: colors.ink,
  },
  primaryText: {
    color: colors.white,
    fontFamily: fonts.semibold,
    fontSize: 13,
    fontWeight: "600",
  },
  success: {
    marginTop: 12,
    color: colors.greenInk,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 18,
  },
  errorRow: {
    marginTop: 12,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
  },
  error: {
    flex: 1,
    color: colors.danger,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 18,
  },
  pressed: {
    opacity: 0.65,
  },
});
