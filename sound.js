// أصوات الأصل: لمسة وفتح وإغلاق ونجاح وخطأ. ولا توقف ما يسمعه المستخدم، وتسكت مع زر الصامت.
const clips = {};
export const on = () => localStorage.getItem("sound") !== "off";
export const set = (yes) => localStorage.setItem("sound", yes ? "on" : "off");
export function play(name) {
  if (!on()) return;
  try {
    if (navigator.audioSession) navigator.audioSession.type = "ambient";
    const a = (clips[name] ??= new Audio(`sound-${name}.wav`));
    a.currentTime = 0;
    a.volume = 0.6;
    a.play().catch(() => {});
  } catch { /* الصوت زينة، فلا يوقف شيئًا. */ }
}
