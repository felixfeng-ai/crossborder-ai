import { spawn } from "node:child_process";

/**
 * 命令行调用 mobile-mcp 单个工具：
 *   node scripts/mobile-mcp-call.mjs mobile_list_available_devices
 *   node scripts/mobile-mcp-call.mjs mobile_take_screenshot "{\"device\":\"emulator-5554\"}"
 */

const [toolName, rawArgs = "{}"] = process.argv.slice(2);
if (!toolName) {
  console.error("usage: node scripts/mobile-mcp-call.mjs <tool> [jsonArgs]");
  process.exit(2);
}
const args = JSON.parse(rawArgs);
const androidHome = process.env.ANDROID_HOME || "D:\\Android\\Sdk";
const server = spawn(
  process.platform === "win32" ? "npx.cmd" : "npx",
  ["-y", "@mobilenext/mobile-mcp@latest", "--stdio"],
  {
    stdio: ["pipe", "pipe", "ignore"],
    shell: process.platform === "win32",
    env: {
      ...process.env,
      NODE_NO_WARNINGS: "1",
      MOBILEMCP_LEGACY_ROBOT: process.env.MOBILEMCP_LEGACY_ROBOT || "1",
      ANDROID_HOME: androidHome,
      ANDROID_SDK_ROOT: androidHome,
      PATH: `${androidHome}\\platform-tools;${androidHome}\\emulator;${process.env.PATH ?? ""}`,
    },
  },
);
let buffer = "";
let settled = false;
const finish = (code, payload) => {
  if (settled) return;
  settled = true;
  if (payload !== undefined) {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  }
  try {
    server.kill();
  } catch {
    // 进程已退出。
  }
  process.exit(code);
};
const send = (message) => {
  server.stdin.write(`${JSON.stringify(message)}\n`);
};
server.stdout.on("data", (chunk) => {
  buffer += chunk.toString();
  const lines = buffer.split(/\r?\n/);
  buffer = lines.pop() ?? "";
  for (const line of lines) {
    if (!line.trim()) continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      continue;
    }
    if (message.id === 1) {
      send({ jsonrpc: "2.0", method: "notifications/initialized", params: {} });
      send({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: toolName, arguments: args },
      });
    }
    if (message.id === 2) {
      if (message.error) {
        finish(1, { error: message.error });
      }
      finish(message.result?.isError ? 1 : 0, message.result ?? message);
    }
  }
});
send({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "veyaship-mobile-verify", version: "1.0.0" },
  },
});
setTimeout(() => finish(1, { error: "mobile-mcp timeout" }), 120_000);
