// منطق العهدة بلا واجهة ولا شبكة، ليُختبر وحده.

export const KINDS = { normal: "", transfer: "تحويل داخلي", exchange: "تصريف عملة" };
export const MAX_STATEMENT = 500;
const BAD_NAME = /[\[\]:*?\/\\']/;

export const newId = () => crypto.randomUUID().replaceAll("-", "").slice(0, 16);

export function latinDigits(text) {
  return String(text)
    .replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x660)
    .replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 0x6f0)
    .replaceAll("٫", ".")
    .replace(/[٬،,\s]/g, "");
}

/** المبلغ بالقروش عددًا صحيحًا، أو null إن لم يكن مبلغًا صحيحًا. */
export function toCents(text) {
  const clean = latinDigits(text);
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(clean)) return null;
  const [whole, part = ""] = clean.split(".");
  const cents = Number(whole) * 100 + Number(part.padEnd(2, "0"));
  return cents > 0 ? cents : null;
}

/** 100000 ← «1,000»، و35050 ← «350.50». */
export function money(cents) {
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+$)/g, ",");
  const part = abs % 100;
  return (cents < 0 ? "-" : "") + whole + (part ? "." + String(part).padStart(2, "0") : "");
}

/** بخانتين دائمًا وبعلامة ناقص واضحة، كما تُعرض المبالغ في الأصل. */
export const shown = (cents) => (cents < 0 ? "−" : "") + money(Math.abs(cents)).split(".")[0] + "." + String(Math.abs(cents) % 100).padStart(2, "0");
export const signed = (cents) => (cents > 0 ? "+" : "") + shown(cents);

export function localDate(now = new Date()) {
  const two = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

export function custodyNameError(name, others) {
  const n = name.trim();
  if (!n) return "اكتب اسم العهدة.";
  if (n.length > 31) return "الاسم أطول من 31 حرفًا.";
  if (BAD_NAME.test(n)) return "الاسم فيه رمز لا يقبله الإكسيل.";
  if (others.some((o) => o.trim() === n)) return "توجد عهدة بهذا الاسم.";
  return null;
}

/** سعر التصريف بخانتين، أو null إن لم يكتمل المبلغان. */
export function exchangeRate(paid, got) {
  const p = toCents(paid), g = toCents(got);
  return p && g ? (Math.round((g / p) * 100) / 100).toFixed(2) : null;
}

/** الليرة والدولار ظاهرتان في كل عملية، ولو سُجّلت العهدة بعملة واحدة. */
export const offered = (currencies) => [...currencies, ...["ليرة", "دولار"].filter((x) => !currencies.some((y) => y.includes(x)))];

export function currencyError(name, others) {
  const n = name.trim();
  if (!n) return "اكتب اسم العملة.";
  if (n.length > 20) return "اسم العملة أطول من 20 حرفًا.";
  if (/[،,]/.test(n)) return "اكتب عملة واحدة في كل مرة.";
  if (others.includes(n)) return "هذه العملة موجودة.";
  if (others.length >= 8) return "أقصى عدد للعملات 8.";
  return null;
}

// --- خانات يضيفها صاحب العهدة فوق الأساسية ---

export const FIELD_TYPES = { text: "كتابة", number: "رقم", list: "اختيار من قائمة" };
export const MAX_FIELDS = 12;
const BASE_FIELDS = ["التاريخ", "البيان", "قبض", "دفع", "المبلغ", "العملة", "النوع", "الرصيد", "المعرّف"];

/** خانة جاهزة للحفظ، أو سبب رفضها. */
export function makeField({ name, type = "text", options = "" }, others) {
  const n = name.trim().replace(/\s+/g, " ");
  if (!n) return { error: "اكتب اسم الخانة." };
  if (n.length > 30) return { error: "اسم الخانة أطول من 30 حرفًا." };
  if (BASE_FIELDS.includes(n)) return { error: `«${n}» موجودة في كل عهدة أصلًا.` };
  if (others.some((f) => f.name === n)) return { error: "توجد خانة بهذا الاسم." };
  if (others.length >= MAX_FIELDS) return { error: `أقصى عدد للخانات ${MAX_FIELDS}.` };
  const list = [...new Set(options.split("\n").map((x) => x.trim()).filter(Boolean))];
  if (type === "list" && list.length < 2) return { error: "اكتب خيارين على الأقل، كل خيار في سطر." };
  return { field: { name: n, type, ...(type === "list" ? { options: list } : {}) } };
}

/** ما كُتب في الخانات، بلا الفارغ منها. */
export function cleanExtra(extra, fields) {
  const out = {};
  for (const [name, value] of Object.entries(extra ?? {})) {
    let v = String(value ?? "").trim();
    if (!v) continue;
    if (fields.find((f) => f.name === name)?.type === "number") {
      v = latinDigits(v);
      if (!/^-?\d{1,12}(\.\d{1,4})?$/.test(v)) return { error: `اكتب في «${name}» رقمًا.` };
      v = String(Number(v));
    }
    if (v.length > 200) return { error: `ما في «${name}» أطول من 200 حرف.` };
    out[name] = v;
  }
  return { extra: out };
}

const extraOf = (e) => Object.entries(e.extra ?? {}).filter(([, v]) => v !== "").sort(([a], [b]) => (a < b ? -1 : 1));

/** أعمدة الجدول الزائدة لهذه العملية: خانات العهدة، وما بقي فيها من خانة أُزيلت. */
export const sheetFields = (e, fields = []) => [
  ...fields.map((f) => ({ name: f.name, number: f.type === "number" })),
  ...extraOf(e).filter(([n]) => !fields.some((f) => f.name === n)).map(([name]) => ({ name })),
];

export function entryError(e) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) return "اختر التاريخ.";
  if (!e.cents) return "اكتب المبلغ رقمًا صحيحًا.";
  if (e.kind === "exchange") {
    if (!e.toCents) return "اكتب المبلغ الذي استلمته.";
    if (!e.toCurrency) return "أضف العملة الثانية أولًا.";
    if (e.currency === e.toCurrency) return "اختر عملتين مختلفتين.";
  } else if (!e.statement.trim()) return "اكتب البيان.";
  if (e.statement.length > MAX_STATEMENT) return `البيان أطول من ${MAX_STATEMENT} حرف.`;
  return null;
}

/** العملية كما تُكتب في الجدول: سطر واحد، وللتصريف سطران. */
export function rowsOf(e) {
  const row = (id, direction, cents, currency) => ({
    id, date: e.date, statement: statementOf(e),
    receive: direction === "receive" ? cents / 100 : "",
    pay: direction === "pay" ? cents / 100 : "",
    currency, kind: KINDS[e.kind],
  });
  const extra = extraOf(e).length ? { extra: Object.fromEntries(extraOf(e)) } : {};
  if (e.kind === "exchange") {
    return [{ ...row(e.id + "#1", "pay", e.cents, e.currency), ...extra }, row(e.id + "#2", "receive", e.toCents, e.toCurrency)];
  }
  return [{ ...row(e.id, e.direction, e.cents, e.currency), ...extra }];
}

export function statementOf(e) {
  if (e.statement.trim() || e.kind !== "exchange") return e.statement.trim();
  return `تصريف ${money(e.cents)} ${e.currency}`;
}

/** الرصيد والوارد والمصروف لكل عملة. والتحويل الداخلي يغيّر الرصيد وحده. */
export function summary(entries, currencies) {
  const all = new Map(currencies.map((c) => [c, { currency: c, balance: 0, income: 0, spent: 0, transfers: 0 }]));
  for (const e of entries) {
    for (const r of rowsOf(e)) {
      if (!all.has(r.currency)) all.set(r.currency, { currency: r.currency, balance: 0, income: 0, spent: 0, transfers: 0 });
      const s = all.get(r.currency);
      const got = Math.round((r.receive || 0) * 100);
      const paid = Math.round((r.pay || 0) * 100);
      s.balance += got - paid;
      if (e.kind === "transfer") s.transfers += got - paid;
      else { s.income += got; s.spent += paid; }
    }
  }
  return [...all.values()];
}

export function amountText(e) {
  return e.kind === "exchange"
    ? `${money(e.cents)} ${e.currency} ← ${money(e.toCents)} ${e.toCurrency}`
    : `${money(e.cents)} ${e.currency}`;
}

export function telegramText(e) {
  return [`التاريخ: ${e.date}`, `المبلغ: ${amountText(e)}`, statementOf(e), ...extraOf(e).map(([n, v]) => `${n}: ${v}`)].join("\n");
}

/** ما قُرئ من الجدول يعود عمليات. وما لم يُفهم يُعدّ ولا يُخمَّن. */
export function entriesFromRows(tabs) {
  const entries = [];
  let skipped = 0;
  for (const tab of tabs) {
    const groups = new Map();
    for (const r of tab.rows) {
      const id = String(r.id).split("#")[0];
      groups.set(id, [...(groups.get(id) ?? []), r]);
    }
    for (const [id, rows] of groups) {
      const cents = (v) => Math.round(Number(v || 0) * 100);
      const kind = Object.keys(KINDS).find((k) => KINDS[k] === rows[0].kind) ?? "normal";
      const base = { id, tab: tab.name, date: String(rows[0].date), statement: String(rows[0].statement), kind, extra: Object.assign({}, ...rows.map((r) => r.extra)) };
      let e;
      if (kind === "exchange") {
        const out = rows.find((r) => cents(r.pay) > 0);
        const got = rows.find((r) => cents(r.receive) > 0);
        if (rows.length === 2 && out && got) {
          e = { ...base, direction: "pay", cents: cents(out.pay), currency: out.currency, toCents: cents(got.receive), toCurrency: got.currency };
        }
      } else if (rows.length === 1 && (cents(rows[0].receive) > 0) !== (cents(rows[0].pay) > 0)) {
        const receive = cents(rows[0].receive) > 0;
        e = { ...base, direction: receive ? "receive" : "pay", cents: cents(receive ? rows[0].receive : rows[0].pay), currency: String(rows[0].currency) };
      }
      if (e && !entryError(e)) entries.push(e); else skipped += rows.length;
    }
  }
  return { entries, skipped };
}

// --- الروابط ---

function url(text) {
  try {
    const u = new URL(text.trim());
    return u.protocol === "https:" ? u : null;
  } catch { return null; }
}

export function sheetIdOf(text) {
  const u = url(text);
  return (u?.hostname === "docs.google.com" && u.pathname.match(/\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]{20,})/)?.[1]) || null;
}

export function scriptUrlOf(text) {
  const u = url(text);
  return u?.hostname === "script.google.com" && /^\/(a\/macros\/[^/]+|macros)\/s\/[\w-]+\/exec$/.test(u.pathname) ? u.origin + u.pathname : null;
}

/** ربط الجدول لجهاز آخر. فيه المفتاح، فلا يُعرض إلا رمزًا مربّعًا على شاشة صاحبه. */
export const packSheet = ({ id, key, script }) => btoa(JSON.stringify([id, key, script])).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

export function unpackSheet(text) {
  try {
    const code = String(text).trim().split("#/got/").pop();
    const [id, key, link] = JSON.parse(atob(code.replaceAll("-", "+").replaceAll("_", "/")));
    const script = scriptUrlOf(link);
    if (!/^[\w-]{20,}$/.test(id) || !/^[0-9a-f]{32}$/.test(key) || !script) return null;
    return { id, key, script, link: `https://docs.google.com/spreadsheets/d/${id}/edit` };
  } catch { return null; }
}

export const FORM_ROLES = {
  fixed: "ثابت كما هو", date: "التاريخ", amount: "المبلغ", currency: "العملة", kind: "النوع (قبض أو دفع)",
  statement: "البيان", custody: "اسم العهدة", ask: "أختاره كل مرة", skip: "اتركه فارغًا",
};

/** رابط الاستمارة. وإن كان «معبّأً مسبقًا» عُرفت أسئلته من الأجوبة التجريبية التي فيه. */
export function parseForm(text, currencies = [], names = []) {
  const u = url(text);
  if (!u) return { error: "ألصق رابطًا كاملًا يبدأ بـ https." };
  const google = u.hostname === "docs.google.com" && u.pathname.startsWith("/forms/");
  if (google && /\/edit$/.test(u.pathname)) return { error: "هذا رابط تحرير الاستمارة. ألصق رابط التعبئة." };
  if (!google || !/\/viewform$/.test(u.pathname)) return { form: { link: u.href, fields: [] } };
  const fields = [];
  for (const [key, sample] of u.searchParams) {
    if (!/^(entry\.\d+(_\w+)?|emailAddress)$/.test(key)) continue;
    const part = key.match(/^(entry\.\d+)_(year|month|day)$/);
    if (part) {
      const found = fields.find((f) => f.key === part[1]);
      if (found) found.sample += "-" + sample;
      else fields.push({ key: part[1], split: true, sample, role: "date" });
      continue;
    }
    fields.push({ key, sample, role: guessRole(sample, currencies, names) });
  }
  return { form: { link: u.origin + u.pathname, fields, words: {} } };
}

function guessRole(sample, currencies, names) {
  if (names.includes(sample.trim())) return "x:" + sample.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(sample)) return "date";
  if (toCents(sample)) return "amount";
  if (/^(قبض|دفع|صرف|وارد|مصروف)$/.test(sample)) return "kind";
  if (currencies.some((c) => sample.includes(c))) return "currency";
  if (sample.trim() === "البيان") return "statement";
  return "fixed";
}

/** التحويل الداخلي لا يُرسل إلى الاستمارة، كما في الأصل. */
export const formApplies = (e) => e.kind !== "transfer";

export function kindWord(e) {
  return e.kind === "exchange" ? "تصريف" : e.direction === "receive" ? "قبض" : "دفع";
}

/** جواب كل سؤال في الاستمارة لهذه العملية. */
function formValue(form, f, e, custodyName, answers) {
  const exchange = e.kind === "exchange";
  const word = (w) => form.words?.[w]?.trim() || w;
  if (f.role === "fixed") return f.sample;
  if (f.role === "ask") return answers[f.key] ?? "";
  if (f.role === "skip") return "";
  if (f.role.startsWith("x:")) return e.extra?.[f.role.slice(2)] ?? "";
  return {
    date: e.date, amount: String((exchange ? e.toCents : e.cents) / 100), currency: word(exchange ? e.toCurrency : e.currency),
    kind: word(kindWord(e)), statement: statementOf(e), custody: custodyName,
  }[f.role];
}

/** ما سيُكتب في الاستمارة، ليراه قبل فتحها. */
export const formRows = (form, e, custodyName) => form.fields.filter((f) => f.role !== "ask" && f.role !== "skip")
  .map((f) => [f.role === "fixed" ? "ثابت" : f.role.startsWith("x:") ? f.role.slice(2) : FORM_ROLES[f.role].replace(/ \(.*/, ""), formValue(form, f, e, custodyName, {})])
  .filter(([, v]) => v);

/** الخيار الذي وردت كلمة منه في البيان، اقتراحًا فقط. */
export function suggest(options, statement) {
  const words = (x) => x.split(/[^\p{L}\p{N}]+/u).map((w) => w.replace(/^ال/, "")).filter((w) => w.length > 2);
  const said = new Set(words(statement));
  return options.find((o) => words(o).some((w) => said.has(w))) ?? null;
}

export function formUrl(form, e, custodyName, answers = {}) {
  if (!form.fields.length) return form.link;
  const out = [["usp", "pp_url"]];
  for (const f of form.fields) {
    const v = formValue(form, f, e, custodyName, answers);
    if (!v) continue;
    if (f.split && f.role === "date") {
      const [y, m, d] = v.split("-").map(Number);
      out.push([f.key + "_year", y], [f.key + "_month", m], [f.key + "_day", d]);
    } else out.push([f.key, v]);
  }
  return form.link + "?" + out.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
}

/** المجموعة من رابط رسالة فيها. */
export function parseGroup(text) {
  const t = latinDigits(text);
  const u = url(/^t\.me\//.test(t) ? "https://" + t : t);
  if (!u || !["t.me", "telegram.me"].includes(u.hostname)) return { error: "ألصق رابط رسالة من المجموعة، مثل ‎t.me/c/123456/7." };
  const p = u.pathname.split("/").filter(Boolean);
  if (p[0]?.startsWith("+") || p[0] === "joinchat") return { error: "هذا رابط دعوة. ألصق رابط رسالة من المجموعة، أو اخترها من القائمة." };
  const priv = p[0] === "c";
  const [name, ...nums] = priv ? p.slice(1) : p;
  if (!name || nums.some((n) => !/^\d+$/.test(n)) || (priv && !/^\d+$/.test(name))) return { error: "لم أفهم هذا الرابط." };
  const topic = nums.length >= 2 ? Number(nums[0]) : null;
  return { ...(priv ? { chat: Number("-100" + name) } : { username: name.toLowerCase() }), topic };
}

export function phoneOf(text) {
  const t = latinDigits(text).replace(/[()-]/g, "").replace(/^00/, "+");
  return /^\+\d{8,15}$/.test(t) ? t : null;
}

/** رقم ثابت لكل إرسال: تليجرام يرفض تكراره، فلا تصل العملية مرتين إن أُعيدت. */
export const sendId = () => String(crypto.getRandomValues(new BigInt64Array(1))[0] || 1n);

const TG_ERRORS = [
  [/^API_ID|^API_HASH/, "رقم التطبيق أو مفتاحه غير صحيح. انسخهما من my.telegram.org."],
  [/^PHONE_NUMBER_(INVALID|UNOCCUPIED)/, "رقم الجوال غير صحيح. اكتبه بمفتاح الدولة، مثل ‎+90…"],
  [/^PHONE_CODE_(INVALID|EMPTY)/, "الرمز غير صحيح."],
  [/^PHONE_CODE_EXPIRED/, "انتهت مدة الرمز. اطلب رمزًا جديدًا."],
  [/^PASSWORD_HASH_INVALID/, "كلمة مرور التحقق بخطوتين غير صحيحة."],
  [/^(AUTH_KEY|SESSION_(REVOKED|EXPIRED)|USER_DEACTIVATED)/, "انتهى الدخول إلى تليجرام. سجّل الدخول من جديد من الإعدادات."],
  [/^(CHAT_WRITE_FORBIDDEN|CHAT_SEND|USER_BANNED|CHAT_ADMIN_REQUIRED|CHAT_RESTRICTED)/, "لا تملك إذن الكتابة في هذه المجموعة."],
  [/^(CHANNEL_|CHAT_ID|PEER_ID)/, "لم تعد المجموعة متاحة لحسابك. اخترها من جديد في الإعدادات."],
  [/^MEDIA_CAPTION_TOO_LONG/, "النص أطول مما يقبله تليجرام مع الصورة. اختصر البيان أو الخانات."],
  [/^TOPIC_/, "الموضوع مغلق أو محذوف."],
];

export function telegramError(e) {
  const code = String(e?.text ?? "");
  if (/FLOOD|SLOWMODE/.test(code)) return `طلب تليجرام الانتظار${e.seconds ? ` ${Math.ceil(e.seconds / 60)} دقيقة` : ""} قبل المحاولة.`;
  if (code) return TG_ERRORS.find(([re]) => re.test(code))?.[1] ?? "رفض تليجرام: " + code;
  return "تعذّر الاتصال بتليجرام. تأكد من الإنترنت ثم أعد المحاولة.";
}
