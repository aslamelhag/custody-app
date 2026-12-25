// السكربت الذي يضعه كل مستخدم في حسابه في جوجل، ليكتب التطبيق في جدوله.

const BODY = String.raw`
var HEAD = ['التاريخ', 'البيان', 'قبض', 'دفع', 'العملة', 'النوع', 'الرصيد', 'المعرّف'];

function doGet() {
  return ContentService.createTextOutput('العهدة: السكربت يعمل. انسخ رابط هذه الصفحة إلى التطبيق.');
}

function doPost(e) {
  var out, lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var q = JSON.parse(e.postData.contents);
    if (q.key !== KEY) throw new Error('bad_key');
    out = handle(q, SpreadsheetApp.openById(SHEET_ID));
  } catch (err) {
    out = { ok: false, error: String((err && err.message) || err) };
  } finally {
    lock.releaseLock();
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function handle(q, book) {
  if (q.action === 'ping') return { ok: true, name: book.getName() };
  if (q.action === 'list') return { ok: true, tabs: ours(book).map(function (s) { return { name: s.getName(), rows: read(s, book) }; }) };
  if (q.action === 'put') {
    var target = tab(book, q.tab);
    ours(book).forEach(function (s) { if (s.getName() !== q.tab) drop(s, q.id); });
    var at = find(target, q.id);
    if (at.length !== q.rows.length) {
      drop(target, q.id);
      at = q.rows.map(function (r, i) { return Math.max(target.getLastRow(), 1) + 1 + i; });
    }
    q.rows.forEach(function (r, i) {
      target.getRange(at[i], 1, 1, 8).setValues([[text(r.date), text(r.statement), r.receive, r.pay, text(r.currency), text(r.kind), '', text(r.id)]]);
    });
    balance(target);
    return { ok: true };
  }
  if (q.action === 'remove') {
    ours(book).forEach(function (s) { if (drop(s, q.id)) balance(s); });
    return { ok: true };
  }
  throw new Error('bad_action');
}

// نص يبدأ بـ = أو ما يشبهها لا يصير معادلة، والتاريخ يبقى كما كُتب.
function text(v) {
  v = String(v);
  return v === '' ? '' : "'" + v;
}

function isOurs(s) {
  if (s.getLastRow() < 1) return false;
  return s.getRange(1, 1, 1, 8).getValues()[0].join('|') === HEAD.join('|');
}

function ours(book) { return book.getSheets().filter(isOurs); }

function tab(book, name) {
  var s = book.getSheetByName(name);
  if (s && isOurs(s)) return s;
  if (s && s.getLastRow() > 0) throw new Error('tab_taken');
  if (!s) s = book.insertSheet(name);
  s.getRange(1, 1, 1, 8).setValues([HEAD]).setFontWeight('bold');
  s.setRightToLeft(true);
  s.setFrozenRows(1);
  s.setColumnWidth(2, 320);
  return s;
}

function find(s, id) {
  var n = s.getLastRow() - 1, at = [];
  if (n < 1) return at;
  s.getRange(2, 8, n, 1).getValues().forEach(function (r, i) {
    if (String(r[0]).split('#')[0] === id) at.push(i + 2);
  });
  return at;
}

function drop(s, id) {
  var at = find(s, id);
  at.reverse().forEach(function (row) { s.deleteRow(row); });
  return at.length;
}

function balance(s) {
  var n = s.getLastRow() - 1, sums = {};
  if (n < 1) return;
  var out = s.getRange(2, 1, n, 8).getValues().map(function (r) {
    var c = String(r[4]);
    sums[c] = (sums[c] || 0) + Math.round((Number(r[2]) || 0) * 100) - Math.round((Number(r[3]) || 0) * 100);
    return [sums[c] / 100];
  });
  s.getRange(2, 7, n, 1).setValues(out);
}

// ما كُتب في الجدول باليد يأخذ معرّفًا، فيصل إلى التطبيق عند الاسترجاع.
function read(s, book) {
  var n = s.getLastRow() - 1;
  if (n < 1) return [];
  var rows = s.getRange(2, 1, n, 8).getValues(), added = false;
  rows.forEach(function (r, i) {
    if (!r[7] && r[4] && (r[2] || r[3])) {
      r[7] = 'm' + Utilities.getUuid().replace(/-/g, '').slice(0, 15);
      s.getRange(i + 2, 8).setValue(text(r[7]));
      added = true;
    }
  });
  if (added) balance(s);
  return rows.filter(function (r) { return r[7]; }).map(function (r) {
    var d = r[0] instanceof Date ? Utilities.formatDate(r[0], book.getSpreadsheetTimeZone(), 'yyyy-MM-dd') : String(r[0]);
    return { date: d, statement: String(r[1]), receive: r[2], pay: r[3], currency: String(r[4]), kind: String(r[5]), id: String(r[7]) };
  });
}
`;

export const scriptText = (sheetId, key) =>
  `var SHEET_ID = ${JSON.stringify(sheetId)};\nvar KEY = ${JSON.stringify(key)}; // سرّ بينك وبين تطبيقك، لا تنشره\n${BODY}`;
