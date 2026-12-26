import { Buffer } from "node:buffer";
import { spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * 第二阶段真实页面验收：
 * 1) 流式 WebSocket 实时临时字幕 → 松手定稿 → 编辑确认发送；
 * 2) 关闭流式服务后，同一入口自动回退第一阶段批处理接口。
 */

const cdpPort = Number(process.env.CDP_PORT ?? 9336);
const appUrl = process.env.APP_URL ?? "http://127.0.0.1:8081/";
const apiBase = process.env.API_BASE ?? "http://127.0.0.1:8001";
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(
  process.env.OUT_DIR ??
    path.join(scriptDir, "../../design-previews/2026-12-24-mobile-voice-stream-phase2"),
);
const workspaceId = "99999999-9999-4999-8999-999999999999";
const streamAssetId = "99999999-9999-4999-8999-999999999999";
const fallbackAssetId = "88888888-8888-4888-8888-888888888888";
const turnId = "55555555-5555-4555-8555-555555555555";
const streamFinalText = "帮我看看今天的订单，有超时的先处理";
const fallbackText = "批处理兜底成功";
const editedText = "帮我看看今天的订单，有超时的先处理，优先退款";
const appOrigin = new URL(appUrl).origin;
const wsLogPath = path.join(outDir, "ws-server-log.json");

await mkdir(outDir, { recursive: true });
await rm(wsLogPath, { force: true }).catch(() => undefined);
const server = spawn(
  "python",
  [
    "scripts/voice-stream-test-server.py",
    "--port",
    "8001",
    "--log",
    wsLogPath,
  ],
  { cwd: path.resolve(scriptDir, ".."), stdio: "ignore" },
);
process.once("exit", () => {
  try {
    server.kill();
  } catch {
    // 测试服务已经关闭时忽略。
  }
});

async function waitPort(port, timeoutMs = 10_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const ready = await new Promise((resolve) => {
      const socket = net.createConnection({ host: "127.0.0.1", port });
      socket.once("connect", () => {
        socket.destroy();
        resolve(true);
      });
      socket.once("error", () => resolve(false));
    });
    if (ready) return;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error("流式测试服务启动超时");
}

await waitPort(8001);

const targets = await (
  await fetch(`http://127.0.0.1:${cdpPort}/json/list`)
).json();
const target = targets.find((item) => item.type === "page");
if (!target?.webSocketDebuggerUrl) {
  server.kill();
  throw new Error("未找到可调试页面");
}

const socket = new WebSocket(target.webSocketDebuggerUrl);
const pending = new Map();
let nextId = 1;
const ticketRequests = [];
const transcriptionRequests = [];
const agentTurnRequests = [];
const consoleErrors = [];

const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function isoAt(hour, minute) {
  const value = new Date();
  value.setHours(hour, minute, 0, 0);
  return value.toISOString();
}
const now = new Date();
const businessDate = `${now.getFullYear()}-${String(
  now.getMonth() + 1,
).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
const primaryId = "11111111-1111-4111-8111-111111111111";
const bootstrap = {
  user_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  display_name: "Felix",
  avatar_url: null,
  contract_version: "1",
  workspaces: [
    { id: workspaceId, name: "Felix 的工作区", type: "personal", role: "owner" },
  ],
};
const timeline = {
  business_date: businessDate,
  next_cursor: null,
  items: [
    {
      id: primaryId,
      kind: "order_exception",
      title: "两个订单\n四小时后超时",
      summary: "供应商尚未揽收，买家说明已写好。",
      status: "waiting_user",
      priority: "urgent",
      current_step: "等待你决定",
      requires_action: "confirm",
      version: 1,
      due_at: isoAt(23, 59),
      occurred_at: isoAt(9, 42),
    },
  ],
};
const dailyPlan = {
  business_date: businessDate,
  status: "active",
  overview: "今天有 1 件事需要你决定",
  decision_count: 1,
  auto_count: 0,
  monitor_count: 0,
  carryover_count: 0,
  items: [],
};

function headersObject(headers = {}) {
  const result = {};
  for (const [key, value] of Object.entries(headers)) {
    result[key.toLowerCase()] = value;
  }
  return result;
}

function jsonResponse(status, payload) {
  return {
    status,
    headers: [
      { name: "Content-Type", value: "application/json; charset=utf-8" },
      { name: "Access-Control-Allow-Origin", value: appOrigin },
      {
        name: "Access-Control-Allow-Headers",
        value: "Authorization, Content-Type, Idempotency-Key",
      },
      {
        name: "Access-Control-Allow-Methods",
        value: "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      },
      { name: "Vary", value: "Origin" },
    ],
    body: JSON.stringify(payload),
  };
}

function resolveMock(request) {
  const url = new URL(request.url);
  const pathName = url.pathname;
  const method = request.method;
  if (method === "OPTIONS") {
    return {
      status: 204,
      headers: [
        { name: "Access-Control-Allow-Origin", value: appOrigin },
        {
          name: "Access-Control-Allow-Headers",
          value: "Authorization, Content-Type, Idempotency-Key",
        },
        {
          name: "Access-Control-Allow-Methods",
          value: "GET, POST, PUT, PATCH, DELETE, OPTIONS",
        },
      ],
      body: "",
    };
  }
  if (pathName === "/health") return jsonResponse(200, { status: "ok" });
  if (pathName.endsWith("/bootstrap")) return jsonResponse(200, bootstrap);
  if (pathName.endsWith("/timeline")) return jsonResponse(200, timeline);
  if (pathName.endsWith("/daily-plan")) return jsonResponse(200, dailyPlan);
  if (pathName.endsWith("/commerce-stores")) return jsonResponse(200, []);
  if (pathName.endsWith("/notifications")) return jsonResponse(200, []);
  if (pathName.endsWith("/audio/stream-tickets") && method === "POST") {
    ticketRequests.push({
      headers: headersObject(request.headers),
      url: request.url,
    });
    return jsonResponse(200, {
      ticket: "e2e-stream-ticket",
      ws_path: `/ws/mobile/v1/workspaces/${workspaceId}/audio/stream`,
      subprotocol: "veyaship.voice.v1",
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      sample_rate: 16000,
      channels: 1,
      encoding: "pcm_s16le",
      chunk_ms: 100,
      max_duration_ms: 60000,
    });
  }
  if (pathName.endsWith("/audio/transcriptions") && method === "POST") {
    transcriptionRequests.push({
      headers: headersObject(request.headers),
      hasFilePart: (request.postData ?? "").includes('name="file"'),
    });
    return jsonResponse(201, {
      asset_id: fallbackAssetId,
      transcript: fallbackText,
      language: "zh",
      duration_ms: 1200,
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      provider: "aliyun",
      model: "qwen3-asr-flash",
    });
  }
  if (pathName.endsWith("/agent-turns") && method === "POST") {
    agentTurnRequests.push({
      headers: headersObject(request.headers),
      postData: request.postData ?? "",
    });
    return jsonResponse(200, {
      agent_turn_id: turnId,
      status: "pending",
      conversation_id: "77777777-7777-4777-8777-777777777777",
      created_work_item_ids: [primaryId],
      stream_url: null,
      contract_version: "1",
    });
  }
  if (pathName.includes(`/agent-turns/${turnId}`)) {
    return jsonResponse(200, {
      agent_turn_id: turnId,
      status: "running",
      input_type: "voice",
      text: editedText,
      conversation_id: "77777777-7777-4777-8777-777777777777",
      task_status: "running",
      result_summary: null,
      error: null,
      steps: [{ label: "理解你的语音指令", status: "running" }],
      created_work_item_ids: [primaryId],
    });
  }
  return jsonResponse(200, {});
}

async function handlePaused(params) {
  try {
    const response = resolveMock(params.request);
    await send("Fetch.fulfillRequest", {
      requestId: params.requestId,
      responseCode: response.status,
      responseHeaders: response.headers,
      body: Buffer.from(response.body, "utf8").toString("base64"),
    });
  } catch (error) {
    consoleErrors.push(`mock fulfill failed: ${String(error)}`);
  }
}

socket.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (message.id) {
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    if (message.error) entry.reject(new Error(message.error.message));
    else entry.resolve(message.result);
    return;
  }
  if (message.method === "Fetch.requestPaused") void handlePaused(message.params);
  if (message.method === "Runtime.exceptionThrown") {
    consoleErrors.push(
      `[exception] ${message.params.exceptionDetails.text} ${
        message.params.exceptionDetails.exception?.description ?? ""
      }`,
    );
  }
  if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") {
    consoleErrors.push(
      `[console.error] ${message.params.args
        .map((arg) => arg.value ?? arg.description ?? "")
        .join(" ")}`,
    );
  }
  if (message.method === "Log.entryAdded" && message.params.entry.level === "error") {
    consoleErrors.push(
      `[log] ${message.params.entry.text} ${message.params.entry.url ?? ""}`,
    );
  }
  if (message.method === "Page.javascriptDialogOpening") {
    consoleErrors.push(`[dialog] ${message.params.message}`);
    void send("Page.handleJavaScriptDialog", { accept: true });
  }
});

await new Promise((resolve, reject) => {
  socket.addEventListener("open", resolve, { once: true });
  socket.addEventListener("error", reject, { once: true });
});

async function evaluate(expression) {
  const result = await send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(
      result.exceptionDetails.exception?.description ?? result.exceptionDetails.text,
    );
  }
  return result.result?.value;
}

async function waitFor(predicate, label, timeoutMs = 45_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = await predicate();
    if (value) return value;
    await sleep(250);
  }
  throw new Error(`等待超时：${label}`);
}

async function screenshot(fileName) {
  const shot = await send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: false,
  });
  await writeFile(path.join(outDir, fileName), Buffer.from(shot.data, "base64"));
}

async function elementRect(label) {
  const rect = await evaluate(`(() => {
    const el = document.querySelector('[aria-label="${label}"]');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  if (!rect) throw new Error(`未找到控件：${label}`);
  return rect;
}

async function clickLabel(label) {
  const rect = await elementRect(label);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: rect.x, y: rect.y });
  await send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: rect.x,
    y: rect.y,
    button: "left",
    clickCount: 1,
  });
  await send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: rect.x,
    y: rect.y,
    button: "left",
    clickCount: 1,
  });
}

async function pressAndHold(label, holdMs = 900) {
  const rect = await elementRect(label);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: rect.x, y: rect.y });
  await send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: rect.x,
    y: rect.y,
    button: "left",
    clickCount: 1,
  });
  await sleep(holdMs);
  return rect;
}

async function release(rect) {
  await send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: rect.x,
    y: rect.y,
    button: "left",
    clickCount: 1,
  });
}

await send("Page.enable");
await send("Runtime.enable");
await send("Log.enable");
await send("Network.enable");
await send("Page.navigate", { url: "about:blank" });
await sleep(700);
consoleErrors.length = 0;
await send("Fetch.enable", {
  patterns: [{ urlPattern: `${apiBase}/*`, requestStage: "Request" }],
});
await send("Page.addScriptToEvaluateOnNewDocument", {
  source: `
    try {
      localStorage.setItem("veyaship.mobile.access_token", "e2e-access-token");
      localStorage.setItem("veyaship.mobile.workspace_id", ${JSON.stringify(workspaceId)});
    } catch {}
  `,
});
await send("Emulation.setDeviceMetricsOverride", {
  width: 390,
  height: 844,
  screenWidth: 390,
  screenHeight: 844,
  deviceScaleFactor: 2,
  mobile: true,
});
await send("Page.navigate", { url: appUrl });
await waitFor(
  () => evaluate(`Boolean(document.querySelector('[aria-label="语音输入"]'))`),
  "首页语音入口",
);
await sleep(500);

await clickLabel("语音输入");
await waitFor(
  () => evaluate(`Boolean(document.querySelector('[aria-label="按住说话"]'))`),
  "语音说话按钮",
);
const holdRect = await pressAndHold("按住说话", 1100);
await waitFor(
  () => evaluate(`document.body.innerText.includes("帮我看看")`),
  "流式临时字幕",
  15_000,
);
await screenshot("mobile-streaming-partial-390.png");
await release(holdRect);
await waitFor(
  () => evaluate(`document.body.innerText.includes("语音已转写，可修改后发送")`),
  "流式转写草稿",
);
await sleep(500);
const turnsBeforeConfirm = agentTurnRequests.length;
await screenshot("mobile-stream-draft-390.png");

const finalValue = await evaluate(`(() => {
  const el = document.querySelector('[aria-label="给 Veya 发消息"]');
  return el ? el.value : null;
})()`);
await evaluate(`(() => {
  const el = document.querySelector('[aria-label="给 Veya 发消息"]');
  if (!el) return false;
  el.focus();
  el.select();
  return true;
})()`);
await send("Input.insertText", { text: editedText });
await sleep(400);
await clickLabel("发送");
await waitFor(() => Promise.resolve(agentTurnRequests.length > 0), "确认发送");
await sleep(500);

let wsLog = [];
try {
  wsLog = JSON.parse(await readFile(wsLogPath, "utf8"));
} catch {
  wsLog = [];
}
const turnBody = (() => {
  try {
    return JSON.parse(agentTurnRequests[0]?.postData ?? "");
  } catch {
    return null;
  }
})();
const streamTrace = wsLog[0] ?? {};
const ticketsBeforeFallback = ticketRequests.length;
const errorsBeforeFallback = consoleErrors.length;

// 关闭流式服务，验证同一入口自动回退第一阶段批处理。
server.kill();
await sleep(500);
await send("Page.navigate", { url: appUrl });
await waitFor(
  () => evaluate(`Boolean(document.querySelector('[aria-label="语音输入"]'))`),
  "回退首页语音入口",
);
await clickLabel("语音输入");
await waitFor(
  () => evaluate(`Boolean(document.querySelector('[aria-label="按住说话"]'))`),
  "回退语音按钮",
);
const fallbackRect = await pressAndHold("按住说话", 900);
await release(fallbackRect);
await waitFor(
  () =>
    evaluate(
      `document.body.innerText.includes("语音已转写，可修改后发送") &&
       (document.querySelector('[aria-label="给 Veya 发消息"]')?.value || "").includes(${JSON.stringify(
         fallbackText,
       )})`,
    ),
  "批处理兜底草稿",
  30_000,
);
await sleep(400);
await screenshot("mobile-batch-fallback-390.png");
const fallbackValue = await evaluate(`(() => {
  const el = document.querySelector('[aria-label="给 Veya 发消息"]');
  return el ? el.value : null;
})()`);
const unexpectedConsoleErrors = consoleErrors.filter(
  (line) =>
    !line.includes(
      "WebSocket connection to 'ws://127.0.0.1:8001/ws/mobile/v1/",
    ),
);

const checks = {
  streamTicketRequested: ticketsBeforeFallback === 1,
  ticketUsedBearer: ticketRequests.every(
    (item) => item.headers.authorization === "Bearer e2e-access-token",
  ),
  wsPathCorrect: String(streamTrace.path ?? "").includes(
    `/workspaces/${workspaceId}/audio/stream`,
  ),
  wsSubprotocolCorrect:
    String(streamTrace.offered_protocols ?? "").includes("veyaship.voice.v1") &&
    String(streamTrace.offered_protocols ?? "").includes(
      "ticket.e2e-stream-ticket",
    ) &&
    streamTrace.selected_protocol === "veyaship.voice.v1",
  wsReceivedPcm:
    Number(streamTrace.binary_frames ?? 0) >= 2 &&
    Number(streamTrace.pcm_bytes ?? 0) > 0,
  wsPartialSent: streamTrace.partial_sent === true,
  wsFinalSent: streamTrace.final_sent === true && streamTrace.audio_end === true,
  streamDraftApplied: finalValue === streamFinalText,
  didNotAutoCreateTurn: turnsBeforeConfirm === 0 && agentTurnRequests.length === 1,
  voiceTurnUsesEditedText:
    turnBody?.input_type === "voice" &&
    turnBody?.text === editedText &&
    turnBody?.audio_asset_id === streamAssetId,
  fallbackCalledBatch:
    ticketRequests.length === 2 &&
    transcriptionRequests.length === 1 &&
    transcriptionRequests[0]?.hasFilePart === true,
  fallbackDraftVisible: String(fallbackValue ?? "").includes(fallbackText),
  noConsoleErrorsBeforeFallback: errorsBeforeFallback === 0,
  noUnexpectedConsoleErrors: unexpectedConsoleErrors.length === 0,
};

const result = {
  capturedAt: new Date().toISOString(),
  checks,
  counts: {
    ticketRequests: ticketRequests.length,
    transcriptionRequests: transcriptionRequests.length,
    agentTurnRequests: agentTurnRequests.length,
  },
  wsTrace: streamTrace,
  turnBody,
  consoleErrors,
  unexpectedConsoleErrors,
  screenshots: [
    "mobile-streaming-partial-390.png",
    "mobile-stream-draft-390.png",
    "mobile-batch-fallback-390.png",
  ],
};
await writeFile(
  path.join(outDir, "acceptance-result.json"),
  `${JSON.stringify(result, null, 2)}\n`,
  "utf8",
);
await send("Page.navigate", { url: "about:blank" });
await sleep(200);
socket.close();
try {
  server.kill();
} catch {
  // 已关闭时忽略。
}
console.log(JSON.stringify(result, null, 2));
if (Object.values(checks).some((value) => !value)) process.exitCode = 1;
