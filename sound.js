// أصوات الأصل بقواعدها: الطقم والعلوّ وطقمي الخاص، ومتى يُسمع كل صوت.
import { LIBRARY } from "./sound-library.js";

export const EVENTS = { tap: "لمسة زر", move: "الانتقال", open: "فتح", close: "إغلاق", success: "نجاح", error: "خطأ" };
export const PACKS = [
  ["water", "مائي", "قطرات ماء"], ["glass", "زجاجي", "رنين كؤوس"], ["calm", "هادئ", "يكاد لا يُسمع"],
  ["buttons", "أزرار", "نقرات واضحة"], ["strings", "وتري", "نقر أوتار"], ["custom", "طقمي الخاص", "ما تختاره من الخزانة"],
  ["none", "بلا أصوات", "التطبيق صامت"],
];
const GAP = 150;
const names = Object.keys(EVENTS);
const known = new Set([
  ...LIBRARY.flatMap(([, list]) => list.map((n) => "lib_" + n)),
  ...PACKS.slice(0, 5).flatMap(([id]) => names.map((e) => `ui_${id}_${e}`)),
]);
// نغمات الأصل OGG، وقد لا يفهمها الآيفون، فهي هنا MP3.
export const fileOf = (raw) => `sounds/${raw}.${raw.startsWith("lib_jingles_") ? "mp3" : "wav"}`;

/** ما لا يُعرف يرجع إلى الافتراضي، فلا يبقى التطبيق بلا صوت بسبب قيمة قديمة. */
export function clean(s) {
  const volume = Number(s?.volume ?? 0.5);
  return {
    pack: PACKS.some(([id]) => id === s?.pack) ? s.pack : "water",
    volume: Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 0.5,
    custom: Object.fromEntries(Object.entries(s?.custom ?? {}).filter(([k, v]) => k in EVENTS && known.has(v))),
  };
}
/** ما لم يُختر في «طقمي الخاص» يُسمع من المائي. */
export const rawFor = (s, event) => (s.pack === "custom" ? s.custom[event] ?? "ui_water_" + event : `ui_${s.pack}_${event}`);
/** أول اختيار لطقمي الخاص يبدأ من الطقم الحالي، فلا تتغير بقية المواضع فجأة. */
export function withCustom(s, event, raw) {
  const from = s.pack === "none" ? { ...s, pack: "water" } : s;
  const base = s.pack === "custom" ? s.custom : Object.fromEntries(names.map((e) => [e, rawFor(from, e)]));
  return { ...s, pack: "custom", custom: { ...base, [event]: raw } };
}

let now;
export function read() {
  if (now) return now;
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem("sounds")); } catch { /* الافتراضي */ }
  return (now = clean(saved ?? (localStorage.getItem("sound") === "off" ? { pack: "none" } : null)));
}
export function set(change) {
  now = clean({ ...read(), ...change });
  localStorage.setItem("sounds", JSON.stringify(now));
  warmUp();
}

// الآيفون يتجاهل علوّ <audio>، فيُضبط العلوّ في مشغّل الويب.
let ctx;
const clips = new Map();
function clip(raw) {
  if (!clips.has(raw)) {
    const work = fetch(fileOf(raw)).then((r) => { if (!r.ok) throw new Error(raw); return r.arrayBuffer(); })
      .then((b) => new OfflineAudioContext(2, 1, 44100).decodeAudioData(b));
    work.catch(() => clips.delete(raw));
    clips.set(raw, work);
  }
  return clips.get(raw);
}
/** تُجهَّز عند الفتح، كي لا يتأخر أول صوت. */
export function warmUp() {
  if (read().pack !== "none") for (const e of names) clip(rawFor(now, e)).catch(() => {});
}
export async function playRaw(raw, volume) {
  try {
    if (!ctx) {
      if (navigator.audioSession) navigator.audioSession.type = "ambient"; // لا يوقف ما يسمعه، ويسكت مع زر الصامت.
      ctx = new AudioContext();
    }
    if (ctx.state !== "running") ctx.resume().catch(() => {});
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = await clip(raw);
    gain.gain.value = volume;
    source.connect(gain).connect(ctx.destination);
    source.start();
  } catch { /* الصوت زينة، فلا يوقف شيئًا. */ }
}

let last = -GAP;
export function play(event) {
  const s = read();
  if (s.pack === "none" || s.volume <= 0) return;
  const t = performance.now();
  // لمسة زر تنقل إلى شاشة أخرى تُسمع مرة واحدة. والنجاح والخطأ يُسمعان دائمًا.
  if (event !== "success" && event !== "error" && t - last < GAP) return;
  playRaw(rawFor(s, event), s.volume);
  last = performance.now(); // بعد التشغيل، لأن تجهيز المشغّل أول مرة قد يطول.
}
/** المعاينة تُسمع ولو كان العلوّ خافتًا جدًّا، لأنه طلبها بنفسه. */
export const hear = (raw) => playRaw(raw, Math.max(0.3, read().volume));

let timers = [];
/** يُسمع الطقم كله متتابعًا عند اختياره. */
export function preview(pack) {
  timers.forEach(clearTimeout);
  timers = [];
  if (pack === "none") return;
  const [first, ...rest] = names.map((e) => rawFor({ ...read(), pack }, e));
  hear(first); // داخل اللمسة نفسها، وإلا رفضه الآيفون.
  timers = rest.map((raw, i) => setTimeout(() => hear(raw), (i + 1) * 450));
}
