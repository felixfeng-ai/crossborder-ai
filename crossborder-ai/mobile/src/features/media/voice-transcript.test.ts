import { describe, expect, it } from "vitest";

import {
  createVoiceTranscriptDraft,
  resolveVoiceSubmitText,
  updateVoiceTranscriptDraft,
} from "./voice-transcript";

describe("voice transcript draft", () => {
  const transcription = {
    asset_id: "audio-asset-1",
    transcript: "帮我把这两个订单发货",
    language: "zh",
    duration_ms: 3200,
    expires_at: "2026-12-20T00:00:00Z",
    provider: "doubao_asr",
    model: "volc.bigasr.auc_turbo",
  };

  it("编辑转写稿时保留原始 ASR 文本和素材标识", () => {
    const draft = createVoiceTranscriptDraft(transcription);
    const edited = updateVoiceTranscriptDraft(
      draft,
      "帮我把这两个订单标记发货",
    );

    expect(edited.assetId).toBe("audio-asset-1");
    expect(edited.originalTranscript).toBe("帮我把这两个订单发货");
    expect(edited.transcript).toBe("帮我把这两个订单标记发货");
  });

  it("发送前只裁剪首尾空白，不改写用户确认后的内容", () => {
    const draft = updateVoiceTranscriptDraft(
      createVoiceTranscriptDraft(transcription),
      "  只处理超时订单  ",
    );
    expect(resolveVoiceSubmitText(draft)).toBe("只处理超时订单");
  });
});
