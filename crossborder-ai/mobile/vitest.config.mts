import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text"],
      include: [
        "src/components/composer-state.ts",
        "src/features/function-hub/catalog.ts",
        "src/features/activity/notification-groups.ts",
        "src/features/auth/session-scope.ts",
        "src/features/account/account-labels.ts",
        "src/design/auth-layout.ts",
        "src/design/startup-state.ts",
        "src/features/query-state/query-state.ts",
        "src/features/query-state/query-error.ts",
        "src/features/time/timezone.ts",
        "src/features/commerce/channel-selection.ts",
        "src/features/library/library-order.ts",
        "src/features/legal/documents.ts",
        "src/features/media/voice-errors.ts",
        "src/features/media/voice-capture-state.ts",
        "src/features/media/voice-transcript.ts",
        "src/features/media/voice-stream-client.ts",
        "src/features/media/upload-retry.ts",
        "src/features/stores/providers.ts",
        "src/features/notifications/preference-form.ts",
        "src/features/media/video-save.ts",
      ],
    },
  },
});
