import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { classify } from "./mock-ai.mjs";

const html = await readFile(new URL("./index.html", import.meta.url));
const ALLOWED_TOPICS = new Set(["delivery", "pricing", "other"]);
const AI_TIMEOUT_MS = 300;

function json(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

async function readJson(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function isValidModelResult(value) {
  return value !== null
    && typeof value === "object"
    && !Array.isArray(value)
    && ALLOWED_TOPICS.has(value.topic)
    && typeof value.draft === "string"
    && value.draft.trim().length > 0;
}

async function handleTriage(request, response) {
  let body;
  try {
    body = await readJson(request);
  } catch {
    return json(response, 400, { status: "invalid_input" });
  }

  if (
    body === null
    || typeof body !== "object"
    || Array.isArray(body)
    || typeof body.text !== "string"
    || body.text.trim().length === 0
  ) {
    return json(response, 400, { status: "invalid_input" });
  }

  try {
    const modelOutput = await classify(body.text.trim(), {
      signal: AbortSignal.timeout(AI_TIMEOUT_MS),
    });
    if (typeof modelOutput !== "string") {
      return json(response, 200, { status: "manual_review", topic: null, draft: null });
    }

    let result;
    try {
      result = JSON.parse(modelOutput);
    } catch {
      return json(response, 200, { status: "manual_review", topic: null, draft: null });
    }

    if (!isValidModelResult(result)) {
      return json(response, 200, { status: "manual_review", topic: null, draft: null });
    }

    return json(response, 200, {
      status: "ready",
      topic: result.topic,
      draft: result.draft.trim(),
    });
  } catch {
    // Включая таймаут и ошибку провайдера: это штатный сценарий ручной проверки.
    return json(response, 200, { status: "manual_review", topic: null, draft: null });
  }
}

export function createAppServer() {
  return createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(html);
      return;
    }
    if (request.method !== "POST" || request.url !== "/api/triage") {
      return json(response, 404, { status: "not_found" });
    }

    try {
      await handleTriage(request, response);
    } catch {
      if (!response.headersSent) {
        json(response, 500, { status: "server_error" });
      }
    }
  });
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  const port = Number(process.env.PORT || 3000);
  createAppServer().listen(port, "127.0.0.1", () => {
    console.log(`Server listening on http://127.0.0.1:${port}`);
  });
}