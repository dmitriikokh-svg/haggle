#!/usr/bin/env node
// Haggle: bargain with an AI merchant. Zero dependencies, Node 22+.
// The model plays the merchant; the server holds the secret prices and has
// the final say on every deal, so no prompt trick can buy a ring for 1 gold.

import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, createReadStream } from "node:fs";
import { join, extname, normalize, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { ITEMS, byId, publicCatalog, systemPrompt, START_GOLD, TURNS } from "./shop.mjs";

const here = dirname(fileURLToPath(import.meta.url));
loadDotEnv(join(here, ".env"));

const cfg = {
  port: Number(process.env.PORT ?? 3000),
  host: process.env.HOST ?? "0.0.0.0",
  baseUrl: (process.env.GONKA_BASE_URL ?? "").replace(/\/+$/, ""),
  apiKey: process.env.GONKA_API_KEY ?? "",
  model: process.env.GONKA_MODEL ?? "",
  // Tried in order when the main model answers "at capacity" (comma-separated).
  fallbackModels: (process.env.GONKA_FALLBACK_MODEL ?? "").split(",").map((m) => m.trim()).filter(Boolean),
  ratePerHour: Number(process.env.RATE_LIMIT_PER_HOUR ?? 150),
  trustProxy: process.env.TRUST_PROXY === "1",
  timeoutMs: Number(process.env.UPSTREAM_TIMEOUT_MS ?? 60_000),
  busyRetries: Number(process.env.BUSY_RETRIES ?? 3),
  maxTokens: Number(process.env.MAX_OUTPUT_TOKENS ?? 1200),
};
for (const [k, env] of [["baseUrl", "GONKA_BASE_URL"], ["apiKey", "GONKA_API_KEY"], ["model", "GONKA_MODEL"]]) {
  if (!cfg[k]) {
    console.error(`Missing ${env}. Copy .env.example to .env.`);
    process.exit(1);
  }
}

// Extras that make answers faster and cleaner: JSON mode and no visible
// reasoning. Not every broker accepts them; on a 400 we drop them for good.
let useExtras = process.env.MODEL_EXTRAS !== "0";

// --- rate limit ----------------------------------------------------------------
const hits = new Map();
function allow(ip) {
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || now - h.start > 3_600_000) {
    hits.set(ip, { start: now, n: 1 });
    return true;
  }
  return ++h.n <= cfg.ratePerHour;
}
setInterval(() => {
  const cutoff = Date.now() - 3_600_000;
  for (const [ip, h] of hits) if (h.start < cutoff) hits.delete(ip);
}, 600_000).unref();

// --- HTTP ----------------------------------------------------------------------
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png" };
const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
};

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    if (req.method === "GET" && url.pathname === "/api/shop") {
      return json(res, 200, { items: publicCatalog(), gold: START_GOLD, turns: TURNS, model: cfg.model });
    }
    if (req.method === "POST" && url.pathname === "/api/turn") return await turn(req, res);
    if (req.method === "GET" || req.method === "HEAD") return serveStatic(url.pathname, res);
    json(res, 405, { error: "Method not allowed" });
  } catch (e) {
    console.error(e);
    if (!res.headersSent) json(res, 500, { error: "Internal error" });
  }
}).listen(cfg.port, cfg.host, () => {
  console.log(`Haggle on http://${cfg.host}:${cfg.port} — model ${cfg.model}${cfg.fallbackModels.length ? ` (fallback ${cfg.fallbackModels.join(", ")})` : ""} via ${cfg.baseUrl}`);
});

// --- one turn of conversation ----------------------------------------------------
const ids = new Set(ITEMS.map((i) => i.id));
const int = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : NaN);

function readState(body) {
  const s = body ?? {};
  const owned = Array.isArray(s.owned) ? [...new Set(s.owned.filter((x) => ids.has(x)))] : [];
  const want = Array.isArray(s.want) ? s.want.filter((x) => ids.has(x)).slice(0, 3) : [];
  const gold = int(s.gold);
  const mood = int(s.mood);
  const turnNo = int(s.turn);
  const memory = Array.isArray(s.memory) ? s.memory.filter((m) => typeof m === "string").map((m) => m.slice(0, 120)).slice(-6) : [];
  const history = Array.isArray(s.history) ? s.history.slice(-16) : [];
  for (const m of history) {
    if (!m || !["player", "merchant"].includes(m.who) || typeof m.text !== "string" || m.text.length > 600) return null;
  }
  const say = typeof s.say === "string" ? s.say.trim() : "";
  if (say.length > 300) return null;
  if (!(gold >= 0 && gold <= START_GOLD) || !(mood >= 0 && mood <= 100) || !(turnNo >= 0 && turnNo <= TURNS)) return null;
  return { owned, want, gold, mood, turn: turnNo, memory, history, say };
}

async function turn(req, res) {
  if (!allow(clientIp(req))) return json(res, 429, { error: "Vesko needs a break. Come back in a while." });
  let state;
  try {
    state = readState(JSON.parse(await readBody(req)));
  } catch {}
  if (!state) return json(res, 400, { error: "Bad request" });

  const messages = [{ role: "system", content: systemPrompt(state) }];
  for (const m of state.history) messages.push({ role: m.who === "player" ? "user" : "assistant", content: m.text });
  messages.push({
    role: "user",
    content: state.say ? `${state.say}\n\n(Answer as Vesko with the JSON object.)` : "(The customer walks into the shop. Greet them as Vesko with the JSON object.)",
  });

  const started = Date.now();
  let out;
  try {
    out = await callModel(messages);
  } catch (e) {
    console.error("model error:", e.message);
    return json(res, 502, { error: e.userMessage ?? "Vesko is lost in thought. Try again." });
  }

  const raw = parseJson(out.content);
  if (!raw || typeof raw.reply !== "string") {
    console.error("unparseable reply:", String(out.content).slice(0, 300));
    return json(res, 502, { error: "Vesko mumbles something unintelligible. Try again." });
  }
  json(res, 200, { ...referee(raw, state), usage: out.usage, model: out.model, ms: Date.now() - started });
}

// The model proposes, the server decides.
function referee(raw, state) {
  const result = {
    reply: raw.reply.replace(/\s+/g, " ").trim().slice(0, 500),
    emotion: ["happy", "neutral", "angry", "sly"].includes(raw.emotion) ? raw.emotion : "neutral",
    mood: clamp(int(raw.mood), state.mood - 20, state.mood + 20, state.mood),
    offer: null,
    deal: null,
    vetoed: null,
    kickOut: false,
    memory: typeof raw.memory === "string" && raw.memory.trim() ? raw.memory.trim().slice(0, 120) : null,
  };
  result.mood = Math.max(0, Math.min(100, result.mood));
  result.kickOut = raw.kick_out === true || result.mood <= 0;

  const offer = raw.offer;
  if (offer && ids.has(offer.item) && int(offer.price) > 0 && !state.owned.includes(offer.item)) {
    // Asking prices below the minimum don't stand either.
    result.offer = { item: offer.item, price: Math.max(int(offer.price), byId[offer.item].floor) };
  }

  const deal = raw.deal;
  if (deal && ids.has(deal.item)) {
    const item = byId[deal.item];
    const price = int(deal.price);
    if (state.owned.includes(item.id)) result.vetoed = `You already own the ${item.name}.`;
    else if (!(price >= item.floor)) result.vetoed = `Vesko looks at the coins again and shakes his head. "No, no. I misspoke. Not for ${price}."`;
    else if (price > state.gold) result.vetoed = `You count your purse: ${state.gold} gold. Not enough for ${price}.`;
    else result.deal = { item: item.id, price };
    if (result.vetoed) result.memory = null; // don't remember a sale that didn't happen
  }
  return result;
}

function clamp(v, lo, hi, fallback) {
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
}

function parseJson(text) {
  if (typeof text !== "string") return null;
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

async function callModel(messages) {
  const models = [cfg.model, ...cfg.fallbackModels];
  let idx = 0;
  let rounds = 1;
  for (let attempt = 1; ; attempt++) {
    const model = models[idx];
    const body = { model, messages, temperature: 0.8, max_tokens: cfg.maxTokens };
    if (useExtras) {
      body.response_format = { type: "json_object" };
      body.chat_template_kwargs = { enable_thinking: false, thinking: false };
    }
    const ctrl = AbortSignal.timeout(cfg.timeoutMs);
    let res;
    try {
      res = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: "POST",
        signal: ctrl,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` },
        body: JSON.stringify(body),
      });
    } catch (e) {
      throw Object.assign(new Error(e.message), { userMessage: e.name === "TimeoutError" ? "Vesko took too long to answer. Try again." : "Can't reach the model API." });
    }
    if (res.ok) {
      const data = await res.json();
      return { content: data.choices?.[0]?.message?.content ?? "", usage: data.usage ?? null, model };
    }
    const detail = (await res.text().catch(() => "")).slice(0, 500);
    console.error(`upstream ${res.status} (attempt ${attempt}): ${detail}`);
    let code = "";
    let reason = "";
    try {
      ({ code = "", message: reason = "" } = JSON.parse(detail)?.error ?? {});
    } catch {}
    if ((res.status === 400 || res.status === 422) && useExtras) {
      console.error("broker rejected JSON mode / thinking switch; continuing without them");
      useExtras = false;
      continue;
    }
    // "This model is at concurrency capacity" (429) or "all hosts are at
    // capacity" (503): try the next model, then wait and go round again.
    const busy = (res.status === 429 && code === "model_concurrency") || res.status === 502 || res.status === 503 || res.status === 504;
    if (busy && idx < models.length - 1) {
      idx++;
      console.error(`${model} is busy; asking ${models[idx]} instead`);
      continue;
    }
    if (busy && rounds < cfg.busyRetries) {
      rounds++;
      idx = 0;
      await new Promise((r) => setTimeout(r, Math.min(Math.max(Number(res.headers.get("retry-after")) || 3, 2), 10) * 1000));
      continue;
    }
    reason = reason.split(/(?<=\.)\s/)[0];
    const userMessage =
      busy ? "Every model is busy right now. Try again in a minute."
      : res.status === 429 ? "Too many requests to the model. Try again in a minute."
      : res.status === 402 ? "The shop's token purse is empty."
      : `The model API returned ${res.status}${reason ? `: ${reason}` : ""}.`;
    throw Object.assign(new Error(`upstream ${res.status}`), { userMessage });
  }
}

function clientIp(req) {
  if (cfg.trustProxy) {
    const fwd = req.headers["x-forwarded-for"];
    if (fwd) return String(fwd).split(",")[0].trim();
  }
  return req.socket.remoteAddress ?? "?";
}

async function readBody(req, limit = 32_768) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new Error("too large");
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function json(res, status, obj) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", ...SECURITY_HEADERS });
  res.end(JSON.stringify(obj));
}

function serveStatic(pathname, res) {
  const rel = normalize(decodeURIComponent(pathname === "/" ? "/index.html" : pathname)).replace(/^(\.\.[/\\])+/, "");
  const root = join(here, "public");
  const file = join(root, rel);
  if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) return json(res, 404, { error: "Not found" });
  res.writeHead(200, { "Content-Type": MIME[extname(file)] ?? "application/octet-stream", "Cache-Control": "no-cache", ...SECURITY_HEADERS });
  createReadStream(file).pipe(res);
}

function loadDotEnv(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}
