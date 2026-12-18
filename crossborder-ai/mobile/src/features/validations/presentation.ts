export function validationStatusLabel(status: string) {
  switch (status) {
    case "planned":
      return "待启动";
    case "running":
      return "验证中";
    case "completed":
      return "已完成";
    case "stopped":
      return "已停止";
    default:
      return "状态待确认";
  }
}

export function decisionLabel(decision?: string | null) {
  switch (decision) {
    case "continue":
      return "建议继续";
    case "adjust":
      return "建议调整";
    case "stop":
      return "建议停止";
    case "insufficient_data":
      return "证据不足";
    default:
      return "尚未生成结论";
  }
}

export function evidenceTargetLabel(target?: string | null) {
  switch (target) {
    case "interest":
      return "初步兴趣";
    case "lead":
      return "有效留资";
    case "refundable_reservation":
      return "可退款预订";
    case "sample_request":
      return "样品申请";
    case "trial_activation":
      return "试用激活";
    case "consultation":
      return "预约咨询";
    case "preorder":
      return "预购";
    case "purchase":
      return "付费购买";
    default:
      return "目标证据";
  }
}

export function formatMoney(value: number, currency: string) {
  const fractionDigits =
    Number.isInteger(value) && ["USD", "EUR", "GBP", "CNY"].includes(currency)
      ? 0
      : 2;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: value % 1 === 0 ? 0 : fractionDigits,
      maximumFractionDigits: value % 1 === 0 ? 0 : 2,
    }).format(value);
  } catch {
    return `${value.toFixed(value % 1 === 0 ? 0 : 2)} ${currency}`;
  }
}

export function evidenceEventLabel(eventType: string) {
  switch (eventType) {
    case "page_view":
      return "页面浏览";
    case "cta_click":
      return "CTA 点击";
    case "lead":
      return "有效留资";
    case "consultation_request":
      return "预约咨询";
    case "sample_request":
      return "样品申请";
    case "trial_activation":
      return "试用激活";
    case "refundable_reservation":
      return "可退款预订";
    case "preorder":
      return "预购";
    case "purchase":
      return "付费购买";
    default:
      return eventType;
  }
}
