import { Alert } from "react-native";

import type { AgentQuoteView } from "./submission";
import { describeAgentQuote } from "./submission";

/** 用系统原生弹窗确认积分消耗；阻断状态只说明原因，不创建任务。 */
export function confirmAgentQuote(
  quote: AgentQuoteView,
): Promise<boolean> {
  const decision = describeAgentQuote(quote);
  if (decision.kind === "submit") return Promise.resolve(true);
  if (decision.kind === "blocked") {
    Alert.alert(decision.title, decision.message, [
      { text: decision.confirmLabel },
    ]);
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    Alert.alert(
      decision.title,
      decision.message,
      [
        {
          text: "取消",
          style: "cancel",
          onPress: () => resolve(false),
        },
        {
          text: decision.confirmLabel,
          onPress: () => resolve(true),
        },
      ],
      { cancelable: false },
    );
  });
}
