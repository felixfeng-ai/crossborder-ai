import { create } from "zustand";

type ComposerDraft = {
  id: number;
  text: string;
  campaignId?: string;
  campaignTitle?: string;
};

type AgentComposerState = {
  draft: ComposerDraft | null;
  campaignContext: {
    id: string;
    title: string;
    workspaceId?: string;
  } | null;
  requestDraft: (
    text: string,
    campaignId?: string,
    campaignTitle?: string,
    campaignWorkspaceId?: string,
  ) => void;
  clearCampaign: () => void;
  consumeDraft: (id: number) => void;
  reset: () => void;
};

let draftSequence = 0;

export const useAgentComposerStore = create<AgentComposerState>((set) => ({
  draft: null,
  campaignContext: null,
  requestDraft: (
    text,
    campaignId,
    campaignTitle,
    campaignWorkspaceId,
  ) => {
    draftSequence += 1;
    set({
      draft: {
        id: draftSequence,
        text,
        campaignId,
        campaignTitle,
      },
      campaignContext: campaignId
        ? {
            id: campaignId,
            title: campaignTitle || "当前营销活动",
            workspaceId: campaignWorkspaceId,
          }
        : null,
    });
  },
  clearCampaign: () => set({ campaignContext: null }),
  consumeDraft: (id) =>
    set((state) => (state.draft?.id === id ? { draft: null } : state)),
  reset: () => set({ draft: null, campaignContext: null }),
}));
