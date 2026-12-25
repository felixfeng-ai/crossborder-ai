import type { File as ExpoFile } from "expo-file-system";
import { Platform } from "react-native";

export type UploadFileSource = {
  uri: string;
  name: string;
  type: string;
  file?: unknown;
};

type ByteReadableFile = Pick<ExpoFile, "bytes" | "name" | "type">;

/**
 * Expo SDK 58 默认用 expo/fetch 接管全局 fetch，原生上传不能再直接传 { uri } 文件对象。
 * 这个适配对象提供 bytes()，让 expo/fetch 能读取文件，同时保留原始文件名和 MIME 类型。
 */
export function createNativeUploadPart(
  file: ByteReadableFile,
  source: UploadFileSource,
) {
  return {
    name: source.name?.trim() || file.name || "upload.bin",
    type: source.type?.trim() || file.type || "application/octet-stream",
    bytes: () => file.bytes(),
  };
}

/**
 * 统一向 FormData 追加本地文件：
 * - Web 继续使用浏览器 File/Blob；
 * - Android/iOS 使用 expo-file-system 的 File 读取字节，兼容 expo/fetch。
 */
export async function appendUploadFile(
  form: FormData,
  fieldName: string,
  source: UploadFileSource,
) {
  const provided = source.file;

  if (Platform.OS === "web") {
    if (!(provided instanceof Blob)) {
      throw new Error("浏览器端上传缺少原始文件对象");
    }
    form.append(fieldName, provided, source.name);
    return;
  }

  if (provided instanceof Blob) {
    form.append(fieldName, provided, source.name);
    return;
  }

  if (
    provided &&
    typeof provided === "object" &&
    "bytes" in provided &&
    typeof (provided as { bytes?: unknown }).bytes === "function"
  ) {
    form.append(
      fieldName,
      createNativeUploadPart(provided as ByteReadableFile, source) as unknown as Blob,
    );
    return;
  }

  // 仅原生路径上传时再加载原生文件模块，避免普通 API 测试和非上传页面初始化它。
  const { File: ExpoFileRuntime } = await import("expo-file-system");
  const file = new ExpoFileRuntime(source.uri);
  form.append(
    fieldName,
    createNativeUploadPart(file, source) as unknown as Blob,
  );
}
