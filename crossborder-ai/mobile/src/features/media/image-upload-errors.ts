type UploadFailure = {
  status?: number;
  message?: string;
};

export type ImageUploadAction = "upload" | "replace";

export type ImageUploadFeedback = {
  title: string;
  message: string;
};

/**
 * 将网络层、代理层和后端返回的图片上传错误统一转换为卖家可执行的中文提示。
 * 代理层 413 通常没有 JSON 响应体，因此不能只依赖服务端 detail。
 */
export function describeImageUploadFailure(
  reason: unknown,
  action: ImageUploadAction = "upload",
): ImageUploadFeedback {
  const failure =
    reason && typeof reason === "object"
      ? (reason as UploadFailure)
      : {};
  const title = action === "upload" ? "上传失败" : "替换失败";
  const fallback =
    action === "upload"
      ? "图片没有加入素材库，请稍后重试。"
      : "原图片没有受影响，请稍后重试。";

  if (failure.status === 401 || failure.status === 403) {
    return {
      title: "登录状态已过期",
      message: "请重新登录后再试，素材库不会发生变化。",
    };
  }
  if (failure.status === 413) {
    return {
      title: "图片文件过大",
      message: "请压缩图片后重试。",
    };
  }
  if (failure.status === 415) {
    return {
      title: "图片格式不支持",
      message: "请选择 JPG、PNG 或 WebP 图片后重试。",
    };
  }
  if (failure.status === 429) {
    return {
      title: "操作过于频繁",
      message: "请稍等片刻后再试。",
    };
  }
  return { title, message: fallback };
}
