export type AgentQuoteView = {
  estimated_credits: number;
  available_credits: number;
  can_execute: boolean;
  blocking_reason?: string | null;
};

export type AgentSubmissionDecision =
  | {
      kind: "blocked";
      title: string;
      message: string;
      confirmLabel: string;
    }
  | {
      kind: "confirm";
      title: string;
      message: string;
      confirmLabel: string;
    }
  | {
      kind: "submit";
      title: string;
      message: string;
      confirmLabel: string;
    };

/** 把统一报价转换为 App 的阻断、确认或直接提交决策。 */
export function describeAgentQuote(
  quote: AgentQuoteView,
): AgentSubmissionDecision {
  if (!quote.can_execute) {
    return {
      kind: "blocked",
      title: "无法开始处理",
      message:
        quote.blocking_reason || "当前套餐或积分不足以开始处理。",
      confirmLabel: "知道了",
    };
  }
  if (quote.estimated_credits > 0) {
    return {
      kind: "confirm",
      title: "确认开始处理",
      message: `本次预计消耗 ${quote.estimated_credits} 积分，当前可用 ${quote.available_credits} 积分。`,
      confirmLabel: "确认并开始",
    };
  }
  return {
    kind: "submit",
    title: "",
    message: "",
    confirmLabel: "",
  };
}
