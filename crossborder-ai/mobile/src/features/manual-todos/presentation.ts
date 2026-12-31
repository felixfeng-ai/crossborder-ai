import type { ManualTodoSummary } from "@/api/types";

const PRIORITY_LABELS: Record<string, string> = {
  normal: "普通",
  attention: "关注",
  urgent: "紧急",
};

const CATEGORY_LABELS: Record<string, string> = {
  supplier: "供应商与打样",
  inventory: "库存与补货",
  order: "订单与履约",
  marketing: "营销与投放",
  compliance: "合规与资料",
  product: "商品与上架",
  other: "其他工作",
};

/** 把手动待办优先级转成与 Web 一致的短标签。 */
export function manualTodoPriorityLabel(priority?: string | null): string {
  return PRIORITY_LABELS[priority ?? ""] ?? "普通";
}

/** AI 分类只用于辅助扫读，不直接替代用户自己的判断。 */
export function manualTodoCategoryLabel(category?: string | null): string {
  return CATEGORY_LABELS[category ?? ""] ?? "其他工作";
}

function workspaceDateKey(value: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const byType = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );
  return `${byType.year}-${byType.month}-${byType.day}`;
}

/** 到期日按工作区时区解释，避免设备时区导致日期提前或延后。 */
export function manualTodoDueLabel(
  todo: Pick<
    ManualTodoSummary,
    | "status"
    | "is_overdue"
    | "due_date"
    | "due_time"
    | "due_precision"
    | "timezone"
  >,
  now = new Date(),
): string {
  if (todo.status === "succeeded") return "已完成";
  if (todo.status === "cancelled") return "已删除";
  if (!todo.due_date) return "未安排";
  if (todo.is_overdue) return "已逾期";
  const today = workspaceDateKey(now, todo.timezone || "Asia/Shanghai");
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todo.due_date);
  const day =
    todo.due_date === today
      ? "今天"
      : match
        ? `${Number(match[2])}月${Number(match[3])}日`
        : todo.due_date;
  if (todo.due_precision === "datetime" && todo.due_time) {
    return `${day} ${todo.due_time}`;
  }
  return day;
}
