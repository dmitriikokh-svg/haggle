// Pixel art for Haggle, drawn from character maps. All original.

export const PALETTE = {
  k: "#23161a", // outline
  h: "#a8432f", H: "#6e2a1f", // hat
  g: "#e6b54a", // gold
  s: "#e3a679", S: "#b97a52", n: "#c9825a", r: "#d9736a", // skin, shade, nose, blush
  b: "#ece5d8", B: "#b9ae9c", // beard
  e: "#23161a",
  c: "#3e6a4d", C: "#284634", // coat
  y: "#ffd75e", o: "#e0803a", // flame, copper
  l: "#8a5a36", L: "#5e3b22", // leather
  p: "#7cc0ec", P: "#3d7fb3", w: "#ffffff", t: "#a0784b", // potion
  m: "#ead9ab", M: "#b89c66", x: "#c8423a", // paper, ink, red
  u: "#d4a446", U: "#8c6a24", // brass
};

const mirror = (pad, half) => ".".repeat(pad) + "k" + half + [...half].reverse().join("") + "k" + ".".repeat(pad);
const face = (half) => mirror(4, half);

// Vesko, 24×24. Rows 7, 8, 11, 13 and 14 change with his mood.
const BASE = [
  "........kkkkkkkk........",
  "......kkhhhhhhhhkk......",
  ".....khhhhhhhhhhhhk.....",
  ".....khhhhhhhhhhhhk.....",
  ".....kHHHHHgHHHHHHk.....",
  "...kkkkkkkkkkkkkkkkkk...",
  face("sssssss"),
  null, // brows
  null, // eyes
  face("ssssssn"),
  face("Sssssnn"),
  null, // cheeks
  face("sbbbbbb"),
  null, // mouth
  null, // chin
  face("Bbbbbbb"),
  mirror(5, "Bbbbbb"),
  mirror(6, "Bbbbb"),
  mirror(8, "Bbb"),
  mirror(3, "cccccckB"),
  mirror(2, "Cccccccbg"),
  mirror(1, "Cccccccccc"),
  mirror(1, "Cccccccccc"),
  mirror(1, "Cccccccccc"),
];

const MOODS = {
  neutral: { 7: face("ssbbbss"), 8: face("sssesss"), 11: face("ssbbbbb"), 13: face("bbbbkkk"), 14: face("bbbbbbb") },
  happy: { 7: face("sbbbsss"), 8: face("sskkkss"), 11: face("rsbbbbb"), 13: face("bbbkbbb"), 14: face("bbbbkkk") },
  angry: { 7: face("sssbbbs"), 8: face("sssesss"), 11: face("ssbbbbb"), 13: face("bbbbkkk"), 14: face("bbbkbbb") },
  // one eyebrow up, a crooked grin
  sly: {
    6: "....k" + "sssssss" + "ssbbbss" + "k....",
    7: "....k" + "ssbbbss" + "sssssss" + "k....",
    8: face("sssesss"),
    11: face("ssbbbbb"),
    12: "....k" + "sbbbbbb" + "bbbbkbs" + "k....",
    13: "....k" + "bbbbbkk" + "kkkkbbb" + "k....",
    14: face("bbbbbbb"),
  },
};

export function merchant(mood = "neutral") {
  const v = MOODS[mood] ?? MOODS.neutral;
  return BASE.map((row, i) => v[i] ?? row);
}

export const ITEMS = {
  lantern: [
    "....kkkk....",
    "...k....k...",
    "..kkkkkkkk..",
    "..kuyyyyuk..",
    "..kuyooyuk..",
    "..kuyooyuk..",
    "..kuyyyyuk..",
    "..kuyyyyuk..",
    "..kkkkkkkk..",
    "...kuuuuk...",
    "...kkkkkk...",
    "............",
  ],
  boots: [
    "............",
    "..kkkk......",
    "..klllk.....",
    "..klllk.....",
    "..klllk.....",
    "..klllk.....",
    "..kllllkk...",
    "..klllllllk.",
    "..kLLLLLLLk.",
    "..kkkkkkkkk.",
    "............",
    "............",
  ],
  potion: [
    "....kkkk....",
    "....kttk....",
    "....kttk....",
    ".....kk.....",
    "....kppk....",
    "...kppppk...",
    "..kppwpppk..",
    "..kpppppPk..",
    "..kPpppPPk..",
    "..kPPPPPPk..",
    "...kkkkkk...",
    "............",
  ],
  map: [
    "............",
    ".kkkkkkkkkk.",
    ".kmmmmmmmmk.",
    ".kmMmmmxmmk.",
    ".kmmMmmmmmk.",
    ".kmmmMMmmmk.",
    ".kmmmmmMmmk.",
    ".kmxmmmmMmk.",
    ".kmmmmmmmmk.",
    ".kkkkkkkkkk.",
    "............",
    "............",
  ],
  compass: [
    "....kkkk....",
    "...kuuuuk...",
    "..kuUUUUuk..",
    ".kuUmmmmUuk.",
    ".kuUmxmmUuk.",
    ".kuUmmxmUuk.",
    ".kuUmmmmUuk.",
    "..kuUUUUuk..",
    "...kuuuuk...",
    "....kkkk....",
    "............",
    "............",
  ],
  ring: [
    "............",
    ".....kk.....",
    "....kxxk....",
    "...kkkkkk...",
    "..kooooook..",
    "..ko....ok..",
    "..ko....ok..",
    "..ko....ok..",
    "..kooooook..",
    "...kkkkkk...",
    "............",
    "............",
  ],
};

export function draw(ctx, rows, x, y, scale = 1) {
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const c = PALETTE[row[i]];
      if (!c) continue;
      ctx.fillStyle = c;
      ctx.fillRect(x + i * scale, y + j * scale, scale, scale);
    }
  });
}
