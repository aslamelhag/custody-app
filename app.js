import * as core from "./core.js";
import * as store from "./store.js";
import { scriptText } from "./sheet-script.js";
import { sheetCall } from "./remote.js";
import * as theme from "./theme.js";

theme.apply();

const root = document.getElementById("app");
let S;

// --- أدوات العرض: كل نص يُضاف نصًّا، فلا يصير وسمًا أبدًا ---

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (["value", "checked", "disabled", "className", "textContent"].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat(9).filter((x) => x != null && x !== false));
  return el;
}
const card = (...kids) => h("section", { className: "card" }, kids);
const muted = (t) => h("p", { className: "muted" }, t);
const button = (t, onclick, kind = "main", more = {}) => h("button", { type: "button", className: "btn " + kind, onclick, ...more }, t);
const linkRow = (title, sub, href) => h("a", { className: "card row", href }, h("div", {}, h("strong", {}, title), sub && muted(sub)), h("span", { className: "arrow", "aria-hidden": "true" }, "‹"));
const field = (label, input, hint) => h("label", { className: "field" }, h("span", {}, label), input, hint && h("small", { className: "muted" }, hint));
const external = (t, href, kind = "second", onclick) => h("a", { className: "btn " + kind, href, target: "_blank", rel: "noopener noreferrer", onclick }, t);
const ltr = (t) => h("bdi", { dir: "ltr" }, t);

function choice(options, value, onpick) {
  const box = h("div", { className: "choice", role: "group" });
  const draw = () => box.replaceChildren(...options.map(([id, label]) =>
    h("button", { type: "button", "aria-pressed": String(id === value), onclick: () => { value = id; draw(); onpick(id); } }, label)));
  draw();
  return box;
}

let toastTimer;
function toast(t) {
  const el = document.getElementById("toast");
  el.textContent = t;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3500);
}

async function busy(btn, label, work) {
  const old = btn.textContent;
  btn.disabled = true;
  btn.textContent = label;
  try { return await work(); } catch (e) { toast(e.message); } finally { btn.disabled = false; btn.textContent = old; }
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast("نُسخ"); } catch { toast("لم يُنسخ. حدّد النص وانسخه بيدك."); }
}

// الحفظ واحدًا بعد واحد، فلا يظن الحفظ الثاني أن الأول من صفحة أخرى.
let saving = Promise.resolve();
const save = () => (saving = saving.catch(() => {}).then(async () => {
  try { await store.save(S); } catch (e) {
    if (e.name !== "Stale") throw e;
    sessionStorage.setItem("reloaded", "1");
    location.reload();
    await new Promise(() => {}); // تُعاد الصفحة بالبيانات الأحدث، فلا يُكمل ما بُني على القديم.
  }
}));
const go = (hash) => { location.hash = hash; };
const back = (hash) => { history.replaceState(null, "", hash); render(); };
const custodyOf = (id) => S.custodies.find((c) => c.id === id);
const entriesOf = (id) => S.entries.filter((e) => e.custody === id).sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created);
const formOf = (e) => custodyOf(e.custody)?.form ?? S.form;
const groupOf = (e) => custodyOf(e.custody)?.group ?? S.telegram?.group;
const installed = () => navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function title(text, up) {
  return h("header", {}, up != null && h("a", { className: "back", href: up, "aria-label": "رجوع" }, "›"), h("h1", {}, text));
}

// --- الجدول: ما لم يصل يُعاد، والسكربت لا يكتب العملية مرتين ---

async function sheet(query) {
  const r = await sheetCall(S.sheet, query);
  S.sheet.v = r.v ?? 1;
  return r;
}
const OLD_SCRIPT = "السكربت في جوجل نسخة قديمة، فلا يكتب خاناتك. حدّثه من: الإعدادات ← جدول الإكسيل.";

let syncing = false, again = false;
async function sync() {
  if (syncing) { again = true; return; }
  if (!S.sheet?.script || !S.sheet.ready) return;
  syncing = true;
  let changed = false;
  try {
    for (const d of [...S.drops]) {
      // السكربت القديم لا يعرف حذف الورقة. تنتظر تحديثه، ولا توقف ما بعدها.
      try { await sheet({ action: "drop_tab", tab: d.name, empty: d.empty }); } catch (e) { if (!e.refused) throw e; continue; }
      S.drops = S.drops.filter((x) => x !== d);
      await save();
    }
    for (const id of [...S.removed]) {
      await sheet({ action: "remove", id });
      S.removed = S.removed.filter((x) => x !== id);
      await save();
    }
    for (const e of [...S.entries].reverse().filter((x) => x.sheet === "pending")) {
      const c = custodyOf(e.custody);
      if (!c || !S.entries.includes(e)) continue; // حُذفت أثناء الإرسال.
      const rev = e.rev;
      try {
        const fields = core.sheetFields(e, c.fields);
        const { v } = await sheet({ action: "put", tab: c.name, id: e.id, rows: core.rowsOf(e), fields });
        if (fields.length && !(v >= 2)) throw Object.assign(new Error(OLD_SCRIPT), { refused: true });
        // عُدّلت أو أُلغيت أثناء الإرسال: تُرسل من جديد في الدورة التالية.
        if (e.rev === rev) { e.sheet = "done"; e.sheetError = null; }
        changed = true;
      } catch (err) {
        changed ||= e.sheetError !== err.message;
        e.sheetError = err.message;
        if (err.message !== OLD_SCRIPT) break;
      } finally { await save(); }
    }
  } catch { /* يُعاد عند عودة الإنترنت أو فتح التطبيق. */ } finally {
    syncing = false;
  }
  // شاشات العرض فقط، فلا يُمسح ما يكتبه في غيرها.
  if (changed && /^(#\/?)?$|^#\/[ce]\//.test(location.hash)) render();
  if (again) { again = false; sync(); }
}

// --- الصور ---

async function shrink(file) {
  const img = new Image();
  const src = URL.createObjectURL(file);
  try {
    img.src = src;
    await img.decode();
    const scale = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    // إعادة الرسم تُسقط موقع التصوير المخفي في الصورة.
    const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.85));
    if (!blob) throw new Error();
    return blob;
  } catch { throw new Error("لم تُقرأ الصورة. جرّب صورة أخرى."); } finally { URL.revokeObjectURL(src); }
}

// --- الشاشات ---

function home() {
  const missing = [
    !S.sheet?.ready && ["رابط جدول الإكسيل", "#/sheet"],
    !S.form && ["رابط الاستمارة", "#/form"],
    !(S.telegram?.user && S.telegram.group) && ["حساب تليجرام ومجموعته", "#/telegram"],
  ].filter(Boolean);
  return [
    h("header", {}, h("h1", {}, "العهدة"), h("a", { className: "gear", href: "#/settings" }, "الإعدادات")),
    isIos && !installed() && card(
      h("strong", {}, "أضِفه إلى الشاشة الرئيسية أولًا"),
      h("p", {}, "من زر المشاركة في سفاري اختر «إضافة إلى الشاشة الرئيسية»، ثم افتحه من أيقونته."),
      muted("ما تكتبه هنا في المتصفح لا ينتقل إلى الأيقونة، وقد يمسحه الآيفون بعد أيام."),
    ),
    S.custodies.map((c) => {
      const waiting = entriesOf(c.id).filter((e) => e.sheet === "pending" && S.sheet?.ready).length;
      return h("a", { className: "card", href: "#/c/" + c.id },
        h("strong", {}, c.name),
        core.summary(entriesOf(c.id), c.currencies).map((s) => h("p", { className: "balance" }, ltr(core.money(s.balance)), " ", h("small", {}, s.currency))),
        waiting > 0 && muted(`لم يصل إلى الجدول: ${waiting}`));
    }),
    !S.custodies.length && card(h("strong", {}, "ابدأ بإضافة عهدة"), muted("العهدة حساب لمبلغ في يدك: وارده ومصروفه ورصيده.")),
    h("a", { className: "btn " + (S.custodies.length ? "second" : "main"), href: "#/custody" }, "أضف عهدة"),
    missing.length > 0 && card(h("strong", {}, "أكمل الربط"), missing.map(([t, href]) => h("a", { className: "line", href }, t, h("span", { className: "arrow" }, "‹")))),
  ];
}

// خانات مقترحة، وأولها من أعمدة العهدة الأصلية واستمارتها.
const SUGGESTED = ["ملاحظة", "التصنيف", "رقم الفاتورة", "المستلم"];

/** محرّر الخانات. list تتغير في مكانها، وonchange بعد كل تغيير. */
function fieldsEditor(list, onchange = () => {}) {
  const box = h("div", { className: "stack" });
  let type = "text";
  const name = h("input", { maxlength: 30, autocomplete: "off", placeholder: "مثل: رقم السيارة" });
  const options = h("textarea", { rows: 3 });
  const more = h("div");
  const add = async (raw) => {
    const { field: f, error } = core.makeField(raw, list);
    if (error) { toast(error); return false; }
    list.push(f);
    await onchange(f);
    draw();
    return true;
  };
  const addTyped = async () => {
    if (!(await add({ name: name.value, type, options: options.value }))) return false;
    name.value = options.value = "";
    return true;
  };
  const types = choice(Object.entries(core.FIELD_TYPES), type, (v) => {
    type = v;
    more.replaceChildren(...(v === "list" ? [field("الخيارات، كل خيار في سطر", options)] : []));
  });
  const draw = () => {
    const rest = SUGGESTED.filter((n) => !list.some((f) => f.name === n));
    box.replaceChildren(...[
      list.map((f, i) => h("div", { className: "item" },
        h("div", {}, h("strong", {}, f.name), muted(core.FIELD_TYPES[f.type] + (f.options ? ": " + f.options.join("، ") : ""))),
        button("أزلها", async () => {
          if (!(await onchange(null, f))) return;
          list.splice(i, 1);
          await onchange();
          draw();
        }, "second", { "aria-label": "أزل خانة " + f.name }))),
      rest.length > 0 && h("div", { className: "chips" }, rest.map((n) => button("+ " + n, () => add({ name: n }), "second"))),
      field("خانة باسم تكتبه", name), types, more, button("أضف الخانة", addTyped, "second"),
    ].flat(9).filter(Boolean));
  };
  draw();
  // ما كُتب ولم يُضغط زره يُضاف مع الحفظ.
  return { box, flush: async () => !name.value.trim() || addTyped() };
}

function newCustody() {
  const name = h("input", { maxlength: 31, autocomplete: "off" });
  const cur = h("input", { value: "ليرة، دولار", autocomplete: "off" });
  const opening = h("input", { inputmode: "decimal", autocomplete: "off" });
  const fields = [];
  const editor = fieldsEditor(fields, () => true);
  return [title("عهدة جديدة", "#/"), card(
    field("اسم العهدة", name, "حتى 31 حرفًا، وبلا الرموز / \\ : * ? [ ]"),
    field("العملات", cur, "افصل بينها بفاصلة. الأولى هي الأساس."),
    field("الرصيد الافتتاحي (اختياري)", opening, "بالعملة الأولى")),
    card(h("strong", {}, "خانات العهدة"),
      muted("في كل عهدة: التاريخ والمبلغ والعملة والبيان وصورة الفاتورة. أضف ما تحتاجه فوقها، فتظهر عند كل عملية وفي جدولك."),
      editor.box),
    button("أنشئ العهدة", async () => {
      const kept = [...S.left, ...S.drops.map((d) => d.name)];
      if (kept.includes(name.value.trim())) return toast("في جدولك ورقة لعهدة محذوفة بهذا الاسم. اختر اسمًا آخر، أو أعدها من الإعدادات.");
      const bad = core.custodyNameError(name.value, S.custodies.map((c) => c.name));
      if (bad) return toast(bad);
      const currencies = [...new Set(cur.value.split(/[،,]/).map((x) => x.trim()).filter(Boolean))];
      if (!currencies.length || currencies.length > 8 || currencies.some((c) => c.length > 20)) return toast("اكتب عملة واحدة على الأقل.");
      const cents = opening.value.trim() ? core.toCents(opening.value) : 0;
      if (cents === null) return toast("الرصيد الافتتاحي ليس رقمًا صحيحًا.");
      if (!(await editor.flush())) return;
      const c = { id: core.newId(), name: name.value.trim(), currencies, fields };
      S.custodies.push(c);
      if (cents) S.entries.push(fresh({ custody: c.id, kind: "normal", direction: "receive", cents, currency: currencies[0], date: core.localDate(), statement: "رصيد افتتاحي", opening: true }));
      await save();
      sync();
      back("#/c/" + c.id);
    }),
  ];
}

const fresh = (e) => ({ id: core.newId(), rev: 1, created: Date.now(), photo: false, sheet: "pending", tg: null, formOpened: false, ...e });

function custody(id) {
  const c = custodyOf(id);
  if (!c) return [title("العهدة", "#/"), muted("لم توجد.")];
  const all = entriesOf(id);
  const list = h("div", { className: "list" });
  let limit = 40;
  const search = h("input", { type: "search", placeholder: "ابحث في البيان والخانات", oninput: () => { limit = 40; draw(); } });
  const draw = () => {
    const found = all.filter((e) => [core.statementOf(e), ...Object.values(e.extra ?? {})].some((t) => t.includes(search.value.trim())));
    list.replaceChildren(...found.slice(0, limit).map(entryRow),
      ...(found.length > limit ? [button("المزيد", () => { limit += 40; draw(); }, "second")] : []),
      ...(!found.length ? [muted(all.length ? "لا نتائج." : "لا عمليات بعد.")] : []));
  };
  draw();
  return [
    title(c.name, "#/"),
    h("div", { className: "cards" }, core.summary(all, c.currencies).map((s) => card(
      h("p", { className: "balance" }, ltr(core.money(s.balance)), " ", h("small", {}, s.currency)),
      h("p", { className: "muted" }, "الوارد ", ltr(core.money(s.income)), " · المصروف ", ltr(core.money(s.spent)))))),
    h("a", { className: "btn main", href: "#/new/" + id }, "عملية جديدة"),
    all.length > 5 && search,
    list,
    h("a", { className: "line", href: "#/links/" + id }, "إعدادات العهدة: الخانات والعملات والاستمارة والحذف", h("span", { className: "arrow" }, "‹")),
  ];
}

function entryRow(e) {
  const sign = e.kind === "exchange" ? "" : e.direction === "receive" ? "+" : "-";
  return h("a", { className: "entry", href: "#/e/" + e.id },
    h("div", {}, h("span", {}, core.statementOf(e)), h("small", { className: "muted" }, ltr(e.date), core.KINDS[e.kind] && " · " + core.KINDS[e.kind], e.tg === "sent" && " · تليجرام ✓", S.sheet?.ready && e.sheet === "pending" && " · لم يصل إلى الجدول")),
    h("b", { className: e.kind === "normal" ? e.direction : "" }, e.kind === "exchange" ? core.amountText(e) : [ltr(sign + core.money(e.cents)), " ", h("small", {}, e.currency)]));
}

// ما كُتب ولم يُسجَّل يبقى إن أغلق الآيفون التطبيق أثناء التصوير.
const draftKey = "draft";
const readDraft = () => { try { return JSON.parse(localStorage.getItem(draftKey)); } catch { return null; } };

function currencyAdder(c, done) {
  const name = h("input", { maxlength: 20, autocomplete: "off", placeholder: "مثل: دولار" });
  return [field("عملة جديدة", name), button("أضف العملة", async () => {
    const bad = core.currencyError(name.value, c.currencies);
    if (bad) return toast(bad);
    c.currencies.push(name.value.trim());
    await save();
    done();
  }, "second")];
}

function currenciesCard(c) {
  const used = new Set(entriesOf(c.id).flatMap((e) => [e.currency, e.toCurrency]));
  return card(h("strong", {}, "العملات"),
    c.currencies.map((x) => h("div", { className: "item" }, h("div", {}, x),
      c.currencies.length > 1 && !used.has(x) && button("أزلها", async () => {
        c.currencies = c.currencies.filter((y) => y !== x);
        await save();
        render();
      }, "second", { "aria-label": "أزل عملة " + x }))),
    currencyAdder(c, render));
}

function entryForm(custodyId, old) {
  const c = custodyOf(custodyId);
  if (!c) return custody(custodyId);
  const saved = !old && readDraft();
  const d = old
    ? { ...old, amount: String(old.cents / 100), toAmount: old.toCents ? String(old.toCents / 100) : "" }
    : { kind: "normal", direction: "pay", currency: c.currencies[0], toCurrency: c.currencies[1], date: core.localDate(), statement: "", amount: "", toAmount: "", ...(saved?.custody === custodyId ? saved : {}) };
  d.extra = { ...d.extra };
  const fields = c.fields ?? [];
  const extraInput = (f) => {
    const on = (ev) => { d.extra[f.name] = ev.target.value; keep(); };
    const now = d.extra[f.name] ?? "";
    if (f.type !== "list") return h("input", { value: now, autocomplete: "off", maxlength: 200, ...(f.type === "number" ? { inputmode: "decimal" } : {}), oninput: on });
    // خيار أُزيل من القائمة بعد أن سُجّل يبقى في عمليته.
    const all = now && !f.options.includes(now) ? [now, ...f.options] : f.options;
    return h("select", { onchange: on }, h("option", { value: "" }, "—"), all.map((o) => h("option", { value: o, ...(o === now ? { selected: true } : {}) }, o)));
  };
  let photo = null;
  const keep = () => { if (!old) localStorage.setItem(draftKey, JSON.stringify({ ...d, custody: custodyId })); };
  const input = (key, props) => h("input", { value: d[key], autocomplete: "off", oninput: (ev) => { d[key] = ev.target.value; keep(); }, ...props });
  const body = h("div", { className: "stack" });
  const preview = h("div");
  const pick = h("input", { type: "file", accept: "image/*", className: "file", id: "photo", onchange: async (ev) => {
    const f = ev.target.files[0];
    if (!f) return;
    try {
      photo = await shrink(f);
      preview.replaceChildren(h("img", { className: "photo", src: URL.createObjectURL(photo), alt: "صورة الفاتورة" }));
    } catch (e) { toast(e.message); }
  } });
  // قبض ودفع وتحويل داخلي وتصريف عملة في صف واحد، كما في الأصل.
  const pickType = (v) => {
    if (v === "transfer" || v === "exchange") d.kind = v; else { d.kind = "normal"; d.direction = v; }
    keep();
    draw();
  };
  const rate = h("p", { className: "muted" });
  const showRate = () => {
    // من الجهة التي يكون فيها السعر أكبر من واحد: «42.00 ليرة لكل 1 دولار» لا «0.02 دولار لكل 1 ليرة».
    const out = core.exchangeRate(d.amount, d.toAmount), back = core.exchangeRate(d.toAmount, d.amount);
    rate.textContent = !out ? "" : Number(out) >= 1 ? `السعر: ${out} ${d.toCurrency} لكل 1 ${d.currency}` : `السعر: ${back} ${d.currency} لكل 1 ${d.toCurrency}`;
  };
  const amount = (label, key) => field(label, input(key, { inputmode: "decimal", placeholder: "0", oninput: (ev) => { d[key] = ev.target.value; keep(); showRate(); } }));
  const pickCurrency = (key, list) => list.length > 1 && choice(list.map((x) => [x, x]), d[key], (v) => { d[key] = v; keep(); draw(); });
  const draw = () => {
    const ex = d.kind === "exchange";
    const others = c.currencies.filter((x) => x !== d.currency);
    if (ex && !others.includes(d.toCurrency)) d.toCurrency = others[0];
    showRate();
    body.replaceChildren(...[
      h("div", { className: "types" }, choice([["receive", "قبض"], ["pay", "دفع"], ["transfer", "تحويل داخلي"], ["exchange", "تصريف عملة"]], d.kind === "normal" ? d.direction : d.kind, pickType)),
      d.kind === "transfer" && [
        choice([["pay", "إلى حساب لي (يُنقص)"], ["receive", "من حساب لي (يزيد)"]], d.direction, (v) => { d.direction = v; keep(); }),
        muted("يغيّر الرصيد، ولا يُحسب في الوارد ولا المصروف، لأنه بين حساباتك أنت."),
      ],
      pickCurrency("currency", c.currencies),
      amount(ex ? `كم صرفت من ال${d.currency}؟` : "المبلغ", "amount"),
      ex && (others.length ? [
        pickCurrency("toCurrency", others),
        amount(`كم استلمت مقابلها بال${d.toCurrency}؟`, "toAmount"),
        rate,
        muted("يُكتب في الجدول سطران: ما صرفته يخرج، وما استلمته يدخل."),
      ] : [muted("التصريف يحتاج عملة ثانية في هذه العهدة."), currencyAdder(c, draw)]),
      field(ex ? "البيان (اختياري)" : "البيان", h("textarea", { rows: 2, maxlength: core.MAX_STATEMENT, value: d.statement, oninput: (ev) => { d.statement = ev.target.value; keep(); } })),
      field("التاريخ", input("date", { type: "date" })),
      fields.map((f) => field(f.name, extraInput(f))),
    ].flat(9).filter(Boolean));
  };
  draw();
  return [title(old ? "تصحيح العملية" : "عملية جديدة", old ? "#/e/" + old.id : "#/c/" + custodyId), card(
    body,
    h("label", { className: "btn second", for: "photo" }, old?.photo ? "بدّل صورة الفاتورة" : "صوّر الفاتورة أو اخترها"), pick, preview,
    button(old ? "احفظ التصحيح" : "سجّل", async (ev) => {
      const next = {
        kind: d.kind, direction: d.kind === "exchange" ? "pay" : d.direction, currency: d.currency, date: d.date, statement: d.statement.trim(),
        cents: core.toCents(d.amount), toCents: d.kind === "exchange" ? core.toCents(d.toAmount) : null, toCurrency: d.kind === "exchange" ? d.toCurrency : null,
      };
      const { extra, error } = core.cleanExtra(d.extra, fields);
      const bad = core.entryError(next) ?? error;
      if (bad) return toast(bad);
      next.extra = extra;
      await busy(ev.currentTarget, "جارٍ الحفظ…", async () => {
        const e = old ? Object.assign(old, next, { rev: old.rev + 1, sheet: "pending" }) : fresh({ ...next, custody: custodyId });
        if (photo) { await store.putPhoto(e.id, photo); e.photo = true; }
        if (!old) S.entries.push(e);
        await save();
        localStorage.removeItem(draftKey);
        navigator.storage?.persist?.();
        sync();
        back("#/e/" + e.id);
      });
    }),
  )];
}

function entry(id) {
  const e = S.entries.find((x) => x.id === id);
  if (!e) return [title("العملية", "#/"), muted("أُلغيت هذه العملية.")];
  const c = custodyOf(e.custody);
  const photoBox = h("div");
  if (e.photo) store.getPhoto(id).then((b) => {
    if (!b) return;
    const file = new File([b], "invoice.jpg", { type: "image/jpeg" });
    photoBox.replaceChildren(h("img", { className: "photo", src: URL.createObjectURL(b), alt: "صورة الفاتورة" }),
      navigator.canShare?.({ files: [file] }) ? button("احفظ الصورة أو شاركها", () => navigator.share({ files: [file] }).catch(() => {}), "plain") : "");
  });
  return [
    title(core.statementOf(e), "#/c/" + e.custody),
    card(
      h("p", { className: "balance" }, core.amountText(e)),
      h("p", { className: "muted" }, [e.kind === "normal" ? core.kindWord(e) : core.KINDS[e.kind], " · ", ltr(e.date), " · ", c.name]),
      Object.entries(e.extra ?? {}).map(([n, v]) => h("p", {}, h("span", { className: "muted" }, n + ": "), v)),
      photoBox,
    ),
    sheetCard(e), e.opening ? null : formCard(e, c), telegramCard(e),
    h("div", { className: "pair" },
      h("a", { className: "btn second", href: "#/edit/" + id }, "صحّحها"),
      button("ألغِ العملية", async () => {
        if (!confirm("تُحذف العملية وصورتها من التطبيق ومن جدولك. وما أُرسل إلى تليجرام أو الاستمارة يبقى. متأكد؟")) return;
        S.entries = S.entries.filter((x) => x !== e);
        if (S.sheet) S.removed.push(id);
        await save();
        await store.dropPhoto(id);
        sync();
        back("#/c/" + e.custody);
      }, "danger")),
  ];
}

function sheetCard(e) {
  if (!S.sheet?.ready) return card(h("strong", {}, "جدول الإكسيل"), muted("محفوظة في جوالك فقط."), h("a", { className: "btn second", href: "#/sheet" }, "اربط جدولك"));
  return card(h("strong", {}, "جدول الإكسيل"), e.sheet === "done" ? h("p", {}, "✓ وصلت إلى الجدول") : [
    h("p", {}, e.sheetError ?? "جارٍ الإرسال إلى الجدول…"), button("أعد المحاولة", (ev) => busy(ev.currentTarget, "جارٍ الإرسال…", sync), "second")]);
}

// ما اختاره لأسئلة الاستمارة يبقى إن أُعيد رسم الشاشة.
const formAnswers = new Map();

function formCard(e, c) {
  const form = formOf(e);
  if (!core.formApplies(e)) return null;
  if (!form) return card(h("strong", {}, "الاستمارة"), h("a", { className: "btn second", href: "#/form" }, "أضف رابط الاستمارة"));
  const answers = formAnswers.get(e.id) ?? {};
  formAnswers.set(e.id, answers);
  const link = external("", "#", "main", async () => { e.formOpened = true; await save(); });
  const update = () => { link.href = core.formUrl(form, e, c.name, answers); };
  link.textContent = form.fields.length ? "افتح الاستمارة معبّأة" : "افتح الاستمارة";
  update();
  return card(h("strong", {}, "الاستمارة"),
    e.formOpened && muted("فُتحت من قبل. ولا يعرف التطبيق هل أرسلتها."),
    form.fields.filter((f) => f.role === "ask").map((f) => {
      const options = (f.options ?? "").split("\n").map((x) => x.trim()).filter(Boolean);
      const set = (ev) => { answers[f.key] = ev.target.value; update(); };
      return field(f.label || f.sample || "سؤال", options.length
        ? h("select", { onchange: set }, h("option", { value: "" }, "اختر"), options.map((o) => h("option", { value: o, ...(answers[f.key] === o ? { selected: true } : {}) }, o)))
        : h("input", { oninput: set, autocomplete: "off", value: answers[f.key] ?? "" }));
    }),
    link,
    !form.fields.length && button("انسخ تفاصيل العملية", () => copy(core.telegramText(e)), "second"),
    muted("راجعها ثم اضغط «إرسال» في صفحة جوجل. وصورة الفاتورة ترفقها هناك بيدك."));
}

// المكتبة كبيرة، فلا تُحمَّل إلا عند الحاجة إلى تليجرام.
async function tg(method, ...args) {
  let lib;
  try { lib = await import("./telegram.js"); } catch { throw new Error("تعذّر تحميل جزء تليجرام. تأكد من الإنترنت."); }
  const { apiId, apiHash } = S.telegram;
  try { return await lib[method]({ apiId, apiHash }, ...args); } catch (e) {
    if (/^(AUTH_KEY|SESSION_(REVOKED|EXPIRED)|USER_DEACTIVATED)/.test(e.text ?? "")) { S.telegram.user = null; await save(); }
    throw Object.assign(new Error(core.telegramError(e)), { code: e.text });
  }
}

function telegramCard(e) {
  const group = groupOf(e);
  if (!group || !S.telegram?.user) return card(h("strong", {}, "تليجرام"), h("a", { className: "btn second", href: "#/telegram" }, group ? "سجّل الدخول" : "اربط حسابك ومجموعتك"));
  const send = button(e.tg === "sent" ? "أرسلها مرة أخرى" : "أرسل", (ev) => {
    if (e.tg === "sent" && !confirm("أُرسلت من قبل. تُرسل مرة أخرى؟")) return;
    return busy(ev.currentTarget, "جارٍ الإرسال…", async () => {
      const photo = e.photo ? await store.getPhoto(e.id) : null;
      if (e.tg === "sent") e.sendId = null;
      e.sendId ??= core.sendId();
      try {
        // تُعلَّم قبل الإرسال، فإن أُغلق التطبيق في أثنائه لم تُعد وحدها.
        await tg("send", group, core.telegramText(e), photo, e.sendId, async () => { e.tg = "uncertain"; await save(); });
        e.tg = "sent";
      } catch (err) {
        if (err.code === "RANDOM_ID_DUPLICATE") { e.tg = "sent"; return; }
        if (err.code) e.tg = null;
        throw err;
      } finally {
        await save();
        if (location.hash === "#/e/" + e.id) setTimeout(render);
      }
    });
  }, e.tg === "sent" ? "second" : "main");
  return card(h("strong", {}, "تليجرام"),
    muted(`من حسابك (${S.telegram.user}) إلى: ${group.title}`),
    h("pre", {}, core.telegramText(e)),
    e.photo && muted("ومعها صورة الفاتورة."),
    e.tg === "sent" && h("p", {}, "✓ أُرسلت"),
    e.tg === "uncertain" ? [
      h("p", { className: "warn" }, "انقطع الاتصال أثناء الإرسال، فقد تكون وصلت. راجع المجموعة."),
      h("div", { className: "pair" }, button("وصلت", async () => { e.tg = "sent"; await save(); render(); }, "second"), button("لم تصل", async () => { e.tg = null; await save(); render(); }, "second")),
    ] : send);
}

function settings() {
  return [
    title("الإعدادات", "#/"),
    linkRow("الثيم", "الوضع والألوان وحجم الخط", "#/theme"),
    linkRow("جدول الإكسيل", S.sheet?.ready ? "مربوط: " + S.sheet.name : "غير مربوط", "#/sheet"),
    linkRow("الاستمارة", S.form ? "مضافة" : "غير مضافة", "#/form"),
    linkRow("تليجرام", S.telegram?.user ? S.telegram.group?.title ?? "لم تُختر المجموعة" : "لم تسجّل الدخول", "#/telegram"),
    S.sheet?.ready && card(
      h("strong", {}, "الاسترجاع من الجدول"),
      muted("لجوال جديد، أو لإحضار ما كتبته في الجدول بيدك. ولا يحذف شيئًا من التطبيق."),
      button("استرجع", (ev) => busy(ev.currentTarget, "جارٍ القراءة…", pull), "second")),
    S.left.length > 0 && card(h("strong", {}, "عهد حذفتها وبقيت في جدولك"),
      S.left.map((n) => h("div", { className: "item" }, h("div", {}, n), button("أعدها", (ev) => busy(ev.currentTarget, "…", async () => {
        const before = S.left;
        S.left = S.left.filter((x) => x !== n);
        try { await pull(); } catch (e) { S.left = before; throw e; }
        render();
      }), "second")))),
    S.sheet?.ready
      ? linkRow("انقل الربط إلى جوال", "رمز تصوّره بالجوال، فيرتبط بالجدول نفسه", "#/share")
      : linkRow("عندي ربط من جهاز آخر", "ألصقه هنا بدل خطوات السكربت", "#/receive"),
    card(h("strong", {}, "الخصوصية"),
      muted("كل ما تكتبه محفوظ في جوالك، ولا يذهب إلا إلى جدولك ومجموعتك واستمارتك. ولا خادم بينها، ولا يراه صاحب البرنامج."),
      muted("ومن يفتح جوالك يفتح التطبيق، فاجعل للجوال رمز قفل.")),
  ];
}

function shareScreen() {
  if (!S.sheet?.ready) return [title("نقل الربط", "#/settings"), card(muted("اربط الجدول أولًا."))];
  const box = h("div", { className: "stack" });
  const show = async () => {
    const { qr } = await import("./qr.js");
    const cells = qr(location.origin + location.pathname + "#/got/" + core.packSheet(S.sheet));
    const n = cells.length + 8;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", `0 0 ${n} ${n}`);
    svg.setAttribute("class", "qr");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "رمز نقل الربط");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", cells.map((row, y) => row.map((on, x) => (on ? `M${x + 4} ${y + 4}h1v1h-1z` : "")).join("")).join(""));
    svg.append(path);
    box.replaceChildren(svg, button("أخفِ الرمز", render, "second"));
  };
  return [title("نقل الربط إلى جوال", "#/settings"),
    card(h("ol", {},
      h("li", {}, "ثبّت التطبيق على الجوال أولًا: افتحه في سفاري، ثم المشاركة ← «إضافة إلى الشاشة الرئيسية»."),
      h("li", {}, "أظهر الرمز هنا، وصوّره بكاميرا الجوال، وافتح الرابط الذي يظهر."),
      h("li", {}, "اضغط «انسخ الربط»، ثم افتح أيقونة العهدة، ومن الإعدادات اختر «عندي ربط من جهاز آخر» والصقه.")),
      h("p", { className: "warn" }, "الرمز يفتح الكتابة في جدولك. لا تصوّره لأحد ولا ترسله."),
      button("أظهر الرمز", (ev) => busy(ev.currentTarget, "…", show)), box),
    card(muted("تنتقل العهد والعمليات من الجدول. أما الاستمارة وتليجرام وصور الفواتير فلا تنتقل، وتُضاف في الجوال من جديد."))];
}

function themeScreen() {
  const t = theme.read();
  const set = (change) => { theme.set(change); render(); };
  const size = h("p", { className: "muted" });
  const range = h("input", { type: "range", min: theme.MIN, max: theme.MAX, step: 0.05, "aria-label": "حجم الخط" });
  range.value = t.scale;
  const show = () => { size.textContent = Math.round(range.value * 100) + "٪"; };
  const resize = (v) => { range.value = v; theme.set({ scale: Number(range.value) }); show(); };
  range.addEventListener("input", () => resize(range.value));
  show();
  return [title("الثيم", "#/settings"),
    card(h("strong", {}, "الوضع"), choice([["light", "فاتح"], ["dark", "داكن"], ["system", "حسب الجوال"]], t.mode, (mode) => set({ mode }))),
    card(h("strong", {}, "الألوان"), h("div", { className: "swatches" }, theme.PALETTES.map((p) => {
      const c = theme.tones({ ...t, palette: p.id });
      const dots = [c.p, c.warn].map((color) => { const i = h("i"); i.style.background = color; return i; });
      return h("button", { type: "button", "aria-pressed": String(p.id === t.palette), onclick: () => set({ palette: p.id }) }, h("span", { className: "dots", "aria-hidden": "true" }, dots), p.name);
    }))),
    card(h("strong", {}, "حجم الخط"), size, h("div", { className: "size" },
      button("أ-", () => resize(Number(range.value) - 0.05), "second", { "aria-label": "صغّر الخط" }), range,
      button("أ+", () => resize(Number(range.value) + 0.05), "second", { "aria-label": "كبّر الخط" }))),
    button("إعادة الثيم الافتراضي", () => set(theme.DEFAULT), "second")];
}

async function accept(got) {
  if (S.sheet?.id && S.sheet.id !== got.id && !confirm("هذا الجهاز مربوط بجدول آخر. ستُكتب عملياته كلها في الجدول الجديد. متأكد؟")) return;
  const { name, v = 1 } = await sheetCall(got, { action: "ping" });
  if (S.sheet?.id !== got.id) {
    S.removed = [];
    S.left = [];
    S.drops = [];
    S.entries.forEach((e) => { e.sheet = "pending"; });
  }
  S.sheet = { ...got, name, v, ready: true };
  incoming = null;
  await save();
  await pull();
  back("#/");
  sync();
}

function receiveScreen() {
  const box = h("textarea", { rows: 3, dir: "ltr", autocomplete: "off" });
  return [title("ربط من جهاز آخر", "#/settings"),
    card(muted("ألصق الربط الذي نسخته بعد تصوير الرمز."), box,
      button("اربط", (ev) => busy(ev.currentTarget, "جارٍ الربط…", async () => {
        const got = core.unpackSheet(box.value);
        if (!got) throw new Error("هذا ليس ربطًا صحيحًا. صوّر الرمز وانسخه من جديد.");
        await accept(got);
      })),
      muted("اقبل الربط من جهازك أنت فقط، فعملياتك ستُكتب في جدوله."))];
}

let incoming = null;
function gotScreen(code) {
  if (code) {
    incoming = core.unpackSheet(code);
    // فيه المفتاح، فلا يبقى في سجل المتصفح.
    history.replaceState(null, "", "#/got");
    shown = "#/got";
  }
  if (!incoming) return [title("ربط من جهاز آخر", "#/"), card(muted("الرمز غير صحيح أو انتهى عرضه. صوّره من جديد."))];
  const got = incoming;
  const here = (kind) => button("اربط هذا المتصفح", (ev) => busy(ev.currentTarget, "جارٍ الربط…", () => accept(got)), kind);
  const mine = muted("اقبل الربط من جهازك أنت فقط، فعملياتك ستُكتب في جدوله.");
  if (installed() || !isIos) return [title("ربط من جهاز آخر", "#/"), card(here("main"), mine)];
  return [title("ربط من جهاز آخر", "#/"),
    card(h("ol", {},
      h("li", {}, "انسخ الربط: ", button("انسخ الربط", () => copy(core.packSheet(got)))),
      h("li", {}, "افتح أيقونة العهدة من الشاشة الرئيسية. وإن لم تثبّتها: المشاركة ← «إضافة إلى الشاشة الرئيسية»."),
      h("li", {}, "الإعدادات ← «عندي ربط من جهاز آخر»، والصقه.")),
      mine)];
}

async function pull() {
  const { tabs, v } = await sheet({ action: "list" });
  const gone = [...S.left, ...S.drops.map((d) => d.name)];
  const kept = tabs.filter((t) => !gone.includes(t.name));
  const { entries, skipped } = core.entriesFromRows(kept);
  let added = 0, changed = 0;
  for (const { tab, ...e } of entries) {
    if (S.removed.includes(e.id)) continue;
    let c = S.custodies.find((x) => x.name === tab);
    if (!c) { c = { id: core.newId(), name: tab, currencies: [], fields: [] }; S.custodies.push(c); }
    for (const x of [e.currency, e.toCurrency]) if (x && !c.currencies.includes(x)) c.currencies.push(x);
    const mine = S.entries.find((x) => x.id === e.id);
    if (mine && !(v >= 2)) e.extra = mine.extra; // السكربت القديم لا يقرأ الخانات، فلا تُمسح.
    if (!mine) {
      S.entries.push(fresh({ ...e, custody: c.id, sheet: "done", created: Date.now() + added, opening: e.statement === "رصيد افتتاحي" }));
      added++;
    } else if (mine.sheet === "done" && JSON.stringify([core.rowsOf(mine), mine.custody]) !== JSON.stringify([core.rowsOf(e), c.id])) {
      Object.assign(mine, { toCents: null, toCurrency: null }, e, { custody: c.id });
      changed++;
    }
  }
  for (const t of kept) {
    const c = S.custodies.find((x) => x.name === t.name);
    if (!c) continue;
    c.fields ??= [];
    for (const name of t.fields ?? []) {
      if (c.dropped?.includes(name)) continue;
      const { field: f } = core.makeField({ name }, c.fields);
      if (f) c.fields.push(f);
    }
  }
  await save();
  toast(`أُضيف ${added}، وتغيّر ${changed}` + (skipped ? `، ولم تُفهم ${skipped} من الأسطر` : ""));
}

function sheetScreen() {
  const link = h("input", { type: "url", dir: "ltr", value: S.sheet?.link ?? "", placeholder: "https://docs.google.com/spreadsheets/…" });
  const script = h("input", { type: "url", dir: "ltr", value: S.sheet?.script ?? "", placeholder: "https://script.google.com/macros/s/…/exec" });
  const id = S.sheet?.id;
  return [
    title("جدول الإكسيل", "#/settings"),
    card(h("strong", {}, "1. رابط الجدول"),
      muted("أنشئ جدولًا فارغًا في جداول جوجل، وانسخ رابطه."),
      link,
      button("احفظ الرابط", async () => {
        const next = core.sheetIdOf(link.value);
        if (!next) return toast("هذا ليس رابط جدول من جداول جوجل.");
        if (next !== id) {
          if (S.sheet?.ready && !confirm("الجدول الجديد غير السابق. ستُكتب فيه كل العمليات بعد ربطه. متأكد؟")) return;
          S.sheet = { id: next, link: link.value.trim(), key: core.newId() + core.newId(), script: null, ready: false };
          S.removed = [];
          S.left = [];
          S.drops = [];
          S.entries.forEach((e) => { e.sheet = "pending"; });
          await save();
        }
        render();
      }, id ? "second" : "main")),
    id && card(h("strong", {}, "2. السماح بالكتابة فيه"),
      muted("الرابط وحده لا يكفي للكتابة. هذه خطوة مرة واحدة، وهي أسهل من الكمبيوتر."),
      h("ol", {},
        h("li", {}, "انسخ السكربت: ", button("انسخ السكربت", () => copy(scriptText(id, S.sheet.key)), "second")),
        h("li", {}, "افتح ", h("a", { href: "https://script.google.com/home/projects/create", target: "_blank", rel: "noopener noreferrer" }, "صفحة سكربت جوجل"), " بالحساب الذي يملك الجدول. حدّد كل ما فيها (Ctrl+A) وامسحه، ومنه سطر ", ltr("function myFunction"), "، ثم الصق السكربت واحفظ. يجب أن يبدأ السطر الأول بـ ", ltr("var SHEET_ID"), "."),
        h("li", {}, "اضغط «نشر» (Deploy) ثم «نشر جديد» (New deployment)، والنوع «تطبيق ويب» (Web app)."),
        h("li", {}, "«التنفيذ باسم» (Execute as): أنا (Me). و«من يملك حق الوصول» (Who has access): أي شخص (Anyone)."),
        h("li", {}, "وافق على الإذن، ثم انسخ رابط تطبيق الويب الذي ينتهي بـ ", ltr("/exec"), " والصقه هنا.")),
      muted("«أي شخص» يعني أن الرابط يستقبل الطلبات، لكن السكربت يرفض كل طلب لا يحمل مفتاحك. فلا ترسل السكربت ولا نصه لأحد."),
      script,
      button("اربط وجرّب", (ev) => busy(ev.currentTarget, "جارٍ التجربة…", async () => {
        const u = core.scriptUrlOf(script.value);
        if (!u) throw new Error("الرابط الصحيح يبدأ بـ script.google.com وينتهي بـ exec.");
        const { name, v = 1 } = await sheetCall({ ...S.sheet, script: u }, { action: "ping" });
        Object.assign(S.sheet, { script: u, name, v, ready: true });
        await save();
        toast("رُبط: " + name);
        render();
        sync();
      }))),
    S.sheet?.ready && !(S.sheet.v >= 2) && card(h("strong", {}, "حدّث السكربت"),
      muted("خانات العهدة وحذفها من الجدول تحتاج نسخته الجديدة. ويبقى الرابط والمفتاح كما هما."),
      h("ol", {},
        h("li", {}, button("انسخ السكربت", () => copy(scriptText(id, S.sheet.key)), "second")),
        h("li", {}, "في مشروعك في جوجل بدّل النص كله به، واحفظ."),
        h("li", {}, "Deploy ← Manage deployments ← ✏️ ← New version ← Deploy. ثم اضغط «اربط وجرّب»."))),
    S.sheet?.ready && card(h("p", {}, "✓ مربوط: " + S.sheet.name), h("div", { className: "pair" },
      external("افتح الجدول", `https://docs.google.com/spreadsheets/d/${id}/edit`),
      external("نزّله إكسيل", `https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`))),
  ];
}

function formScreen(custodyId) {
  const c = custodyId && custodyOf(custodyId);
  const currencies = [...new Set((c ? [c] : S.custodies).flatMap((x) => x.currencies))];
  const names = [...new Set((c ? [c] : S.custodies).flatMap((x) => (x.fields ?? []).map((f) => f.name)))];
  const now = c ? c.form : S.form;
  const set = async (form) => { if (c) c.form = form; else S.form = form; await save(); render(); };
  const link = h("textarea", { rows: 3, dir: "ltr", placeholder: "https://docs.google.com/forms/…" });
  return [
    title("الاستمارة", c ? "#/links/" + c.id : "#/settings"),
    card(h("strong", {}, "رابط الاستمارة"),
      muted("لتفتح معبّأة: افتح استمارتك محررًا، ومن قائمة ⋮ اختر «الحصول على رابط تمت تعبئته مسبقًا»، وأجب عن الأسئلة أي إجابة تجريبية، ثم انسخ الرابط. وفي سؤال البيان اكتب كلمة: البيان، وفي سؤال أي خانة أضفتها اكتب اسمها."),
      muted("ورابط الاستمارة العادي مقبول، لكنها تفتح فارغة."),
      link,
      button(now ? "بدّل الرابط" : "احفظ الرابط", () => {
        const { form, error } = core.parseForm(link.value, currencies, names);
        if (error) return toast(error);
        return set(form);
      })),
    now && card(h("strong", {}, "✓ الرابط الحالي"), h("p", { className: "link", dir: "ltr" }, now.link),
      !now.fields.length && muted("تفتح فارغة، ومعها زر لنسخ تفاصيل العملية."),
      button("احذف الرابط", () => confirm("يُحذف رابط الاستمارة من التطبيق؟") && set(null), "plain")),
    now?.fields.length > 0 && card(h("strong", {}, "ما يُكتب في كل سؤال"),
      muted("خمّنته من إجاباتك التجريبية. راجعه."),
      now.fields.map((f) => h("div", { className: "map" },
        h("p", {}, "إجابتك التجريبية: ", h("b", {}, f.sample || "—")),
        h("select", { "aria-label": "ما يُكتب", onchange: (ev) => { f.role = ev.target.value; set(now); } },
          [...Object.entries(core.FORM_ROLES), ...[...new Set([...names, ...(f.role.startsWith("x:") ? [f.role.slice(2)] : [])])].map((n) => ["x:" + n, "خانة: " + n])].map(([k, t]) => h("option", { value: k, ...(k === f.role ? { selected: true } : {}) }, t))),
        f.role === "ask" && [
          field("اسم السؤال", h("input", { value: f.label ?? "", onchange: async (ev) => { f.label = ev.target.value; await save(); } })),
          field("الخيارات، كل خيار في سطر", h("textarea", { rows: 3, value: f.options ?? "", onchange: async (ev) => { f.options = ev.target.value; await save(); } }), "بنصها كما في الاستمارة. واتركها فارغة إن كان السؤال كتابة."),
        ]))),
    now?.fields.some((f) => f.role === "kind" || f.role === "currency") && card(h("strong", {}, "كلمات استمارتك"),
      muted("إن كان الخيار في استمارتك مكتوبًا بلفظ آخر فاكتبه كما هو فيها."),
      [...(now.fields.some((f) => f.role === "kind") ? ["قبض", "دفع", "تصريف"] : []), ...(now.fields.some((f) => f.role === "currency") ? currencies : [])]
        .map((w) => field(w, h("input", { value: now.words[w] ?? "", placeholder: w, onchange: async (ev) => { now.words[w] = ev.target.value; await save(); } })))),
  ];
}

function groupPicker(current, onpick) {
  const box = h("div", { className: "stack" });
  const choose = async (g, topic) => {
    await onpick({ chat: g.chat, topic: topic?.id ?? null, title: g.title + (topic ? " · " + topic.title : "") });
    toast("رُبطت المجموعة");
    render();
  };
  const pickTopic = async (g, wanted) => {
    if (!g.forum) return choose(g);
    const all = await tg("topics", g.chat);
    const hit = all.find((t) => t.id === wanted);
    if (hit) return choose(g, hit);
    box.replaceChildren(h("strong", {}, "أي موضوع في «" + g.title + "»؟"), ...all.map((t) => button(t.title, () => choose(g, t), "second")));
  };
  const load = async () => {
    const all = await tg("groups");
    if (!all.length) throw new Error("لا مجموعات في حسابك.");
    const list = h("div", { className: "stack" });
    const search = h("input", { type: "search", placeholder: "اكتب اسم المجموعة، أو ألصق رابط رسالة منها" });
    const draw = () => {
      const q = search.value.trim();
      const link = /t(elegram)?\.me\//.test(q) ? core.parseGroup(q) : null;
      const hits = link ? all.filter((g) => (link.chat ? g.chat === link.chat : link.username && g.username?.toLowerCase() === link.username)) : all.filter((g) => g.title.includes(q));
      list.replaceChildren(...hits.slice(0, 15).map((g) => button(g.title, (ev) => busy(ev.currentTarget, "جارٍ الفتح…", () => pickTopic(g, link?.topic)), "second")),
        ...(hits.length > 15 ? [muted("اكتب الاسم لتقلّ القائمة.")] : []),
        ...(!hits.length ? [muted(link?.error ?? "لا مجموعة بهذا الاسم في حسابك.")] : []));
    };
    search.addEventListener("input", draw);
    draw();
    box.replaceChildren(search, list);
  };
  return card(h("strong", {}, "المجموعة"),
    current ? h("p", {}, "✓ " + current.title) : muted("التي تُرسل إليها العمليات. وإن كان فيها مواضيع اخترت الموضوع."),
    button(current ? "غيّر المجموعة" : "اختر المجموعة", (ev) => busy(ev.currentTarget, "جارٍ القراءة…", load), current ? "second" : "main"),
    box);
}

function telegramScreen() {
  const t = S.telegram ?? {};
  const signedIn = async (user) => { S.telegram = { ...S.telegram, user, pending: null }; await save(); toast("تم الدخول"); render(); };
  const top = title("تليجرام", "#/settings");
  if (t.user) {
    return [top,
      card(h("p", {}, "✓ داخل بحساب: " + t.user), muted("تُرسل العمليات باسمك، ولا يُرسل شيء إلا بضغطك «أرسل»."),
        button("سجّل الخروج", async (ev) => {
          if (!confirm("يُحذف الدخول من هذا الجوال. متأكد؟")) return;
          await busy(ev.currentTarget, "جارٍ الخروج…", async () => {
            let failed;
            try { await tg("logOut"); } catch { failed = true; }
            S.telegram = { ...S.telegram, user: null, pending: null };
            await save();
            render();
            if (failed) toast("حُذف الدخول من هنا. أنهِ جلسة «العهدة» أيضًا من تليجرام ← الأجهزة.");
          });
        }, "plain")),
      groupPicker(t.group, async (g) => { S.telegram.group = g; await save(); })];
  }
  if (t.pending?.password) {
    const pass = h("input", { type: "password", autocomplete: "off" });
    return [top, card(h("strong", {}, "التحقق بخطوتين"), muted("كلمة المرور التي وضعتها في تليجرام. لا يحفظها التطبيق."),
      t.pending.hint && muted("التلميح: " + t.pending.hint), pass,
      button("ادخل", (ev) => busy(ev.currentTarget, "جارٍ الدخول…", async () => { await signedIn((await tg("checkPassword", pass.value)).user); })), restart())];
  }
  if (t.pending) {
    const code = h("input", { inputmode: "numeric", autocomplete: "one-time-code", dir: "ltr" });
    const { phone, hash } = t.pending;
    return [top, card(h("strong", {}, "رمز الدخول"),
      muted(t.pending.type === "app" ? "أرسله تليجرام رسالةً داخل تطبيق تليجرام نفسه." : "أرسله تليجرام إلى جوالك."), code,
      button("ادخل", (ev) => busy(ev.currentTarget, "جارٍ الدخول…", async () => {
        const r = await tg("signIn", phone, hash, core.latinDigits(code.value));
        if (r.user) return signedIn(r.user);
        S.telegram.pending = { ...t.pending, password: true, hint: r.hint };
        await save();
        render();
      })),
      button("لم يصل؟ أعد إرساله", (ev) => busy(ev.currentTarget, "جارٍ الطلب…", async () => {
        S.telegram.pending = { phone, ...(await tg("resendCode", phone, hash)) };
        await save();
        render();
      }), "second"), restart())];
  }
  const id = h("input", { inputmode: "numeric", dir: "ltr", autocomplete: "off", value: t.apiId ? String(t.apiId) : "" });
  const secret = h("input", { type: "password", dir: "ltr", autocomplete: "off", value: t.apiHash ?? "" });
  const phone = h("input", { type: "tel", dir: "ltr", autocomplete: "tel", placeholder: "+90…" });
  return [top,
    card(h("strong", {}, "قبل الدخول"),
      h("p", {}, "الدخول يحفظ جلسة حسابك في هذا الجوال. فمن يصل إليها يستطيع قراءة محادثاتك والإرسال باسمك."),
      muted("استعمله في جوالك الشخصي المقفل برمز، وفعّل التحقق بخطوتين في تليجرام. والتطبيق لا يقرأ إلا أسماء مجموعاتك حين تختار، ولا يرسل إلا بضغطك. وتنهي الجلسة متى شئت من تليجرام ← الأجهزة.")),
    card(h("strong", {}, "1. مفتاح التطبيق"),
      muted("يطلبه تليجرام من كل من يدخل من تطبيق خارجي. مرة واحدة فقط:"),
      h("ol", {},
        h("li", {}, "افتح ", h("a", { href: "https://my.telegram.org/apps", target: "_blank", rel: "noopener noreferrer" }, "my.telegram.org"), " وادخل برقمك."),
        h("li", {}, "أنشئ تطبيقًا بأي اسم، ثم انسخ الرقم (api_id) والمفتاح (api_hash). ولا ترسلهما لأحد.")),
      field("الرقم api_id", id), field("المفتاح api_hash", secret)),
    card(h("strong", {}, "2. رقم جوالك في تليجرام"), field("بمفتاح الدولة", phone),
      button("أرسل لي الرمز", (ev) => busy(ev.currentTarget, "جارٍ الطلب…", async () => {
        const apiId = Number(core.latinDigits(id.value));
        const apiHash = secret.value.trim();
        const number = core.phoneOf(phone.value);
        if (!Number.isInteger(apiId) || apiId < 1 || !/^[0-9a-f]{32}$/i.test(apiHash)) throw new Error("انسخ الرقم والمفتاح كاملين من my.telegram.org.");
        if (!number) throw new Error("اكتب الرقم بمفتاح الدولة، مثل ‎+90…");
        S.telegram = { ...S.telegram, apiId, apiHash };
        await save();
        const r = await tg("sendCode", number);
        if (r.user) return signedIn(r.user);
        // يبقى إن أغلق الآيفون التطبيق وأنت تقرأ الرمز في تليجرام.
        S.telegram.pending = { phone: number, ...r };
        await save();
        render();
      })))];
}

const restart = () => button("ابدأ من جديد", async () => { S.telegram.pending = null; await save(); render(); }, "plain");

function links(id) {
  const c = custodyOf(id);
  if (!c) return custody(id);
  c.fields ??= [];
  const editor = fieldsEditor(c.fields, async (added, removing) => {
    if (removing) return confirm(`لن تظهر «${removing.name}» في العمليات الجديدة. وما كُتب فيها من قبل يبقى. متأكد؟`) && (c.dropped = [...(c.dropped ?? []), removing.name], true);
    if (added) c.dropped = (c.dropped ?? []).filter((n) => n !== added.name);
    await save();
    return true;
  });
  return [
    title("إعدادات " + c.name, "#/c/" + id),
    card(h("strong", {}, "خانات العهدة"), editor.box),
    currenciesCard(c),
    muted("الاستمارة والمجموعة: اتركهما كما هما لتستعمل العامتين من الإعدادات."),
    linkRow("استمارة هذه العهدة", c.form ? "خاصة بها" : "العامة", "#/form/" + id),
    S.telegram?.user ? groupPicker(c.group, async (g) => { c.group = g; await save(); }) : linkRow("تليجرام", "سجّل الدخول أولًا", "#/telegram"),
    c.group && button("ارجع إلى المجموعة العامة", async () => { c.group = null; await save(); render(); }, "plain"),
    deleteCard(c),
  ];
}

function deleteCard(c) {
  const mine = entriesOf(c.id);
  const linked = S.sheet?.ready;
  const waiting = linked ? mine.filter((e) => e.sheet === "pending").length : 0;
  const drop = async (from) => {
    S.custodies = S.custodies.filter((x) => x !== c);
    S.entries = S.entries.filter((e) => e.custody !== c.id);
    if (from === "sheet") S.drops.push({ name: c.name, empty: !mine.length });
    if (from === "app" && linked) S.left.push(c.name);
    await save();
    for (const e of mine) if (e.photo) await store.dropPhoto(e.id);
    toast("حُذفت «" + c.name + "»");
    back("#/");
    sync();
  };
  const what = mine.length ? `«${c.name}» وعملياتها (${mine.length}) وصورها` : `«${c.name}»`;
  if (!linked || !mine.length) {
    return card(h("strong", {}, "حذف العهدة"),
      button("احذف العهدة", () => confirm(`تُحذف ${what} نهائيًّا من التطبيق. متأكد؟`) && drop(linked ? "sheet" : "app"), "danger"));
  }
  return card(h("strong", {}, "حذف العهدة"),
    muted("من التطبيق فقط: تبقى ورقتها في جدولك، وتستطيع إعادتها من الإعدادات. وصور الفواتير لا تعود."),
    button("احذفها من التطبيق فقط", () => confirm(`تُحذف ${what} من التطبيق، وتبقى ورقتها في جدولك.` + (waiting ? ` ومنها ${waiting} لم تصل إلى الجدول، فستضيع.` : "") + " متأكد؟") && drop("app"), "second"),
    button("احذفها من التطبيق والجدول", () => confirm(`تُحذف ${what} من التطبيق، وتُحذف ورقتها كلها من جدولك. ولا يمكن التراجع من التطبيق. وما أُرسل إلى تليجرام أو الاستمارة يبقى. متأكد؟`) && drop("sheet"), "danger"));
}

// --- التنقل ---

const ROUTES = { theme: themeScreen, share: shareScreen, receive: receiveScreen, got: gotScreen,
  "": home, custody: newCustody, c: custody, new: (id) => entryForm(id), e: entry, settings, sheet: sheetScreen, form: formScreen, telegram: telegramScreen, links,
  edit: (id) => { const e = S.entries.find((x) => x.id === id); return e ? entryForm(e.custody, e) : entry(id); },
};
let shown;
function render() {
  const [name = "", arg] = location.hash.replace(/^#\/?/, "").split("/");
  const y = shown === location.hash ? scrollY : 0;
  shown = location.hash;
  root.replaceChildren(...(ROUTES[name] ?? home)(arg).flat(9).filter(Boolean));
  scrollTo(0, y);
}

addEventListener("hashchange", render);
addEventListener("online", sync);
document.addEventListener("visibilitychange", async () => {
  if (document.hidden || !S) return;
  await saving.catch(() => {});
  if (await store.isStale(S).catch(() => false)) return location.reload();
  sync();
});

try {
  S = await store.load();
  navigator.storage?.persist?.().catch(() => {});
  render();
  if (sessionStorage.getItem("reloaded")) {
    sessionStorage.removeItem("reloaded");
    toast("كان التطبيق مفتوحًا في صفحة أخرى، فحُدّثت هذه. أعد آخر خطوة.");
  }
  sync();
} catch {
  root.replaceChildren(card(h("strong", {}, "تعذّر فتح التخزين في هذا المتصفح"), muted("افتحه في سفاري خارج وضع التصفح الخاص.")));
}
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
