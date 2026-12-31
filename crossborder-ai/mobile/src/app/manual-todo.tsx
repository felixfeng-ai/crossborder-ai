import { router, useLocalSearchParams } from "expo-router";
import { CalendarDays, Clock3, Plus } from "lucide-react-native";
import { useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { PREVIEW_MODE } from "@/api/client";
import {
  useAnalyzeManualTodoMutation,
  useCreateManualTodoMutation,
  useManualTodosQuery,
  useUpdateManualTodoMutation,
} from "@/api/queries";
import type { ManualTodoPriority } from "@/api/types";
import { ModalScreenHeader } from "@/components/ModalScreenHeader";
import { colors, fonts, radii } from "@/design/tokens";
import { useAuthStore } from "@/stores/auth";
import { useWorkspaceStore } from "@/stores/workspace";

const PRIORITIES: { value: ManualTodoPriority; label: string }[] = [
  { value: "normal", label: "普通" },
  { value: "attention", label: "关注" },
  { value: "urgent", label: "紧急" },
];

function workspaceDate(timezone: string, offsetDays = 0) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(
    new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000),
  );
  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );
  return `${values.year}-${values.month}-${values.day}`;
}

function idempotencyKey() {
  return `manual-todo-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

type TodoDraft = {
  title: string;
  notes: string;
  dueDate: string;
  dueTime: string;
  priority: ManualTodoPriority;
};

export default function ManualTodoComposerScreen() {
  const params = useLocalSearchParams<{
    workspaceId?: string;
    timezone?: string;
    workItemId?: string;
  }>();
  const token = useAuthStore((state) => state.token);
  const storedWorkspaceId = useWorkspaceStore(
    (state) => state.activeWorkspaceId,
  );
  const workspaceId =
    (typeof params.workspaceId === "string" && params.workspaceId) ||
    storedWorkspaceId;
  const timezone =
    (typeof params.timezone === "string" && params.timezone) ||
    "Asia/Shanghai";
  const workItemId =
    typeof params.workItemId === "string" ? params.workItemId : "";
  const effectiveToken = PREVIEW_MODE ? "preview" : token;
  const manualQuery = useManualTodosQuery(
    effectiveToken,
    workspaceId,
    "all",
    Boolean(workItemId),
  );
  const editingTodo =
    manualQuery.data?.items.find((item) => item.id === workItemId) ?? null;
  const createMutation = useCreateManualTodoMutation(
    effectiveToken,
    workspaceId,
  );
  const analyzeMutation = useAnalyzeManualTodoMutation(
    effectiveToken,
    workspaceId,
  );
  const updateMutation = useUpdateManualTodoMutation(
    effectiveToken,
    workspaceId,
  );
  const [draft, setDraft] = useState<TodoDraft | null>(null);
  const [error, setError] = useState("");
  const values: TodoDraft = draft ?? {
    title: editingTodo?.title ?? "",
    notes: editingTodo?.notes ?? "",
    dueDate: editingTodo?.due_date ?? "",
    dueTime:
      editingTodo?.due_precision === "datetime"
        ? editingTodo.due_time ?? ""
        : "",
    priority: editingTodo?.priority ?? "normal",
  };
  const updateDraft = (patch: Partial<TodoDraft>) => {
    setDraft({ ...values, ...patch });
  };

  const submit = async () => {
    const cleanTitle = values.title.trim();
    if (!cleanTitle) {
      setError("先写下要处理的事情");
      return;
    }
    if (values.dueTime.trim() && !values.dueDate.trim()) {
      setError("填写时间前需要先选择日期");
      return;
    }
    setError("");
    try {
      const payload = {
        title: cleanTitle,
        notes: values.notes.trim() || null,
        due_date: values.dueDate.trim() || null,
        due_time: values.dueTime.trim() || null,
        priority: values.priority,
      };
      if (editingTodo) {
        await updateMutation.mutateAsync({
          workItemId: editingTodo.id,
          payload: {
            ...payload,
            expected_version: editingTodo.version,
          },
        });
      } else {
        const created = await createMutation.mutateAsync({
          payload,
          idempotencyKey: idempotencyKey(),
        });
        // 保存成功后立即返回，AI 分析在后台补齐，不阻断用户继续工作。
        void analyzeMutation.mutateAsync(created.id).catch(() => undefined);
      }
      router.back();
    } catch {
      setError("待办没有保存成功，请稍后重试");
    }
  };

  const dateChoices = [
    { label: "今天", value: workspaceDate(timezone, 0) },
    { label: "明天", value: workspaceDate(timezone, 1) },
    { label: "3 天后", value: workspaceDate(timezone, 3) },
  ];
  const pending = createMutation.isPending || updateMutation.isPending;

  return (
    <SafeAreaView style={styles.safe} edges={["left", "right", "bottom"]}>
      <ModalScreenHeader
        title={editingTodo ? "编辑待办" : "添加待办"}
        onBack={() => router.back()}
      />
      <ScrollView
        style={styles.body}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.heading}>
          {editingTodo ? "调整这件事的安排" : "记下未来要处理的事"}
        </Text>
        <Text style={styles.description}>
          到日期后会自动进入今日工作，逾期未完成会继续保留。
        </Text>

        <Text style={styles.label}>要处理什么</Text>
        <TextInput
          value={values.title}
          onChangeText={(value) => updateDraft({ title: value })}
          placeholder="例如：周五确认工厂打样"
          placeholderTextColor={colors.faint}
          maxLength={120}
          autoFocus
          style={styles.input}
        />

        <Text style={styles.label}>补充说明</Text>
        <TextInput
          value={values.notes}
          onChangeText={(value) => updateDraft({ notes: value })}
          placeholder="需要核对的信息或下一步"
          placeholderTextColor={colors.faint}
          maxLength={2000}
          multiline
          textAlignVertical="top"
          style={[styles.input, styles.notesInput]}
        />

        <Text style={styles.label}>日期</Text>
        <View style={styles.dateChoices}>
          {dateChoices.map((choice) => {
            const selected = values.dueDate === choice.value;
            return (
              <Pressable
                key={choice.label}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => updateDraft({ dueDate: choice.value })}
                style={[
                  styles.dateChoice,
                  selected && styles.dateChoiceSelected,
                ]}
              >
                <Text
                  style={[
                    styles.dateChoiceText,
                    selected && styles.dateChoiceTextSelected,
                  ]}
                >
                  {choice.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <View style={styles.inputWithIcon}>
          <CalendarDays color={colors.muted} size={16} strokeWidth={1.8} />
          <TextInput
            value={values.dueDate}
            onChangeText={(value) => updateDraft({ dueDate: value })}
            placeholder="YYYY-MM-DD，可留空"
            placeholderTextColor={colors.faint}
            keyboardType="numbers-and-punctuation"
            style={styles.iconInput}
          />
        </View>

        <Text style={styles.label}>时间（可选）</Text>
        <View style={styles.inputWithIcon}>
          <Clock3 color={colors.muted} size={16} strokeWidth={1.8} />
          <TextInput
            value={values.dueTime}
            onChangeText={(value) => updateDraft({ dueTime: value })}
            placeholder="HH:MM"
            placeholderTextColor={colors.faint}
            keyboardType="numbers-and-punctuation"
            maxLength={5}
            style={styles.iconInput}
          />
        </View>

        <Text style={styles.label}>优先级</Text>
        <View style={styles.priorityRow}>
          {PRIORITIES.map((item) => {
            const selected = values.priority === item.value;
            return (
              <Pressable
                key={item.value}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => updateDraft({ priority: item.value })}
                style={[
                  styles.priorityChoice,
                  selected && styles.priorityChoiceSelected,
                ]}
              >
                <Text
                  style={[
                    styles.priorityText,
                    selected && styles.priorityTextSelected,
                  ]}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="保存待办"
          disabled={pending}
          onPress={() => void submit()}
          style={({ pressed }) => [
            styles.saveButton,
            pressed && styles.pressed,
            pending && styles.disabled,
          ]}
        >
          <Plus color={colors.white} size={18} strokeWidth={2} />
          <Text style={styles.saveText}>
            {pending
              ? "正在保存"
              : editingTodo
                ? "保存修改"
                : "保存待办"}
          </Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  body: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingHorizontal: 22,
    paddingTop: 20,
    paddingBottom: 44,
  },
  heading: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 24,
    lineHeight: 32,
  },
  description: {
    marginTop: 8,
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: 13,
    lineHeight: 20,
  },
  label: {
    marginTop: 22,
    marginBottom: 8,
    color: colors.mutedStrong,
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  input: {
    minHeight: 52,
    paddingHorizontal: 15,
    paddingVertical: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.cardBorder,
    borderRadius: radii.medium,
    backgroundColor: colors.card,
    color: colors.ink,
    fontFamily: fonts.medium,
    fontSize: 15,
  },
  notesInput: {
    minHeight: 108,
  },
  dateChoices: {
    marginBottom: 8,
    flexDirection: "row",
    gap: 8,
  },
  dateChoice: {
    minHeight: 40,
    paddingHorizontal: 13,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.cardBorder,
    borderRadius: radii.pill,
    backgroundColor: colors.card,
  },
  dateChoiceSelected: {
    borderColor: colors.ink,
    backgroundColor: colors.ink,
  },
  dateChoiceText: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: 13,
  },
  dateChoiceTextSelected: {
    color: colors.white,
  },
  inputWithIcon: {
    minHeight: 52,
    paddingHorizontal: 15,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.cardBorder,
    borderRadius: radii.medium,
    backgroundColor: colors.card,
  },
  iconInput: {
    flex: 1,
    minHeight: 50,
    color: colors.ink,
    fontFamily: fonts.medium,
    fontSize: 15,
  },
  priorityRow: {
    padding: 4,
    flexDirection: "row",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.cardBorder,
    borderRadius: radii.medium,
    backgroundColor: colors.card,
  },
  priorityChoice: {
    flex: 1,
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.small,
  },
  priorityChoiceSelected: {
    backgroundColor: colors.ink,
  },
  priorityText: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: 13,
  },
  priorityTextSelected: {
    color: colors.white,
    fontFamily: fonts.semibold,
  },
  error: {
    marginTop: 16,
    color: colors.danger,
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 18,
  },
  saveButton: {
    minHeight: 54,
    marginTop: 28,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: radii.medium,
    backgroundColor: colors.black,
  },
  saveText: {
    color: colors.white,
    fontFamily: fonts.semibold,
    fontSize: 16,
  },
  pressed: {
    opacity: 0.9,
  },
  disabled: {
    opacity: 0.45,
  },
});
