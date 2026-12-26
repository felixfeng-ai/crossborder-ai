import { router } from "expo-router";
import {
  BellRing,
  Check,
  ChevronDown,
  Moon,
  Save,
  TimerReset,
} from "lucide-react-native";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

import { PREVIEW_MODE } from "@/api/client";
import {
  useBootstrapQuery,
  useNotificationPreferencesQuery,
  useUpdateNotificationPreferencesMutation,
} from "@/api/queries";
import type { NotificationPreferences } from "@/api/types";
import { ModalScreenHeader } from "@/components/ModalScreenHeader";
import { QueryErrorState } from "@/components/QueryErrorState";
import { colors, fonts, radii, type as typeScale } from "@/design/tokens";
import {
  canEditNotificationPreferences,
  formatHour,
  validatePreferenceDraft,
} from "@/features/notifications/preference-form";
import {
  getTimeZoneDisplay,
  getTimeZoneGroups,
} from "@/features/time/timezones";
import { resolveQueryState } from "@/features/query-state/query-state";
import {
  getPushPermissionStatus,
  openPushSystemSettings,
  requestAndRegisterPush,
  syncPushRegistrationIfGranted,
  type PushPermissionStatus,
} from "@/features/notifications/push";
import { useAuthStore } from "@/stores/auth";
import { useWorkspaceStore } from "@/stores/workspace";

type BooleanPreferenceKey =
  | "morning_brief"
  | "day_closeout"
  | "needs_action"
  | "action_failed"
  | "authorization_expired";

const booleanRows: {
  key: BooleanPreferenceKey;
  title: string;
  detail: string;
}[] = [
  {
    key: "morning_brief",
    title: "晨间计划",
    detail: "每天开始工作时收到今日安排",
  },
  {
    key: "day_closeout",
    title: "每日日结",
    detail: "Agent 完成一天工作后发送结果",
  },
  {
    key: "needs_action",
    title: "等待你决定",
    detail: "有高风险动作或结果需要确认",
  },
  {
    key: "action_failed",
    title: "执行失败",
    detail: "动作失败或平台回读不一致",
  },
  {
    key: "authorization_expired",
    title: "授权失效",
    detail: "店铺连接过期或权限不足",
  },
];

function hourValue(value: number | null, direction: -1 | 1) {
  if (value == null) return direction > 0 ? 22 : null;
  return (value + direction + 24) % 24;
}

export default function NotificationSettingsScreen() {
  const insets = useSafeAreaInsets();
  const token = useAuthStore((state) => state.token);
  const activeWorkspaceId = useWorkspaceStore(
    (state) => state.activeWorkspaceId,
  );
  const effectiveToken = PREVIEW_MODE ? "preview" : token;
  const bootstrap = useBootstrapQuery(effectiveToken);
  const workspace =
    bootstrap.data?.workspaces.find(
      (item) => item.id === activeWorkspaceId,
    ) ?? bootstrap.data?.workspaces[0];
  const workspaceId = workspace?.id ?? null;
  const preferences = useNotificationPreferencesQuery(
    effectiveToken,
    workspaceId,
  );
  const update = useUpdateNotificationPreferencesMutation(
    effectiveToken,
    workspaceId,
  );
  const [draftState, setDraftState] = useState<{
    workspaceId: string | null;
    changes: Partial<NotificationPreferences>;
  }>({ workspaceId: null, changes: {} });
  const [error, setError] = useState("");
  const [timeZonePickerOpen, setTimeZonePickerOpen] = useState(false);
  const [pushStatus, setPushStatus] =
    useState<PushPermissionStatus>("undetermined");
  const [pushBusy, setPushBusy] = useState(false);
  const editable = canEditNotificationPreferences(workspace?.role);
  const queryState = resolveQueryState({
    isLoading: preferences.isLoading,
    isError: preferences.isError,
    hasData: Boolean(preferences.data),
  });

  const changes =
    draftState.workspaceId === workspaceId ? draftState.changes : {};
  const draft = preferences.data
    ? { ...preferences.data, ...changes }
    : null;

  useEffect(() => {
    let mounted = true;
    const refresh = async () => {
      const status = await getPushPermissionStatus();
      if (mounted) setPushStatus(status);
      if (status === "granted" && token && !PREVIEW_MODE) {
        await syncPushRegistrationIfGranted(token).catch(
          () => undefined,
        );
      }
    };
    void refresh();
    const subscription = AppState.addEventListener(
      "change",
      (nextState) => {
        if (nextState === "active") void refresh();
      },
    );
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, [token]);

  const updateDraft = (changesToApply: Partial<NotificationPreferences>) => {
    setDraftState({
      workspaceId,
      changes: { ...changes, ...changesToApply },
    });
  };

  const setFlag = (key: BooleanPreferenceKey, value: boolean) => {
    if (!editable) return;
    updateDraft({ [key]: value });
  };

  const save = async () => {
    if (!draft || !editable || update.isPending) return;
    const validation = validatePreferenceDraft({
      timezone: draft.timezone,
      quietStartHour: draft.quiet_start_hour,
      quietEndHour: draft.quiet_end_hour,
    });
    if (validation) {
      setError(validation);
      return;
    }
    setError("");
    try {
      const saved = await update.mutateAsync(draft);
      updateDraft(saved);
      setDraftState({ workspaceId, changes: {} });
      Alert.alert("已保存", "新的通知偏好会从下一条通知开始生效。");
    } catch {
      setDraftState({ workspaceId, changes: {} });
      Alert.alert("没有保存", "通知偏好已恢复，请稍后重试。");
    }
  };

  const enablePush = async () => {
    if (!token || PREVIEW_MODE || pushBusy) return;
    setPushBusy(true);
    try {
      const status = await requestAndRegisterPush(token);
      setPushStatus(status);
      if (status === "denied") {
        Alert.alert(
          "系统通知未开启",
          "你可以在系统设置中重新开启，VeyaShip 不会再次自动弹出权限。",
        );
      }
    } catch {
      Alert.alert("暂时无法开启通知", "请稍后再试。");
    } finally {
      setPushBusy(false);
    }
  };

  if (queryState === "loading") {
    return (
      <SafeAreaView style={styles.safe} edges={["left", "right", "bottom"]}>
        <ModalScreenHeader
          title="通知偏好"
          onBack={() => router.back()}
        />
        <View style={styles.loading}>
          <ActivityIndicator color={colors.ink} />
        </View>
      </SafeAreaView>
    );
  }
  if (queryState === "error" || !draft) {
    return (
      <SafeAreaView style={styles.safe} edges={["left", "right", "bottom"]}>
        <ModalScreenHeader
          title="通知偏好"
          onBack={() => router.back()}
        />
        <QueryErrorState
          error={preferences.error}
          title="通知偏好暂时无法同步"
          onRetry={() => void preferences.refetch()}
        />
      </SafeAreaView>
    );
  }

  const selectedTimeZone = getTimeZoneDisplay(draft.timezone);
  const timeZoneGroups = getTimeZoneGroups(draft.timezone);

  return (
    <SafeAreaView
      style={styles.safe}
      edges={["left", "right", "bottom"]}
    >
      <ModalScreenHeader
        title="通知偏好"
        onBack={() => router.back()}
      />
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {!editable && (
          <View style={styles.readOnly}>
            <Text style={styles.readOnlyText}>
              当前角色只能查看通知偏好，不能修改。
            </Text>
          </View>
        )}

        <View style={styles.card}>
          <View style={styles.cardTitleRow}>
            <BellRing color={colors.mutedStrong} size={17} strokeWidth={1.7} />
            <Text style={styles.cardTitle}>系统通知</Text>
          </View>
          <View style={styles.pushBody}>
            <Text style={styles.pushTitle}>
              {pushStatus === "granted"
                ? "通知已开启"
                : pushStatus === "denied"
                  ? "系统通知已关闭"
                  : pushStatus === "unavailable"
                    ? "当前构建不接收系统推送"
                    : "等待你主动开启"}
            </Text>
            <Text style={styles.pushDetail}>
              等待确认、任务完成、异常和授权失效时提醒你。登录后不会自动弹出系统权限。
            </Text>
            {pushStatus === "undetermined" && token && !PREVIEW_MODE && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="开启系统通知"
                disabled={pushBusy}
                onPress={() => void enablePush()}
                style={({ pressed }) => [
                  styles.pushButton,
                  pressed && styles.pressed,
                ]}
              >
                {pushBusy ? (
                  <ActivityIndicator color={colors.white} size="small" />
                ) : (
                  <Text style={styles.pushButtonText}>开启系统通知</Text>
                )}
              </Pressable>
            )}
            {pushStatus === "denied" && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="前往系统设置"
                onPress={() => void openPushSystemSettings()}
                style={({ pressed }) => [
                  styles.pushButton,
                  styles.pushButtonSecondary,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.pushButtonSecondaryText}>
                  前往系统设置
                </Text>
              </Pressable>
            )}
          </View>
        </View>

        <View style={styles.card}>
          <View style={styles.cardTitleRow}>
            <BellRing color={colors.mutedStrong} size={17} strokeWidth={1.7} />
            <Text style={styles.cardTitle}>提醒类型</Text>
          </View>
          {booleanRows.map((row, index) => (
            <View
              key={row.key}
              style={[styles.row, index > 0 && styles.rowDivided]}
            >
              <View style={styles.rowCopy}>
                <Text style={styles.rowTitle}>{row.title}</Text>
                <Text style={styles.rowDetail}>{row.detail}</Text>
              </View>
              <Switch
                accessibilityLabel={row.title}
                disabled={!editable}
                onValueChange={(value) => setFlag(row.key, value)}
                value={draft[row.key]}
              />
            </View>
          ))}
        </View>

        <View style={styles.card}>
          <View style={styles.cardTitleRow}>
            <Moon color={colors.mutedStrong} size={17} strokeWidth={1.7} />
            <Text style={styles.cardTitle}>免打扰</Text>
          </View>
          <View style={styles.row}>
            <View style={styles.rowCopy}>
              <Text style={styles.rowTitle}>免打扰时段</Text>
              <Text style={styles.rowDetail}>
                高优先级失败和授权失效不受安静时段影响
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="关闭免打扰"
              disabled={!editable}
              onPress={() => {
                updateDraft({
                  quiet_start_hour: null,
                  quiet_end_hour: null,
                });
              }}
              style={styles.clearButton}
            >
              <Text style={styles.clearAction}>关闭</Text>
            </Pressable>
          </View>
          <View style={[styles.row, styles.rowDivided]}>
            <Text style={styles.hourLabel}>开始</Text>
            <HourStepper
              disabled={!editable}
              value={draft.quiet_start_hour}
              onChange={(value) =>
                updateDraft({ quiet_start_hour: value })
              }
            />
            <Text style={styles.hourLabel}>结束</Text>
            <HourStepper
              disabled={!editable}
              value={draft.quiet_end_hour}
              onChange={(value) =>
                updateDraft({ quiet_end_hour: value })
              }
            />
          </View>
        </View>

        <View style={styles.card}>
          <View style={styles.cardTitleRow}>
            <TimerReset color={colors.mutedStrong} size={17} strokeWidth={1.7} />
            <Text style={styles.cardTitle}>工作区业务时区</Text>
          </View>
          <View style={styles.timezoneBody}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="选择通知时区"
              accessibilityHint="打开时区选项"
              accessibilityState={{ disabled: !editable }}
              disabled={!editable}
              onPress={() => setTimeZonePickerOpen(true)}
              style={({ pressed }) => [
                styles.timezoneSelect,
                !editable && styles.inputDisabled,
                pressed && styles.pressed,
              ]}
            >
              <View style={styles.timezoneSelectCopy}>
                <Text style={styles.timezoneSelectLabel}>
                  {selectedTimeZone.label}
                </Text>
                {!!selectedTimeZone.value && (
                  <Text style={styles.timezoneSelectDetail}>
                    {selectedTimeZone.value}
                    {selectedTimeZone.offset
                      ? ` · ${selectedTimeZone.offset}`
                      : ""}
                  </Text>
                )}
              </View>
              {editable && (
                <ChevronDown color={colors.faint} size={18} strokeWidth={1.9} />
              )}
            </Pressable>
            <Text style={styles.rowDetail}>
              整个工作区共用这一时区计算“今天”、计划和提醒。设备当地时间不会改变业务日期。
            </Text>
            {!!error && <Text style={styles.errorText}>{error}</Text>}
          </View>
        </View>
      </ScrollView>

      {editable && (
        <View
          style={[
            styles.footer,
            { paddingBottom: Math.max(insets.bottom, 16) },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="保存通知偏好"
            disabled={update.isPending}
            onPress={() => void save()}
            style={({ pressed }) => [
              styles.primary,
              pressed && styles.pressed,
            ]}
          >
            {update.isPending ? (
              <ActivityIndicator color={colors.white} size="small" />
            ) : (
              <>
                <Save color={colors.white} size={16} strokeWidth={1.9} />
                <Text style={styles.primaryText}>保存通知偏好</Text>
              </>
            )}
          </Pressable>
        </View>
      )}

      <Modal
        transparent
        visible={timeZonePickerOpen && editable}
        animationType="slide"
        onRequestClose={() => setTimeZonePickerOpen(false)}
      >
        <View style={styles.timezoneModalRoot}>
          <Pressable
            accessibilityLabel="关闭时区选择"
            onPress={() => setTimeZonePickerOpen(false)}
            style={styles.timezoneBackdrop}
          />
          <View
            style={[
              styles.timezoneSheet,
              { paddingBottom: Math.max(insets.bottom, 16) },
            ]}
          >
            <View style={styles.timezoneHandle} />
            <View style={styles.timezoneSheetHeader}>
              <View style={styles.timezoneSheetCopy}>
                <Text style={styles.timezoneSheetTitle}>选择时区</Text>
                <Text style={styles.timezoneSheetDetail}>
                  所有成员和定时任务统一使用这个业务时区。
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="完成时区选择"
                onPress={() => setTimeZonePickerOpen(false)}
                style={styles.timezoneDone}
              >
                <Text style={styles.timezoneDoneText}>完成</Text>
              </Pressable>
            </View>

            <ScrollView
              style={styles.timezoneList}
              contentContainerStyle={styles.timezoneListContent}
              showsVerticalScrollIndicator={false}
            >
              {timeZoneGroups.map((group) => (
                <View key={group.label} style={styles.timezoneGroup}>
                  <Text style={styles.timezoneGroupLabel}>{group.label}</Text>
                  {group.options.map((option) => {
                    const selected = option.value === draft.timezone;
                    return (
                      <Pressable
                        key={option.value || "empty"}
                        accessibilityRole="button"
                        accessibilityLabel={[
                          option.label,
                          option.value,
                          option.offset,
                        ]
                          .filter(Boolean)
                          .join(" ")}
                        accessibilityState={{ selected }}
                        disabled={!option.value}
                        onPress={() => {
                          if (!option.value) return;
                          updateDraft({ timezone: option.value });
                          if (error) setError("");
                          setTimeZonePickerOpen(false);
                        }}
                        style={({ pressed }) => [
                          styles.timezoneOption,
                          selected && styles.timezoneOptionSelected,
                          pressed && styles.pressed,
                        ]}
                      >
                        <View style={styles.timezoneOptionCopy}>
                          <Text style={styles.timezoneOptionLabel}>
                            {option.label}
                          </Text>
                          {!!option.value && (
                            <Text style={styles.timezoneOptionDetail}>
                              {option.value}
                              {option.offset ? ` · ${option.offset}` : ""}
                            </Text>
                          )}
                        </View>
                        {selected && (
                          <Check color={colors.ink} size={18} strokeWidth={2} />
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function HourStepper({
  value,
  onChange,
  disabled,
}: {
  value: number | null;
  onChange: (value: number | null) => void;
  disabled: boolean;
}) {
  return (
    <View style={[styles.stepper, disabled && styles.stepperDisabled]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="提前一小时"
        disabled={disabled}
        onPress={() => onChange(hourValue(value, -1))}
        style={styles.stepButton}
      >
        <Text style={styles.stepButtonText}>−</Text>
      </Pressable>
      <Text style={styles.stepValue}>{formatHour(value)}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="延后一小时"
        disabled={disabled}
        onPress={() => onChange(hourValue(value, 1))}
        style={styles.stepButton}
      >
        <Text style={styles.stepButtonText}>＋</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  loading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 132,
  },
  readOnly: {
    marginBottom: 12,
    padding: 14,
    borderRadius: radii.medium,
    backgroundColor: colors.surface,
  },
  readOnlyText: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.meta,
    lineHeight: 20,
  },
  pushBody: {
    paddingHorizontal: 16,
    paddingBottom: 16,
    gap: 8,
  },
  pushTitle: {
    color: colors.ink,
    fontFamily: fonts.medium,
    fontSize: typeScale.body,
    lineHeight: 21,
  },
  pushDetail: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
    lineHeight: 18,
  },
  pushButton: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.small,
    backgroundColor: colors.ink,
  },
  pushButtonSecondary: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.cardBorder,
    backgroundColor: colors.surface,
  },
  pushButtonText: {
    color: colors.white,
    fontFamily: fonts.semibold,
    fontSize: typeScale.meta,
  },
  pushButtonSecondaryText: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: typeScale.meta,
  },
  card: {
    marginTop: 14,
    paddingTop: 12,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.cardBorder,
    borderRadius: radii.large,
    backgroundColor: colors.card,
  },
  cardTitleRow: {
    minHeight: 30,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  cardTitle: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: typeScale.body,
    lineHeight: 21,
  },
  row: {
    minHeight: 62,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  rowDivided: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  rowCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rowTitle: {
    color: colors.ink,
    fontFamily: fonts.medium,
    fontSize: typeScale.body,
    lineHeight: 21,
  },
  rowDetail: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
    lineHeight: 17,
  },
  clearAction: {
    color: colors.mutedStrong,
    fontFamily: fonts.semibold,
    fontSize: typeScale.meta,
  },
  clearButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  hourLabel: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
  },
  stepper: {
    flex: 1,
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 10,
    backgroundColor: colors.surface,
  },
  stepperDisabled: {
    opacity: 0.5,
  },
  stepButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  stepButtonText: {
    color: colors.ink,
    fontFamily: fonts.interSemibold,
    fontSize: 18,
  },
  stepValue: {
    color: colors.ink,
    fontFamily: fonts.inter,
    fontSize: typeScale.meta,
    fontVariant: ["tabular-nums"],
  },
  timezoneBody: {
    paddingHorizontal: 16,
    paddingBottom: 16,
    gap: 8,
  },
  timezoneSelect: {
    minHeight: 54,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radii.small,
    backgroundColor: colors.surface,
  },
  timezoneSelectCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  timezoneSelectLabel: {
    color: colors.ink,
    fontFamily: fonts.medium,
    fontSize: typeScale.body,
    lineHeight: 21,
  },
  timezoneSelectDetail: {
    color: colors.muted,
    fontFamily: fonts.inter,
    fontSize: typeScale.caption,
    lineHeight: 17,
  },
  inputDisabled: {
    color: colors.muted,
    backgroundColor: colors.surface,
    opacity: 0.65,
  },
  errorText: {
    color: colors.danger,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
    lineHeight: 17,
  },
  footer: {
    position: "absolute",
    right: 0,
    bottom: 0,
    left: 0,
    paddingHorizontal: 18,
    paddingTop: 10,
    backgroundColor: colors.background,
  },
  primary: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: radii.pill,
    backgroundColor: colors.ink,
  },
  primaryText: {
    color: colors.white,
    fontFamily: fonts.semibold,
    fontSize: typeScale.body,
  },
  pressed: {
    opacity: 0.7,
  },
  timezoneModalRoot: {
    flex: 1,
    justifyContent: "flex-end",
  },
  timezoneBackdrop: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.black,
    opacity: 0.24,
  },
  timezoneSheet: {
    maxHeight: "82%",
    paddingTop: 10,
    borderTopLeftRadius: radii.hero,
    borderTopRightRadius: radii.hero,
    backgroundColor: colors.card,
  },
  timezoneHandle: {
    width: 38,
    height: 4,
    alignSelf: "center",
    borderRadius: 2,
    backgroundColor: colors.cardBorder,
  },
  timezoneSheetHeader: {
    minHeight: 62,
    paddingHorizontal: 20,
    paddingTop: 16,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  timezoneSheetCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  timezoneSheetTitle: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 20,
    lineHeight: 27,
  },
  timezoneSheetDetail: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: typeScale.caption,
    lineHeight: 18,
  },
  timezoneDone: {
    minWidth: 52,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  timezoneDoneText: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: typeScale.body,
  },
  timezoneList: {
    flexGrow: 0,
    flexShrink: 1,
    marginTop: 6,
  },
  timezoneListContent: {
    paddingBottom: 16,
  },
  timezoneGroup: {
    paddingTop: 8,
  },
  timezoneGroupLabel: {
    paddingHorizontal: 20,
    paddingBottom: 6,
    color: colors.muted,
    fontFamily: fonts.semibold,
    fontSize: typeScale.caption,
    lineHeight: 17,
  },
  timezoneOption: {
    minHeight: 58,
    paddingHorizontal: 20,
    paddingVertical: 9,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  timezoneOptionSelected: {
    backgroundColor: colors.surface,
  },
  timezoneOptionCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  timezoneOptionLabel: {
    color: colors.ink,
    fontFamily: fonts.medium,
    fontSize: typeScale.body,
    lineHeight: 21,
  },
  timezoneOptionDetail: {
    color: colors.muted,
    fontFamily: fonts.inter,
    fontSize: typeScale.caption,
    lineHeight: 17,
  },
});
