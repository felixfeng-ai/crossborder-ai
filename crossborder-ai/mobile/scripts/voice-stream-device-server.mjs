import { Buffer } from "node:buffer";
import { createRequire } from "node:module";
import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * 真机/模拟器验收用本地 BFF mock：HTTP API + 流式 WebSocket 同一端口 8000。
 * 用法：node scripts/voice-stream-device-server.mjs
 */

const require = createRequire(import.meta.url);
const { Server: WebSocketServer } = require("ws");
const port = Number(process.env.DEVICE_MOCK_PORT ?? 8443);
const logPath = path.resolve(
  process.env.DEVICE_MOCK_LOG ??
    "../design-previews/2026-12-24-mobile-voice-stream-phase2/device-server-log.json",
);
mkdirSync(path.dirname(logPath), { recursive: true });

const workspaceId = "99999999-9999-4999-8999-999999999999";
const primaryId = "11111111-1111-4111-8111-111111111111";
const turnId = "55555555-5555-4555-8555-555555555555";
const streamAssetId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const streamFinalText = "帮我看看今天的订单，有超时的先处理";
const businessDate = new Date().toLocaleDateString("sv-SE");

const state = {
  startedAt: new Date().toISOString(),
  loginRequests: [],
  ticketRequests: [],
  websocket: [],
  agentTurnRequests: [],
  transcriptionRequests: [],
  otherRequests: [],
};

function flush() {
  writeFileSync(logPath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
}
flush();

const bootstrap = {
  user_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  display_name: "avdver",
  avatar_url: null,
  contract_version: "1",
  workspaces: [
    {
      id: workspaceId,
      name: "avdver 的工作区",
      type: "personal",
      role: "owner",
    },
  ],
};

const jsonHeaders = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
};

function sendJson(res, status, payload) {
  res.writeHead(status, jsonHeaders);
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
  });
}

function okAnswer(pathname) {
  if (pathname.endsWith("/bootstrap")) return bootstrap;
  if (pathname.endsWith("/timeline")) {
    return { business_date: businessDate, next_cursor: null, items: [] };
  }
  if (pathname.endsWith("/daily-plan")) {
    return {
      business_date: businessDate,
      status: "active",
      overview: "今天没有需要立即决定的事",
      decision_count: 0,
      auto_count: 0,
      monitor_count: 0,
      carryover_count: 0,
      items: [],
    };
  }
  if (pathname.endsWith("/commerce-stores")) return [];
  if (pathname.endsWith("/notifications")) return [];
  if (pathname === "/health") return { status: "ok" };
  return {};
}

const requestHandler = async (req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
  const pathname = url.pathname;
  if (req.method === "OPTIONS") {
    res.writeHead(204, jsonHeaders);
    res.end();
    return;
  }
  const rawBody = await readBody(req);
  const authorization = req.headers.authorization ?? "";
  if (pathname === "/api/v1/auth/login" && req.method === "POST") {
    state.loginRequests.push({
      body: rawBody.toString("utf8"),
    });
    flush();
    sendJson(res, 200, {
      access_token: "device-access-token",
      refresh_token: "device-refresh-token",
      token_type: "bearer",
      expires_in: 3600,
      session_id: "device-session",
    });
    return;
  }
  if (
    pathname.endsWith("/audio/stream-tickets") &&
    req.method === "POST"
  ) {
    state.ticketRequests.push({
      path: pathname,
      authorization,
    });
    flush();
    if (process.env.DEVICE_FORCE_BATCH === "1") {
      sendJson(res, 503, {
        detail: {
          code: "ASR_STREAM_NOT_CONFIGURED",
          message: "流式语音服务尚未配置",
          retryable: false,
        },
      });
      return;
    }
    sendJson(res, 200, {
      ticket: "device-stream-ticket",
      ws_path: `/ws/mobile/v1/workspaces/${workspaceId}/audio/stream`,
      subprotocol: "veyaship.voice.v1",
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      sample_rate: 16000,
      channels: 1,
      encoding: "pcm_s16le",
      chunk_ms: 100,
      max_duration_ms: 60000,
    });
    return;
  }
  if (pathname.endsWith("/audio/transcriptions") && req.method === "POST") {
    state.transcriptionRequests.push({
      hasFilePart: rawBody.includes(Buffer.from('name="file"')),
      bytes: rawBody.length,
    });
    flush();
    sendJson(res, 201, {
      asset_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      transcript: "批处理兜底成功",
      language: "zh",
      duration_ms: 1200,
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      provider: "aliyun",
      model: "qwen3-asr-flash",
    });
    return;
  }
  if (pathname.endsWith("/agent-turns") && req.method === "POST") {
    state.agentTurnRequests.push({
      authorization,
      body: rawBody.toString("utf8"),
    });
    flush();
    sendJson(res, 200, {
      agent_turn_id: turnId,
      status: "pending",
      conversation_id: "77777777-7777-4777-8777-777777777777",
      created_work_item_ids: [primaryId],
      stream_url: null,
      contract_version: "1",
    });
    return;
  }
  if (pathname.includes(`/agent-turns/${turnId}`)) {
    sendJson(res, 200, {
      agent_turn_id: turnId,
      status: "running",
      input_type: "voice",
      text: streamFinalText,
      conversation_id: "77777777-7777-4777-8777-777777777777",
      task_status: "running",
      result_summary: null,
      error: null,
      steps: [{ label: "理解你的语音指令", status: "running" }],
      created_work_item_ids: [primaryId],
    });
    return;
  }
  if (state.otherRequests.length < 30) {
    state.otherRequests.push({ method: req.method, path: pathname });
    flush();
  }
  sendJson(res, 200, okAnswer(pathname));
};

const server = createHttpsServer(
  {
    key: readFileSync(
      process.env.DEVICE_TLS_KEY ??
        "C:\\Users\\siyua\\AppData\\Local\\Temp\\veyaship-device-test\\server-key.pem",
    ),
    cert: readFileSync(
      process.env.DEVICE_TLS_CERT ??
        "C:\\Users\\siyua\\AppData\\Local\\Temp\\veyaship-device-test\\server-cert.pem",
    ),
  },
  requestHandler,
);
const httpServer = createHttpServer(requestHandler);
server.on("tlsClientError", (error) => {
  console.log(`TLS client error: ${error.message}`);
});

const wss = new WebSocketServer({
  noServer: true,
  handleProtocols: (protocols) => {
    const offered = Array.from(protocols);
    return offered.includes("veyaship.voice.v1")
      ? "veyaship.voice.v1"
      : false;
  },
});

const handleUpgrade = (request, socket, head) => {
  if (!request.url?.startsWith("/ws/mobile/v1/")) {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(request, socket, head, (ws) => {
    wss.emit("connection", ws, request);
  });
};
server.on("upgrade", handleUpgrade);
httpServer.on("upgrade", handleUpgrade);

wss.on("connection", (ws, request) => {
  const record = {
    path: request.url,
    offeredProtocols: request.headers["sec-websocket-protocol"] ?? "",
    selectedProtocol: ws.protocol,
    binaryFrames: 0,
    pcmBytes: 0,
    partialSent: false,
    audioEnd: false,
    finalSent: false,
    receivedControl: [],
  };
  state.websocket.push(record);
  flush();
  ws.send(
    JSON.stringify({
      type: "session.ready",
      session_id: "device-stream-session",
      provider: "doubao_stream_asr",
      model: "bigmodel",
      sample_rate: 16000,
      channels: 1,
      encoding: "pcm_s16le",
      chunk_ms: 100,
      max_duration_ms: 60000,
    }),
  );
  ws.on("message", (data, isBinary) => {
    if (isBinary) {
      record.binaryFrames += 1;
      record.pcmBytes += data.length;
      if (record.binaryFrames === 2 && !record.partialSent) {
        record.partialSent = true;
        ws.send(
          JSON.stringify({
            type: "transcript.partial",
            revision: 1,
            text: "帮我看看",
          }),
        );
      }
      flush();
      return;
    }
    let payload;
    try {
      payload = JSON.parse(data.toString("utf8"));
    } catch {
      return;
    }
    record.receivedControl.push(payload.type ?? "unknown");
    if (payload.type === "audio.cancel") {
      flush();
      ws.close();
      return;
    }
    if (payload.type !== "audio.end") {
      flush();
      return;
    }
    record.audioEnd = true;
    ws.send(
      JSON.stringify({
        type: "transcript.final",
        revision: 2,
        transcript: streamFinalText,
        asset_id: streamAssetId,
        language: "zh",
        duration_ms: Math.max(
          1,
          Math.round((record.pcmBytes / 32000) * 1000),
        ),
        expires_at: new Date(Date.now() + 86_400_000).toISOString(),
        provider: "doubao_stream_asr",
        model: "bigmodel",
      }),
    );
    record.finalSent = true;
    flush();
  });
  ws.on("close", () => {
    flush();
  });
});

server.listen(port, "0.0.0.0", () => {
  console.log(`device mock BFF listening on https://127.0.0.1:${port}`);
});
httpServer.listen(8000, "0.0.0.0", () => {
  console.log("device mock BFF listening on http://127.0.0.1:8000");
});
