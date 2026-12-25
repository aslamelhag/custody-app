// ألوان البرنامج الأصلي الستة، والوضع، وحجم الخط. تُحفظ على هذا الجوال وحده.

export const PALETTES = [
  {"id": "emerald", "name": "زمرّدي", "light": {"p": "#0f5f57", "on": "#ffffff", "warn": "#8a5a12", "bg": "#f7f6f2", "card": "#ffffff", "soft": "#eef0ec", "text": "#1c2422", "muted": "#56625e", "line": "#dde0da"}, "dark": {"p": "#6fcdbe", "on": "#08302b", "warn": "#e3b568", "bg": "#121715", "card": "#1b2220", "soft": "#242c29", "text": "#eef2ef", "muted": "#a9b5b0", "line": "#323b38"}},
  {"id": "navy", "name": "كحلي", "light": {"p": "#1f3a68", "on": "#ffffff", "warn": "#9a6b1c", "bg": "#f5f6f9", "card": "#ffffff", "soft": "#e9ecf2", "text": "#18202e", "muted": "#555f70", "line": "#dadfe8"}, "dark": {"p": "#8fb3ea", "on": "#0e1e38", "warn": "#e5bd6a", "bg": "#10141c", "card": "#1a2030", "soft": "#232a3b", "text": "#e9edf5", "muted": "#a3adc0", "line": "#2e3648"}},
  {"id": "burgundy", "name": "عنّابي", "light": {"p": "#7a2335", "on": "#ffffff", "warn": "#2f6f62", "bg": "#f8f4f3", "card": "#ffffff", "soft": "#f0e9e8", "text": "#2a1a1d", "muted": "#6a5558", "line": "#e6dadb"}, "dark": {"p": "#e58a9b", "on": "#3a0f18", "warn": "#7fc7b6", "bg": "#171112", "card": "#231a1c", "soft": "#2d2225", "text": "#f4eced", "muted": "#b9a4a7", "line": "#3c2d30"}},
  {"id": "sand", "name": "رملي", "light": {"p": "#7a5212", "on": "#ffffff", "warn": "#3e5c4e", "bg": "#f8f3ea", "card": "#fffdf8", "soft": "#efe8da", "text": "#2a2216", "muted": "#6b5e4a", "line": "#e7ddcb"}, "dark": {"p": "#e3b568", "on": "#3a2606", "warn": "#8fc2a8", "bg": "#16130e", "card": "#211c15", "soft": "#2a241b", "text": "#f3eee5", "muted": "#b8ad99", "line": "#3a3326"}},
  {"id": "violet", "name": "بنفسجي", "light": {"p": "#4b3b8f", "on": "#ffffff", "warn": "#9a6a1f", "bg": "#f6f5fa", "card": "#ffffff", "soft": "#eceaf4", "text": "#1e1a2e", "muted": "#5d5873", "line": "#e0ddeb"}, "dark": {"p": "#b3a6f0", "on": "#221a4a", "warn": "#e3b568", "bg": "#13121a", "card": "#1e1c29", "soft": "#282535", "text": "#eeecf6", "muted": "#aaa6bf", "line": "#332f45"}},
  {"id": "charcoal", "name": "فحمي", "light": {"p": "#2e3436", "on": "#ffffff", "warn": "#b0602f", "bg": "#f4f4f2", "card": "#ffffff", "soft": "#ebece9", "text": "#1b1e1f", "muted": "#5c6264", "line": "#dedfdc"}, "dark": {"p": "#d7dcdd", "on": "#1b1e1f", "warn": "#eba272", "bg": "#121313", "card": "#1c1e1e", "soft": "#262828", "text": "#ecedec", "muted": "#a7abaa", "line": "#333636"}},
];
export const DEFAULT = { mode: "system", palette: "emerald", scale: 1 };
export const MIN = 0.85, MAX = 1.4;
// لون الدولار في الأصل، ليتميز عن الليرة.
const USD = { light: "#8a5a12", dark: "#e3b568" };
const BAD = { light: "#a5322b", dark: "#f0948c" };
const dark = matchMedia("(prefers-color-scheme: dark)");

export function read() {
  try { return { ...DEFAULT, ...JSON.parse(localStorage.getItem("theme")) }; } catch { return { ...DEFAULT }; }
}

export const tones = (t) => {
  const mode = t.mode === "system" ? (dark.matches ? "dark" : "light") : t.mode;
  return { mode, bad: BAD[mode], usd: USD[mode], ...(PALETTES.find((p) => p.id === t.palette) ?? PALETTES[0])[mode] };
};

export function apply(t = read()) {
  const { mode, ...colors } = tones(t);
  const root = document.documentElement;
  for (const [k, v] of Object.entries(colors)) root.style.setProperty("--" + k, v);
  root.style.setProperty("--s", Math.min(MAX, Math.max(MIN, Number(t.scale) || 1)));
  root.style.colorScheme = mode;
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => { m.content = colors.bg; });
}

export function set(change) {
  const t = { ...read(), ...change };
  localStorage.setItem("theme", JSON.stringify(t));
  apply(t);
  return t;
}

dark.addEventListener("change", () => apply());
