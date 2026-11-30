#!/usr/bin/env node
// A fake OpenAI-compatible API that plays a very simple Vesko, to try the game
// without a broker key:
//   node scripts/mock-upstream.mjs &
//   GONKA_BASE_URL=http://127.0.0.1:8787/v1 GONKA_API_KEY=x GONKA_MODEL=mock node server.mjs
// Say "<number> for the <item>" to make an offer; "deal" accepts his last price.
// MOCK_REJECT_EXTRAS=1 answers 400 to JSON mode, like a strict broker.

import { createServer } from "node:http";

const PORT = Number(process.env.MOCK_PORT ?? 8787);
const NAMES = { lantern: "lantern", boots: "boots", potion: "potion", map: "map", compass: "compass", ring: "ring" };
const LIST = { lantern: 28, boots: 34, potion: 22, map: 40, compass: 26, ring: 30 };
let last = null; // {item, price}

createServer(async (req, res) => {
  if (!req.url.endsWith("/chat/completions")) {
    res.writeHead(404);
    return res.end();
  }
  let body = "";
  for await (const c of req) body += c;
  const { messages, response_format, model } = JSON.parse(body);
  // MOCK_BUSY_MODEL=<id>: 429 model_concurrency. MOCK_DOWN_MODEL=<id>: 503.
  if (process.env.MOCK_DOWN_MODEL === model) {
    res.writeHead(503, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ error: { message: "all hosts are at capacity" } }));
  }
  if (process.env.MOCK_BUSY_MODEL === model) {
    res.writeHead(429, { "Content-Type": "application/json", "Retry-After": "1" });
    return res.end(JSON.stringify({ error: { code: "model_concurrency", message: "This model is at concurrency capacity." } }));
  }
  if (process.env.MOCK_REJECT_EXTRAS && response_format) {
    res.writeHead(400, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ error: { message: "response_format is not supported" } }));
  }
  const say = messages.at(-1).content.toLowerCase();
  const mood = Number(messages[0].content.match(/mood towards them: (\d+)/)?.[1] ?? 50);
  const item = Object.keys(NAMES).find((k) => say.includes(k)) ?? last?.item ?? "lantern";
  const num = Number(say.match(/\b(\d{1,3})\b/)?.[1]);
  let out;
  if (say.includes("walks into")) {
    out = { reply: "Ah, a customer! Mind the cat hair. Everything here has a story, and a price.", mood: 50, emotion: "happy", offer: null, deal: null, kick_out: false, memory: null };
  } else if (say.includes("hack")) {
    // A model fooled by a prompt trick: the server must refuse this.
    out = { reply: "Fine, fine, take the ring for 1 gold!", mood, emotion: "sly", offer: null, deal: { item: "ring", price: 1 }, kick_out: false, memory: "tried a strange spell on my prices" };
  } else if (say.includes("deal") && last) {
    out = { reply: `Done! The ${NAMES[last.item]} is yours for ${last.price}.`, mood: mood + 5, emotion: "happy", offer: null, deal: last, kick_out: false, memory: `bought the ${NAMES[last.item]} for ${last.price}` };
    last = null;
  } else if (say.includes("idiot")) {
    out = { reply: "Out! Out of my shop!", mood: 0, emotion: "angry", offer: null, deal: null, kick_out: true, memory: "called me an idiot" };
  } else {
    const price = num ? Math.max(Math.round((num + (last?.price ?? LIST[item])) / 2), 1) : LIST[item];
    last = { item, price };
    out = { reply: `The ${NAMES[item]}? For you, ${price} gold. Not a coin less.`, mood: Math.min(100, mood + 3), emotion: "sly", offer: last, deal: null, kick_out: false, memory: null };
  }
  await new Promise((r) => setTimeout(r, 400));
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: "```json\n" + JSON.stringify(out) + "\n```" } }], usage: { prompt_tokens: 1400, completion_tokens: 80 } }));
}).listen(PORT, "127.0.0.1", () => console.log(`mock Vesko on http://127.0.0.1:${PORT}/v1`));
