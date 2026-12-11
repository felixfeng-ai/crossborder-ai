/**
 * 只有 JSON 字符串才允许自动补 Content-Type。
 * React Native 的 FormData 可能来自另一运行上下文，不能依赖 instanceof。
 */
export function shouldApplyJsonContentType(body: unknown): body is string {
  return typeof body === "string";
}
