// Vitest 运行在 Node 中，移动端不额外携带 Node 类型依赖。
// @ts-expect-error Node built-in is available in the test runtime only.
import fs from "node:fs";
// @ts-expect-error Node built-in is available in the test runtime only.
import path from "node:path";

import { describe, expect, it } from "vitest";

function readSource(relativePath: string) {
  return fs.readFileSync(
    path.resolve(process.cwd(), relativePath),
    "utf8",
  );
}

describe("主对话语音转写确认契约", () => {
  it("Composer 录音通过状态机并展示转写确认条", () => {
    const source = readSource("src/components/Composer.tsx");

    expect(source).toContain("reduceVoiceCapture");
    expect(source).toContain("requestVoiceStreamTicket");
    expect(source).toContain("VoiceStreamClient");
    expect(source).toContain("finishStreamRecording");
    expect(source).toContain("streamPartialText");
    expect(source).toContain("permissionPendingRef");
    expect(source).toContain('AppState.currentState !== "active"');
    expect(source).toContain("voiceDraftInputHeight");
    expect(source).toContain("onContentSizeChange");
    expect(source).toContain("onSubmitVoiceDraft");
    expect(source).toContain("onCancelVoiceDraft");
    expect(source).toContain("语音已转写，可修改后发送");
    expect(source).toContain("重新录制");
  });

  it("首页转写成功后只创建草稿，确认后才创建 Agent Turn", () => {
    const source = readSource("src/app/index.tsx");

    expect(source).toContain("createVoiceTranscriptDraft");
    expect(source).toContain("createVoiceStreamTicket");
    expect(source).toContain("requestVoiceStreamTicket");
    expect(source).toContain("setVoiceTranscript");
    expect(source).toContain("resolveVoiceSubmitText");
    expect(source).toContain("audio_asset_id: voiceTranscript.assetId");
    expect(source).toContain("转写稿已保留");
  });
});
