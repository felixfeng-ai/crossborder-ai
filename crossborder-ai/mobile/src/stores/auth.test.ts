import { beforeEach, describe, expect, it, vi } from "vitest";

const secure = vi.hoisted(() => ({
  getSecureItem: vi.fn(),
  setSecureItem: vi.fn(),
  deleteSecureItem: vi.fn(),
}));

const authApi = vi.hoisted(() => ({
  logoutAllSessions: vi.fn(),
  logoutSession: vi.fn(),
  refreshAuthSession: vi.fn(),
}));

const device = vi.hoisted(() => ({
  unregisterRememberedDevice: vi.fn(),
  clearRememberedDevice: vi.fn(),
  getRememberedDeviceId: vi.fn(),
}));

vi.mock("@/security/storage", () => secure);
vi.mock("@/api/client", () => authApi);
vi.mock("@/features/notifications/device", () => device);

// Mock 必须先注册，才能在模块初始化时替换安全存储和认证 API。
// eslint-disable-next-line import/first
import { useAuthStore } from "./auth";

const firstTokens = {
  access_token: "access-1",
  refresh_token: "refresh-1",
  token_type: "bearer",
  expires_in: 900,
  session_id: "session-1",
};

describe("mobile auth session store", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({
      token: null,
      refreshToken: null,
      hydrated: false,
    });
    secure.getSecureItem.mockResolvedValue(null);
    secure.setSecureItem.mockResolvedValue(undefined);
    secure.deleteSecureItem.mockResolvedValue(undefined);
    authApi.refreshAuthSession.mockResolvedValue({
      ...firstTokens,
      access_token: "access-2",
      refresh_token: "refresh-2",
    });
    authApi.logoutSession.mockResolvedValue(undefined);
    authApi.logoutAllSessions.mockResolvedValue(undefined);
    device.unregisterRememberedDevice.mockResolvedValue(undefined);
    device.clearRememberedDevice.mockResolvedValue(undefined);
    device.getRememberedDeviceId.mockResolvedValue("device-1");
  });

  it("stores access and refresh tokens in secure storage", async () => {
    await useAuthStore.getState().setSession(firstTokens);

    expect(secure.setSecureItem).toHaveBeenCalledWith(
      "veyaship.mobile.access_token",
      "access-1",
    );
    expect(secure.setSecureItem).toHaveBeenCalledWith(
      "veyaship.mobile.refresh_token",
      "refresh-1",
    );
    expect(useAuthStore.getState()).toMatchObject({
      token: "access-1",
      refreshToken: "refresh-1",
      hydrated: true,
    });
  });

  it("rotates the refresh token and updates both secure values", async () => {
    await useAuthStore.getState().setSession(firstTokens);
    vi.clearAllMocks();

    const token = await useAuthStore.getState().refreshSession();

    expect(token).toBe("access-2");
    expect(authApi.refreshAuthSession).toHaveBeenCalledWith("refresh-1");
    expect(useAuthStore.getState().refreshToken).toBe("refresh-2");
  });

  it("accepts legacy access-only login responses", async () => {
    await useAuthStore.getState().setSession({
      access_token: "legacy-access",
      token_type: "bearer",
    });

    expect(secure.setSecureItem).toHaveBeenCalledWith(
      "veyaship.mobile.access_token",
      "legacy-access",
    );
    expect(secure.deleteSecureItem).toHaveBeenCalledWith(
      "veyaship.mobile.refresh_token",
    );
    expect(useAuthStore.getState()).toMatchObject({
      token: "legacy-access",
      refreshToken: null,
      hydrated: true,
    });
  });

  it("revokes the backend session and clears both secure values", async () => {
    await useAuthStore.getState().setSession(firstTokens);
    vi.clearAllMocks();

    await useAuthStore.getState().logout();

    expect(device.unregisterRememberedDevice).toHaveBeenCalledWith("access-1");
    expect(authApi.logoutSession).toHaveBeenCalledWith(
      "access-1",
      "device-1",
    );
    expect(secure.deleteSecureItem).toHaveBeenCalledWith(
      "veyaship.mobile.access_token",
    );
    expect(secure.deleteSecureItem).toHaveBeenCalledWith(
      "veyaship.mobile.refresh_token",
    );
    expect(useAuthStore.getState().token).toBeNull();
    expect(useAuthStore.getState().refreshToken).toBeNull();
  });

  it("clears the local session before a slow logout request finishes", async () => {
    await useAuthStore.getState().setSession(firstTokens);
    let finishLogout: (() => void) | undefined;
    authApi.logoutSession.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finishLogout = resolve;
        }),
    );

    const pending = useAuthStore.getState().logout();
    await vi.waitFor(() => {
      expect(useAuthStore.getState().token).toBeNull();
    });
    expect(secure.deleteSecureItem).toHaveBeenCalledWith(
      "veyaship.mobile.access_token",
    );

    finishLogout?.();
    await pending;
  });
});
