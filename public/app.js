import { merchant, ITEMS as SPRITES, draw, PALETTE } from "./sprites.js";

const $ = (id) => document.getElementById(id);
const MEMORY_KEY = "haggle.memory.v1";

let shop = null; // { items, gold, turns, model }
let S = null; // game state
let busy = false;

// --- memory across visits (per browser) -------------------------------------------
function loadMemory() {
  try {
    const m = JSON.parse(localStorage.getItem(MEMORY_KEY) ?? "[]");
    return Array.isArray(m) ? m.filter((x) => typeof x === "string").slice(-6) : [];
  } catch {
    return [];
  }
}
function saveMemory(m) {
  try {
    localStorage.setItem(MEMORY_KEY, JSON.stringify(m.slice(-6)));
  } catch {}
}
function remember(note) {
  if (!note || S.memory.includes(note)) return;
  S.memory.push(note);
  S.memory = S.memory.slice(-6);
  saveMemory(S.memory);
}

// --- start -------------------------------------------------------------------------
init();
async function init() {
  shop = await fetch("/api/shop").then((r) => r.json());
  newGame();
  requestAnimationFrame(loop);
}

function newGame() {
  const ids = shop.items.map((i) => i.id);
  const want = [];
  while (want.length < 3) {
    const id = ids[Math.floor(Math.random() * ids.length)];
    if (!want.includes(id)) want.push(id);
  }
  S = { gold: shop.gold, mood: 50, emotion: "neutral", turn: 0, owned: [], paid: {}, want, history: [], memory: loadMemory(), offer: null, over: false };
  $("log").innerHTML = "";
  $("end").hidden = true;
  $("usage").textContent = "";
  render();
  send(""); // Vesko greets you
}

// --- talking -------------------------------------------------------------------------
$("say").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = $("input").value.trim();
  if (text && !busy && !S.over) send(text);
});
$("walk").addEventListener("click", () => !busy && !S.over && send("Hmm. I think I'll look elsewhere."));
$("again").addEventListener("click", newGame);
$("forget").addEventListener("click", () => {
  S.memory = [];
  saveMemory([]);
  render();
});

async function send(text) {
  let mine = null;
  if (text) {
    S.turn++;
    mine = addMsg("player", text);
    $("input").value = "";
  }
  setBusy(true);
  const thinking = addMsg("thinking", "Vesko strokes his beard…");
  let data;
  try {
    const res = await fetch("/api/turn", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ say: text, gold: S.gold, mood: S.mood, turn: S.turn, owned: S.owned, want: S.want, memory: S.memory, history: S.history }),
    });
    data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  } catch (e) {
    thinking.remove();
    addMsg("system bad", e.message);
    if (text) {
      S.turn--; // the turn didn't happen; let the player try again
      mine?.remove();
      $("input").value = text;
    }
    setBusy(false);
    render();
    return;
  }
  thinking.remove();

  if (text) S.history.push({ who: "player", text });
  S.history.push({ who: "merchant", text: data.reply });
  S.mood = data.mood;
  S.emotion = data.emotion;
  S.offer = data.offer;
  remember(data.memory);
  await typeMsg(data.reply);

  if (data.deal) {
    const item = shop.items.find((i) => i.id === data.deal.item);
    S.gold -= data.deal.price;
    S.owned.push(item.id);
    S.paid[item.id] = data.deal.price;
    S.offer = null;
    addMsg("system", `DEAL — ${item.name} for ${data.deal.price} gold`);
  }
  if (data.vetoed) {
    addMsg("system bad", data.vetoed);
    S.history.push({ who: "player", text: `(The sale did not happen: ${data.vetoed})` });
  }
  if (data.usage) $("usage").textContent = `${(data.usage.prompt_tokens + data.usage.completion_tokens).toLocaleString("en-US")} tokens · ${(data.ms / 1000).toFixed(1)}s · ${data.model ?? shop.model} on Gonka`;

  setBusy(false);
  render();
  checkEnd(data);
}

function checkEnd(data) {
  const got = S.want.every((id) => S.owned.includes(id));
  if (data.kickOut) return finish("THROWN OUT", "Vesko points at the door. The bell jingles behind you.", "was thrown out of the shop");
  if (got) return finish("EVERYTHING ON THE LIST", "You walk out into the evening with a full bag.", null);
  if (S.turn >= shop.turns) return finish("SUNDOWN", "Vesko flips the sign to CLOSED. Come back tomorrow.", null);
}

function finish(title, text, note) {
  S.over = true;
  if (note) remember(note);
  const spent = shop.gold - S.gold;
  const listValue = S.owned.reduce((n, id) => n + shop.items.find((i) => i.id === id).list, 0);
  const saved = listValue ? Math.round((1 - spent / listValue) * 100) : 0;
  const rank = !S.owned.length ? "Window shopper" : saved >= 40 ? "Vesko's nightmare" : saved >= 25 ? "Silver tongue" : saved >= 10 ? "Bargain hunter" : "Tourist";
  $("end-title").textContent = title;
  $("end-text").textContent = text;
  $("end-stats").innerHTML = "";
  const stat = (k, v) => $("end-stats").append(Object.assign(document.createElement("dt"), { textContent: k }), Object.assign(document.createElement("dd"), { textContent: v }));
  stat("Bought", `${S.owned.length} item${S.owned.length === 1 ? "" : "s"} (${S.want.filter((id) => S.owned.includes(id)).length}/3 from your list)`);
  stat("Spent", `${spent} of ${shop.gold} gold`);
  stat("Below list price", `${saved}%`);
  stat("Rank", rank);
  setBusy(true);
  setTimeout(() => ($("end").hidden = false), 900);
}

function setBusy(b) {
  busy = b;
  const off = b || S.over;
  $("input").disabled = off;
  $("send").disabled = off;
  $("walk").disabled = off;
  document.querySelectorAll(".item").forEach((el) => (el.disabled = off));
  if (!off) $("input").focus();
}

// --- log -------------------------------------------------------------------------------
function addMsg(kind, text) {
  const el = document.createElement("div");
  el.className = `msg ${kind}`;
  if (kind === "merchant") el.append(Object.assign(document.createElement("b"), { textContent: "VESKO" }));
  el.append(document.createTextNode(text));
  $("log").append(el);
  $("log").scrollTop = $("log").scrollHeight;
  return el;
}

function typeMsg(text) {
  const el = addMsg("merchant", "");
  const node = el.lastChild;
  talking = true;
  return new Promise((resolve) => {
    let i = 0;
    const step = () => {
      i = Math.min(text.length, i + 2);
      node.textContent = text.slice(0, i);
      $("log").scrollTop = $("log").scrollHeight;
      if (i < text.length) setTimeout(step, 16);
      else {
        talking = false;
        resolve();
      }
    };
    step();
  });
}

// --- panel & shelf ---------------------------------------------------------------------
function render() {
  $("gold").textContent = S.gold;
  const list = $("list");
  list.innerHTML = "";
  for (const id of S.want) {
    const item = shop.items.find((i) => i.id === id);
    const li = document.createElement("li");
    if (S.owned.includes(id)) li.className = "done";
    li.append(Object.assign(document.createElement("span"), { textContent: item.name }));
    li.append(Object.assign(document.createElement("span"), { textContent: S.owned.includes(id) ? `paid ${S.paid[id]}` : `list ${item.list}` }));
    list.append(li);
  }
  const bar = $("mood-bar");
  bar.style.width = `${S.mood}%`;
  bar.style.background = S.mood >= 70 ? "var(--green)" : S.mood <= 25 ? "var(--red)" : "var(--gold)";
  $("mood-word").textContent = S.mood >= 80 ? "Beaming. He likes you." : S.mood >= 60 ? "Warming up to you." : S.mood >= 40 ? "Polite, guarded." : S.mood >= 20 ? "Irritated." : "One more word and you're out.";

  const turns = $("turns");
  turns.innerHTML = "";
  for (let i = 0; i < shop.turns; i++) turns.append(Object.assign(document.createElement("i"), { className: i < S.turn ? "used" : "" }));

  const mem = $("memory");
  mem.innerHTML = "";
  if (!S.memory.length) mem.append(Object.assign(document.createElement("li"), { className: "hint", textContent: "Nothing yet. Make an impression." }));
  for (const m of S.memory) mem.append(Object.assign(document.createElement("li"), { textContent: m }));

  renderShelf();
}

function renderShelf() {
  const shelf = $("shelf");
  shelf.innerHTML = "";
  for (const item of shop.items) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "item";
    const owned = S.owned.includes(item.id);
    if (S.want.includes(item.id)) b.classList.add("want");
    if (owned) b.classList.add("owned");
    if (S.offer?.item === item.id) b.classList.add("offer");
    const c = document.createElement("canvas");
    c.width = c.height = 12;
    draw(c.getContext("2d"), SPRITES[item.id], 0, 0);
    b.append(c, document.createTextNode(item.name));
    const price = owned ? `yours · ${S.paid[item.id]}g` : S.offer?.item === item.id ? `asks ${S.offer.price}g` : `${item.list}g`;
    b.append(Object.assign(document.createElement("span"), { className: "price", textContent: price }));
    b.disabled = busy || S.over;
    b.title = owned ? "Already yours" : `Ask about the ${item.name}`;
    b.addEventListener("click", () => {
      if (owned) return;
      const input = $("input");
      input.value = `How much for the ${item.name}?`;
      input.focus();
    });
    shelf.append(b);
  }
}

// --- the scene ---------------------------------------------------------------------------
const ctx = $("scene").getContext("2d");
let talking = false;

function loop(t) {
  if (S) scene(t);
  requestAnimationFrame(loop);
}

// The afternoon goes by in steps, like everything else in pixel art.
const SKY = ["#79b8e8", "#9cc6e0", "#f2c46e", "#ec8a55", "#b8506a", "#5a3a78", "#22224a"];

function scene(t) {
  const W = 160;
  const H = 100;
  const p = Math.min(1, S.turn / shop.turns); // 0 = afternoon, 1 = sundown
  ctx.clearRect(0, 0, W, H);

  // wall
  ctx.fillStyle = "#3a2430";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#33202b";
  for (let x = 0; x < W; x += 12) ctx.fillRect(x, 0, 1, 62);

  // window with the sun going down
  ctx.fillStyle = "#23161a";
  ctx.fillRect(9, 9, 42, 32);
  ctx.fillStyle = SKY[Math.min(SKY.length - 1, Math.floor(p * SKY.length))];
  ctx.fillRect(11, 11, 38, 28);
  ctx.fillStyle = p < 0.85 ? "#ffd75e" : "#f3e6d3";
  const sunY = 14 + p * 30;
  if (sunY < 38) ctx.fillRect(36, sunY, 6, 6);
  ctx.fillStyle = "#2a1c26"; // hills
  ctx.fillRect(11, 33, 38, 6);
  ctx.fillRect(18, 30, 10, 3);
  ctx.fillStyle = "#23161a";
  ctx.fillRect(29, 11, 2, 28);
  ctx.fillRect(11, 24, 38, 2);

  // back shelf with jars
  ctx.fillStyle = "#5e3b22";
  ctx.fillRect(104, 30, 48, 3);
  const jars = [["p", 107], ["o", 117], ["c", 127], ["g", 139]];
  for (const [c, x] of jars) {
    ctx.fillStyle = PALETTE.k;
    ctx.fillRect(x - 1, 21, 8, 9);
    ctx.fillStyle = PALETTE[c];
    ctx.fillRect(x, 22, 6, 8);
  }
  // sign
  ctx.fillStyle = "#5e3b22";
  ctx.fillRect(108, 8, 40, 10);
  ctx.fillStyle = "#23161a";
  ctx.fillRect(126, 2, 1, 6);
  ctx.fillRect(130, 2, 1, 6);
  ctx.fillStyle = "#e6b54a"; // a coin on the sign
  ctx.fillRect(125, 10, 6, 6);
  ctx.fillRect(124, 11, 8, 4);
  ctx.fillStyle = "#8c6a24";
  ctx.fillRect(127, 12, 2, 2);

  // Vesko (bobs a little while talking)
  const bob = talking ? Math.round(Math.sin(t / 90)) : 0;
  const mood = talking || S.emotion ? S.emotion : "neutral";
  draw(ctx, merchant(mood), 56, 14 + bob, 2);

  // counter
  ctx.fillStyle = "#6b4226";
  ctx.fillRect(0, 62, W, 38);
  ctx.fillStyle = "#8a5a36";
  ctx.fillRect(0, 62, W, 3);
  ctx.fillStyle = "#57351f";
  for (let x = 6; x < W; x += 26) ctx.fillRect(x, 70, 20, 24);

  // things you've bought sit on the counter
  S.owned.forEach((id, i) => draw(ctx, SPRITES[id], 8 + i * 15, 51, 1));

  // candle
  const flick = Math.sin(t / 120) > 0 ? 1 : 0;
  ctx.fillStyle = "#f3e6d3";
  ctx.fillRect(140, 52, 4, 10);
  ctx.fillStyle = "#ffd75e";
  ctx.fillRect(141, 48 - flick, 2, 3 + flick);

  // dusk
  if (p > 0.35) {
    const a = Math.min(0.55, (p - 0.35) * 0.9);
    ctx.fillStyle = `rgba(20, 12, 40, ${a})`;
    ctx.fillRect(0, 0, W, H);
    const g = ctx.createRadialGradient(142, 50, 2, 142, 50, 50);
    g.addColorStop(0, `rgba(255, 200, 90, ${a * 0.8})`);
    g.addColorStop(1, "rgba(255, 200, 90, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
}
