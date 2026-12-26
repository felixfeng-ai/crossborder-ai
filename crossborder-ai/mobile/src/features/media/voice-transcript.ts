import type { VoiceTranscriptionResponse } from "@/api/types";

export type VoiceTranscriptDraft = {
  assetId: string;
  transcript: string;
  originalTranscript: string;
  language: string;
  durationMs: number;
  campaignId?: string;
  workspaceId?: string;
};

export function createVoiceTranscriptDraft(
  transcription: VoiceTranscriptionResponse,
  campaignId?: string,
  workspaceId?: string,
): VoiceTranscriptDraft {
  const transcript = transcription.transcript.trim();
  return {
    assetId: transcription.asset_id,
    transcript,
    originalTranscript: transcript,
    language: transcription.language,
    durationMs: transcription.duration_ms,
    campaignId,
    workspaceId,
  };
}

export function updateVoiceTranscriptDraft(
  draft: VoiceTranscriptDraft,
  transcript: string,
): VoiceTranscriptDraft {
  return { ...draft, transcript };
}

export function resolveVoiceSubmitText(
  draft: VoiceTranscriptDraft,
): string {
  return draft.transcript.trim();
}
