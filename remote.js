// الاتصال بجدول المستخدم، من جواله مباشرة وبلا خادم وسيط.

const SHEET_ERRORS = {
  bad_key: "المفتاح لا يطابق. انسخ السكربت من التطبيق مرة أخرى وانشره من جديد.",
  bad_action: "السكربت في جوجل نسخة قديمة. حدّثه من: الإعدادات ← جدول الإكسيل.",
  tab_taken: "في الجدول ورقة بهذا الاسم فيها شيء آخر. غيّر اسمها في الجدول.",
};

export async function sheetCall(sheet, query) {
  let answer;
  try {
    // نص عادي، فلا يطلب المتصفح إذنًا مسبقًا لا يجيب عنه جوجل.
    const r = await fetch(sheet.script, {
      method: "POST", redirect: "follow", headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ key: sheet.key, ...query }), signal: AbortSignal.timeout(40000),
    });
    answer = await r.text();
  } catch {
    throw new Error("لم يرد السكربت. تأكد أن سطره الأول يبدأ بـ var SHEET_ID وليس فوقه function myFunction، وأنه منشور لـ«أي شخص»، ثم انشره «نسخة جديدة». وتأكد من الإنترنت.");
  }
  let data;
  try { data = JSON.parse(answer); } catch { throw new Error("رد جوجل بصفحة لا بنتيجة. راجع نشر السكربت: «التنفيذ باسمي» و«الوصول: أي شخص»."); }
  if (!data.ok) throw Object.assign(new Error(SHEET_ERRORS[data.error] ?? "رفض الجدول: " + data.error), { refused: true });
  return data;
}
