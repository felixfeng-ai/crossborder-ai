import { beforeEach, describe, expect, it } from "vitest";

import { useAgentComposerStore } from "./agentComposer";

describe("agent composer campaign context", () => {
  beforeEach(() => {
    useAgentComposerStore.getState().reset();
  });

  it("选择营销活动时同时保留输入草稿与结构化上下文", () => {
    const store = useAgentComposerStore.getState();

    store.requestDraft(
      "为这个营销活动生成三条短视频文案",
      "campaign-1",
      "夏日收纳上新",
      "workspace-1",
    );

    expect(useAgentComposerStore.getState().draft).toMatchObject({
      text: "为这个营销活动生成三条短视频文案",
      campaignId: "campaign-1",
    });
    expect(useAgentComposerStore.getState().campaignContext).toEqual({
      id: "campaign-1",
      title: "夏日收纳上新",
      workspaceId: "workspace-1",
    });
  });

  it("清空活动上下文时不丢失已填写的输入草稿", () => {
    const store = useAgentComposerStore.getState();
    store.requestDraft("生成文案", "campaign-1", "活动", "workspace-1");

    useAgentComposerStore.getState().clearCampaign();

    expect(useAgentComposerStore.getState().campaignContext).toBeNull();
    expect(useAgentComposerStore.getState().draft?.campaignId).toBe(
      "campaign-1",
    );
  });
});
