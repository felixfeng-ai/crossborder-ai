import { Buffer } from "node:buffer";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * 主对话语音输入第一阶段真实页面验收脚本。
 *
 * 前置：
 * 1. Expo Web 已运行在 APP_URL；
 * 2. 已启动带假麦克风的 Chrome 调试端口（默认 9336）。
 *
 * 脚本只通过真实页面交互触发录音、转写草稿和发送，并在 CDP 层拦截 API 记录请求体。
 */

const cdpPort = Number(process.env.CDP_PORT ?? 9336);
const appUrl = process.env.APP_URL ?? "http://127.0.0.1:8081/";
const apiBase = process.env.API_BASE ?? "http://127.0.0.1:8000";
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(
  process.env.OUT_DIR ??
    path.join(scriptDir, "../../design-previews/2026-12-19-mobile-voice-phase1"),
);
const workspaceId = "99999999-9999-4999-8999-999999999999";
const transcriptAssetId = "88888888-8888-4888-8888-888888888888";
const turnId = "55555555-5555-4555-8555-555555555555";
const rawTranscript = "帮我看看今天的订单，有超时的先处理";
const editedTranscript = "帮我看看今天的订单，有超时的先处理，优先退款";

await mkdir(outDir, { recursive: true });

const targets = await (
  await fetch(`http://127.0.0.1:${cdpPort}/json/list`)
).json();
const target = targets.find((item) => item.type === "page");
if (!target?.webSocketDebuggerUrl) {
  throw new Error("未找到可调试页面，请先启动带 9336 调试端口的 Chrome");
}

const socket = new WebSocket(target.webSocketDebuggerUrl);
const pending = new Map();
let nextId = 1;
const transcriptionRequests = [];
const agentTurnRequests = [];
const consoleErrors = [];
const appOrigin = new URL(appUrl).origin;

const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function localDateParts() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return { year, month, day };
}

function isoAt(hour, minute) {
  const value = new Date();
  value.setHours(hour, minute, 0, 0);
  return value.toISOString();
}

const { year, month, day } = localDateParts();
const businessDate = `${year}-${month}-${day}`;
const primaryId = "11111111-1111-4111-8111-111111111111";

const bootstrap = {
  user_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  display_name: "Felix",
  avatar_url: null,
  contract_version: "1",
  workspaces: [
    {
      id: workspaceId,
      name: "Felix 的工作区",
      type: "personal",
      role: "owner",
    },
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
      commerce: {
        amount: "1284.00",
        currency: "CNY",
        order_count: 2,
        thumbnails: [],
      },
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
  items: [
    {
      id: "plan-decision-1",
      work_item_id: primaryId,
      title: "两个订单\n四小时后超时",
      category: "decision",
      priority_score: 130,
      reason: "供应商尚未揽收，买家说明已写好。",
      expected_action: "等待你确认后由 Agent 执行",
      status: "planned",
    },
  ],
};

const agentTurnDetail = {
  agent_turn_id: turnId,
  status: "running",
  input_type: "voice",
  text: editedTranscript,
  conversation_id: "77777777-7777-4777-8777-777777777777",
  task_status: "running",
  result_summary: null,
  error: null,
  steps: [{ label: "理解你的语音指令", status: "running" }],
  created_work_item_ids: [primaryId],
};

function headerObject(headers = {}) {
  const result = {};
  for (const [key, value] of Object.entries(headers)) {
    result[key.toLowerCase()] = value;
  }
  return result;
}

function jsonResponse(status, payload) {
  const body = JSON.stringify(payload);
  return {
    status,
    headers: [
      { name: "Content-Type", value: "application/json; charset=utf-8" },
      {
        name: "Access-Control-Allow-Origin",
        value: appOrigin,
      },
      {
        name: "Access-Control-Allow-Headers",
        value: "Authorization, Content-Type, Idempotency-Key, X-Request-Id",
      },
      {
        name: "Access-Control-Allow-Methods",
        value: "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      },
      { name: "Vary", value: "Origin" },
    ],
    body,
  };
}

function resolveMockResponse(request) {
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
          value:
            "Authorization, Content-Type, Idempotency-Key, X-Request-Id",
        },
        {
          name: "Access-Control-Allow-Methods",
          value: "GET, POST, PUT, PATCH, DELETE, OPTIONS",
        },
        { name: "Access-Control-Max-Age", value: "600" },
      ],
      body: "",
    };
  }
  if (pathName === "/health") {
    return jsonResponse(200, { status: "ok" });
  }
  if (pathName.endsWith("/bootstrap")) {
    return jsonResponse(200, bootstrap);
  }
  if (pathName.endsWith("/timeline")) {
    return jsonResponse(200, timeline);
  }
  if (pathName.endsWith("/daily-plan")) {
    return jsonResponse(200, dailyPlan);
  }
  if (pathName.endsWith("/commerce-stores")) {
    return jsonResponse(200, [
      {
        channel_type: "shopify",
        channel_id: "e2e-shopify",
        name: "Felix Store",
        status: "active",
      },
    ]);
  }
  if (pathName.endsWith("/audio/transcriptions") && method === "POST") {
    transcriptionRequests.push({
      headers: headerObject(request.headers),
      postData: request.postData ?? "",
      hasFilePart: (request.postData ?? "").includes('name="file"'),
      hasDurationPart: (request.postData ?? "").includes(
        'name="duration_ms"',
      ),
    });
    return jsonResponse(200, {
      asset_id: transcriptAssetId,
      transcript: rawTranscript,
      language: "zh",
      duration_ms: 1200,
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      provider: "doubao",
      model: "seed-asr-flash",
    });
  }
  if (pathName.endsWith("/agent-turns") && method === "POST") {
    agentTurnRequests.push({
      headers: headerObject(request.headers),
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
  if (pathName.includes(`/agent-turns/${turnId}`) && method === "GET") {
    return jsonResponse(200, agentTurnDetail);
  }
  if (pathName.includes("/notifications")) {
    return jsonResponse(200, []);
  }
  if (pathName.includes("/commerce-stores")) {
    return jsonResponse(200, []);
  }
  return jsonResponse(200, {});
}

async function handleRequestPaused(params) {
  try {
    const response = resolveMockResponse(params.request);
    const headers = response.headers.map((item) => ({
      name: item.name,
      value: item.value,
    }));
    await send("Fetch.fulfillRequest", {
      requestId: params.requestId,
      responseCode: response.status,
      responseHeaders: headers,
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
  if (message.method === "Fetch.requestPaused") {
    void handleRequestPaused(message.params);
  }
  if (message.method === "Runtime.exceptionThrown") {
    const details = message.params.exceptionDetails;
    consoleErrors.push(
      `[exception] ${details.text} ${details.exception?.description ?? ""}`,
    );
  }
  if (message.method === "Runtime.consoleAPICalled") {
    if (message.params.type === "error") {
      const text = message.params.args
        .map((arg) => arg.value ?? arg.description ?? "")
        .join(" ");
      consoleErrors.push(`[console.error] ${text}`);
    }
  }
  if (message.method === "Log.entryAdded") {
    if (message.params.entry.level === "error") {
      consoleErrors.push(
        `[log] ${message.params.entry.text} ${message.params.entry.url ?? ""}`,
      );
    }
  }
  if (message.method === "Page.javascriptDialogOpening") {
    consoleErrors.push(
      `[dialog] ${message.params.type}: ${message.params.message}`,
    );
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
      result.exceptionDetails.exception?.description ??
        result.exceptionDetails.text,
    );
  }
  return result.result?.value;
}

async function waitFor(predicate, label, timeoutMs = 60_000) {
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
  await writeFile(
    path.join(outDir, fileName),
    Buffer.from(shot.data, "base64"),
  );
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
  await send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: rect.x,
    y: rect.y,
  });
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

await send("Page.enable");
await send("Runtime.enable");
await send("Log.enable");
await send("Network.enable");
// 先离开旧页面，避免上一轮残留的轮询请求污染本轮控制台错误收集。
await send("Page.navigate", { url: "about:blank" });
await sleep(800);
consoleErrors.length = 0;
await send("Fetch.enable", {
  patterns: [
    {
      urlPattern: `${apiBase}/*`,
      requestStage: "Request",
    },
  ],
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
  () =>
    evaluate(
      `Boolean(document.querySelector('[aria-label="语音输入"]'))`,
    ),
  "首页语音输入入口",
);
await sleep(600);
await screenshot("mobile-home-390.png");

await clickLabel("语音输入");
await waitFor(
  () =>
    evaluate(
      `Boolean(document.querySelector('[aria-label="按住说话"]'))`,
    ),
  "语音按住说话按钮",
);

const holdRect = await elementRect("按住说话");
await send("Input.dispatchMouseEvent", {
  type: "mouseMoved",
  x: holdRect.x,
  y: holdRect.y,
});
await send("Input.dispatchMouseEvent", {
  type: "mousePressed",
  x: holdRect.x,
  y: holdRect.y,
  button: "left",
  clickCount: 1,
});
await waitFor(
  () => evaluate(`document.body.innerText.includes("松开结束")`),
  "录音中状态",
  10_000,
);
await sleep(700);
await screenshot("mobile-recording-390.png");
await send("Input.dispatchMouseEvent", {
  type: "mouseReleased",
  x: holdRect.x,
  y: holdRect.y,
  button: "left",
  clickCount: 1,
});

await waitFor(
  () =>
    evaluate(
      `document.body.innerText.includes("语音已转写，可修改后发送")`,
    ),
  "语音转写草稿条",
);
await sleep(800);
const agentTurnsBeforeConfirm = agentTurnRequests.length;
await screenshot("mobile-transcript-draft-390.png");

const inputValueAfterDraft = await evaluate(`(() => {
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
await send("Input.insertText", { text: editedTranscript });
await sleep(400);
const editedValue = await evaluate(`(() => {
  const el = document.querySelector('[aria-label="给 Veya 发消息"]');
  return el ? el.value : null;
})()`);
await screenshot("mobile-transcript-edited-390.png");

await send("Emulation.setDeviceMetricsOverride", {
  width: 1440,
  height: 900,
  screenWidth: 1440,
  screenHeight: 900,
  deviceScaleFactor: 1,
  mobile: false,
});
await sleep(700);
await screenshot("desktop-transcript-draft-1440.png");
await send("Emulation.setDeviceMetricsOverride", {
  width: 390,
  height: 844,
  screenWidth: 390,
  screenHeight: 844,
  deviceScaleFactor: 2,
  mobile: true,
});
await sleep(500);

const agentTurnsBeforeSend = agentTurnRequests.length;
await clickLabel("发送");
await waitFor(
  () => Promise.resolve(agentTurnRequests.length > 0),
  "确认发送后的 Agent Turn 请求",
  15_000,
);
await sleep(700);
await screenshot("mobile-voice-sent-390.png");

const transcription = transcriptionRequests[0] ?? null;
const turnRequest = agentTurnRequests[0] ?? null;
let turnBody = null;
try {
  turnBody = turnRequest ? JSON.parse(turnRequest.postData) : null;
} catch {
  turnBody = null;
}

const checks = {
  draftShown: await evaluate(
    `document.body.innerText.includes("语音已转写") || location.pathname.includes("/agent/")`,
  ),
  rawTranscriptApplied: inputValueAfterDraft === rawTranscript,
  editedTranscriptApplied: editedValue === editedTranscript,
  didNotAutoCreateTurn:
    agentTurnsBeforeConfirm === 0 && agentTurnsBeforeSend === 0,
  transcriptionUploaded: Boolean(transcription),
  transcriptionHadFilePart: Boolean(transcription?.hasFilePart),
  transcriptionHadDurationPart: Boolean(transcription?.hasDurationPart),
  transcriptionUsedBearerToken:
    transcription?.headers.authorization === "Bearer e2e-access-token",
  transcriptionHadIdempotencyKey: Boolean(
    transcription?.headers["idempotency-key"],
  ),
  oneAgentTurnCreated: agentTurnRequests.length === 1,
  turnInputTypeVoice: turnBody?.input_type === "voice",
  turnUsedEditedText: turnBody?.text === editedTranscript,
  turnKeptAudioAssetId: turnBody?.audio_asset_id === transcriptAssetId,
  turnUsedBearerToken:
    turnRequest?.headers.authorization === "Bearer e2e-access-token",
  turnHadIdempotencyKey: Boolean(turnRequest?.headers["idempotency-key"]),
  noConsoleErrors: consoleErrors.length === 0,
};

const result = {
  capturedAt: new Date().toISOString(),
  appUrl,
  viewport: "390x844@2x",
  checks,
  requests: {
    transcription: transcription
      ? {
          headers: transcription.headers,
          hasFilePart: transcription.hasFilePart,
          hasDurationPart: transcription.hasDurationPart,
          bodyBytes: Buffer.byteLength(transcription.postData, "utf8"),
        }
      : null,
    agentTurn: turnRequest
      ? { headers: turnRequest.headers, body: turnBody }
      : null,
  },
  counts: {
    transcription: transcriptionRequests.length,
    agentTurn: agentTurnRequests.length,
    agentTurnBeforeConfirm: agentTurnsBeforeConfirm,
    agentTurnBeforeSend: agentTurnsBeforeSend,
  },
  consoleErrors,
  screenshots: [
    "mobile-home-390.png",
    "mobile-recording-390.png",
    "mobile-transcript-draft-390.png",
    "mobile-transcript-edited-390.png",
    "desktop-transcript-draft-1440.png",
    "mobile-voice-sent-390.png",
  ],
};

await writeFile(
  path.join(outDir, "acceptance-result.json"),
  `${JSON.stringify(result, null, 2)}\n`,
  "utf8",
);

// 结束前离开业务页面，停止后续轮询，保证脚本可重复执行。
await send("Page.navigate", { url: "about:blank" });
await sleep(200);
socket.close();

console.log(JSON.stringify(result, null, 2));
if (Object.values(checks).some((value) => !value)) {
  process.exitCode = 1;
}
