import { create } from "zustand";

type OfflineStatusState = {
  activeKey: string | null;
  cachedAt: string | null;
  markFallback: (key: string, cachedAt: string) => void;
  clearFallback: (key: string) => void;
  reset: () => void;
};

/** 记录当前页面是否正在展示离线缓存，供离线提示条读取。 */
export const useOfflineStatusStore = create<OfflineStatusState>((set) => ({
  activeKey: null,
  cachedAt: null,
  markFallback: (key, cachedAt) =>
    set({ activeKey: key, cachedAt }),
  clearFallback: (key) =>
    set((state) =>
      state.activeKey === key
        ? { activeKey: null, cachedAt: null }
        : state,
    ),
  reset: () => set({ activeKey: null, cachedAt: null }),
}));
