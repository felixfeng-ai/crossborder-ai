import { beforeEach, describe, expect, it, vi } from "vitest";

const nativeState = vi.hoisted(() => ({
  platform: { OS: "ios" as "ios" | "web" },
  constructedUris: [] as string[],
  bytes: vi.fn(async () => new Uint8Array([7, 8, 9])),
}));

vi.mock("react-native", () => ({
  Platform: nativeState.platform,
}));

vi.mock("expo-file-system", () => ({
  File: class {
    name = "cached-upload.jpeg";
    type = "image/jpeg";

    constructor(uri: string) {
      nativeState.constructedUris.push(uri);
    }

    bytes() {
      return nativeState.bytes();
    }
  },
}));

// Mock 必须先注册，确保 upload-file 使用测试平台与内存文件实现。
// eslint-disable-next-line import/first
import { appendUploadFile, createNativeUploadPart } from "./upload-file";

describe("Expo Fetch 兼容上传文件适配", () => {
  beforeEach(() => {
    nativeState.platform.OS = "ios";
    nativeState.constructedUris.length = 0;
    vi.clearAllMocks();
  });

  it("原生端使用 expo-file-system 字节读取并保留原文件名和 MIME", async () => {
    const append = vi.fn();
    const form = { append } as unknown as FormData;

    await appendUploadFile(form, "file", {
      uri: "file:///cache/4d053848.jpeg",
      name: "商品主图.jpg",
      type: "image/jpeg",
    });

    expect(nativeState.constructedUris).toEqual(["file:///cache/4d053848.jpeg"]);
    expect(append).toHaveBeenCalledTimes(1);

    const [fieldName, part] = append.mock.calls[0] as [
      string,
      { name: string; type: string; bytes: () => Promise<Uint8Array> },
    ];
    expect(fieldName).toBe("file");
    expect(part.name).toBe("商品主图.jpg");
    expect(part.type).toBe("image/jpeg");
    await expect(part.bytes()).resolves.toEqual(new Uint8Array([7, 8, 9]));
  });

  it("复用的 Expo File 对象继续使用调用方传入的文件名和类型", async () => {
    const append = vi.fn();
    const form = { append } as unknown as FormData;
    const bytes = vi.fn(async () => new Uint8Array([1, 2]));

    await appendUploadFile(form, "file", {
      uri: "file:///cache/voice.m4a",
      name: "语音指令.m4a",
      type: "audio/mp4",
      file: {
        name: "cache.m4a",
        type: "audio/mp4",
        bytes,
      },
    });

    const part = append.mock.calls[0]?.[1] as {
      name: string;
      type: string;
      bytes: () => Promise<Uint8Array>;
    };
    expect(part.name).toBe("语音指令.m4a");
    expect(part.type).toBe("audio/mp4");
    await expect(part.bytes()).resolves.toEqual(new Uint8Array([1, 2]));
  });

  it("来源元数据为空时回退到原生文件自带名称和 MIME", async () => {
    const part = createNativeUploadPart(
      {
        name: "cached-upload.jpeg",
        type: "image/jpeg",
        bytes: async () => new Uint8Array([1]),
      },
      {
        uri: "file:///cache/cached-upload.jpeg",
        name: " ",
        type: "",
      },
    );

    expect(part.name).toBe("cached-upload.jpeg");
    expect(part.type).toBe("image/jpeg");
  });

  it("Web 端继续直接上传浏览器 Blob 并附带文件名", async () => {
    nativeState.platform.OS = "web";
    const append = vi.fn();
    const form = { append } as unknown as FormData;
    const file = new Blob(["avatar"], { type: "image/jpeg" });

    await appendUploadFile(form, "file", {
      uri: "blob:avatar",
      name: "avatar.jpg",
      type: "image/jpeg",
      file,
    });

    expect(append).toHaveBeenCalledWith("file", file, "avatar.jpg");
    expect(nativeState.constructedUris).toEqual([]);
  });
});
