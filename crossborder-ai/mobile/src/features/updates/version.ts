export type MobileAppConfig = {
  minimum_version: string;
  recommended_version: string;
  force_update_below: string;
  download_url: string;
};

export type AppUpdateEvaluation = {
  status: "force" | "recommended" | "current";
  canContinue: boolean;
  title: string;
  message: string;
  downloadUrl: string;
};

function parseVersion(value: string) {
  const parts = String(value || "")
    .replace(/^v/i, "")
    .split(".")
    .map((part) => Number(part));
  if (
    parts.length < 1 ||
    parts.some((part) => !Number.isInteger(part) || part < 0)
  ) {
    return [0, 0, 0];
  }
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

/** 比较语义化版本，返回负数、0 或正数。 */
export function compareAppVersion(left: string, right: string) {
  const a = parseVersion(left);
  const b = parseVersion(right);
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return 0;
}

/** 判断当前包是强制更新、建议更新或无需提示。 */
export function evaluateAppUpdate(
  currentVersion: string,
  config: MobileAppConfig,
): AppUpdateEvaluation {
  const forceBelow = config.force_update_below || config.minimum_version;
  if (compareAppVersion(currentVersion, forceBelow) < 0) {
    return {
      status: "force",
      canContinue: false,
      title: "需要更新后才能继续",
      message: "当前版本已停止服务，请安装最新版本继续处理出海工作。",
      downloadUrl: config.download_url,
    };
  }
  if (compareAppVersion(currentVersion, config.recommended_version) < 0) {
    return {
      status: "recommended",
      canContinue: true,
      title: "发现新版本",
      message: "新版包含体验改进和问题修复，你可以在方便时更新。",
      downloadUrl: config.download_url,
    };
  }
  return {
    status: "current",
    canContinue: true,
    title: "",
    message: "",
    downloadUrl: config.download_url,
  };
}
