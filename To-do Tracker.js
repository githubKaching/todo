// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-green; icon-glyph: check-square;

// To-do Tracker — a Scriptable checklist widget with recurring items and history.
// Widget: shows what's due now, what's done, and each item's tally (e.g. 20/26).
// Tap the widget (or run the script) to tick items, add items, set how they repeat, and see history.
// Data lives in Scriptable's Documents folder (iCloud if enabled), one list per phone.

const FILE = "todo-tracker.json";
const DAY = 86400000;
const LOCALE = "en-AU";

// ---------- storage ----------
const fm = (() => { try { return FileManager.iCloud(); } catch (e) { return FileManager.local(); } })();
const PATH = fm.joinPath(fm.documentsDirectory(), FILE);

async function load() {
  try {
    if (!fm.fileExists(PATH)) return { items: [] };
    if (fm.isFileStoredIniCloud(PATH) && !fm.isFileDownloaded(PATH)) await fm.downloadFileFromiCloud(PATH);
    const d = JSON.parse(fm.readString(PATH));
    return Array.isArray(d?.items) ? d : { items: [] };
  } catch (e) {
    return { items: [] };
  }
}
const save = data => fm.writeString(PATH, JSON.stringify(data));

// ---------- dates (whole days, local calendar) ----------
const dayOf = d => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY);
const today = () => dayOf(new Date());
const keyOf = n => new Date(n * DAY).toISOString().slice(0, 10);
const fromKey = k => { const [y, m, d] = k.split("-").map(Number); return Date.UTC(y, m - 1, d) / DAY; };
const sayDay = n => new Date(n * DAY).toLocaleDateString(LOCALE, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

// ---------- repeat rules ----------
// repeat: "none" | "daily" | "weekly" | "monthly" | "every" (with every: N days)
const label = it => ({ none: "One-off", daily: "Daily", weekly: "Weekly", monthly: "Monthly" }[it.repeat] ?? "Every " + it.every + " days");
const unit = it => ({ daily: "days", weekly: "weeks", monthly: "months" }[it.repeat] ?? "rounds");
// The period a day falls in. Weeks start on Monday (day 0 of 1970 was a Thursday).
function period(it, n) {
  switch (it.repeat) {
    case "daily": return n;
    case "weekly": return Math.floor((n + 3) / 7);
    case "monthly": { const d = new Date(n * DAY); return d.getUTCFullYear() * 12 + d.getUTCMonth(); }
    case "every": return Math.floor((n - fromKey(it.created)) / it.every);
    default: return 0;
  }
}

function stats(it) {
  const now = today();
  if (it.repeat === "none") {
    const last = it.log.length ? fromKey(it.log[it.log.length - 1]) : null;
    return { doneNow: last != null, last, oneOff: true };
  }
  const first = period(it, fromKey(it.created)), cur = period(it, now), total = cur - first + 1;
  const hit = new Set(it.log.map(k => period(it, fromKey(k))).filter(p => p >= first && p <= cur));
  const doneNow = hit.has(cur);
  let streak = 0; for (let p = doneNow ? cur : cur - 1; hit.has(p); p--) streak++;
  let best = 0, run = 0; for (let p = first; p <= cur; p++) { run = hit.has(p) ? run + 1 : 0; best = Math.max(best, run); }
  const last = it.log.length ? fromKey(it.log[it.log.length - 1]) : null;
  const strip = Array.from({ length: Math.min(14, total) }, (_, i) => hit.has(cur - Math.min(14, total) + 1 + i) ? "■" : "□").join("");
  return { doneNow, hits: hit.size, total, streak, best, last, strip, cur };
}
const tally = it => { const s = stats(it); return s.oneOff ? (s.doneNow ? "Done" : "") : s.hits + "/" + s.total; };

function toggle(it) {
  const s = stats(it);
  if (s.oneOff) it.log = s.doneNow ? [] : [keyOf(today())];
  else if (s.doneNow) it.log = it.log.filter(k => period(it, fromKey(k)) !== s.cur);
  else it.log.push(keyOf(today()));
  it.log.sort();
}

// What shows: everything, except one-offs ticked before today. Open items first.
function visible(data) {
  const now = today();
  return data.items
    .filter(it => !(it.repeat === "none" && it.log.length && fromKey(it.log[it.log.length - 1]) < now))
    .sort((a, b) => stats(a).doneNow - stats(b).doneNow);
}

// ---------- widget ----------
const C = {
  bg: Color.dynamic(new Color("#F5F2EA"), new Color("#1D1C1A")),
  ink: Color.dynamic(new Color("#1D1C1A"), new Color("#F5F2EA")),
  soft: Color.dynamic(new Color("#6B675E"), new Color("#A9A498")),
  accent: Color.dynamic(new Color("#2F7D4F"), new Color("#6FCF97")),
};

function buildWidget(data) {
  const w = new ListWidget();
  w.backgroundColor = C.bg;
  w.setPadding(14, 16, 14, 16);
  w.url = URLScheme.forRunningScript();
  const fam = config.widgetFamily ?? "large";
  const max = { small: 4, medium: 4, large: 11, extraLarge: 11 }[fam] ?? 6;
  const showTally = fam !== "small";
  const items = visible(data), left = items.filter(it => !stats(it).doneNow).length;

  const head = w.addStack(); head.centerAlignContent();
  const title = head.addText("To-do"); title.font = Font.boldSystemFont(15); title.textColor = C.ink;
  head.addSpacer();
  const count = head.addText(items.length ? (left ? left + " left" : "All done") : ""); count.font = Font.mediumSystemFont(13); count.textColor = left ? C.soft : C.accent;
  w.addSpacer(8);

  if (!items.length) {
    const t = w.addText("Nothing yet. Tap to add an item."); t.font = Font.systemFont(13); t.textColor = C.soft;
  }
  for (const it of items.slice(0, max)) {
    const done = stats(it).doneNow, row = w.addStack(); row.centerAlignContent();
    const icon = row.addImage(SFSymbol.named(done ? "checkmark.circle.fill" : "circle").image);
    icon.imageSize = new Size(15, 15); icon.tintColor = done ? C.accent : C.soft;
    row.addSpacer(6);
    const name = row.addText(it.name); name.font = Font.systemFont(13); name.lineLimit = 1; name.textColor = done ? C.soft : C.ink;
    if (showTally) { row.addSpacer(); const t = row.addText(tally(it)); t.font = Font.monospacedDigitSystemFont(12, 0); t.textColor = C.soft; }
    w.addSpacer(5);
  }
  if (items.length > max) { const more = w.addText("+" + (items.length - max) + " more"); more.font = Font.systemFont(12); more.textColor = C.soft; }
  w.addSpacer();
  const midnight = new Date(); midnight.setHours(24, 0, 5, 0);
  w.refreshAfterDate = midnight;
  return w;
}

// ---------- app ----------
async function ask(title, message, actions, destructive) {
  const a = new Alert(); a.title = title; if (message) a.message = message;
  actions.forEach(x => a.addAction(x)); if (destructive) a.addDestructiveAction(destructive); a.addCancelAction("Cancel");
  return a.presentSheet();
}

async function pickRepeat() {
  const i = await ask("How often?", null, ["One-off", "Daily", "Weekly", "Monthly", "Every N days"]);
  if (i < 0) return null;
  if (i < 4) return { repeat: ["none", "daily", "weekly", "monthly"][i] };
  const a = new Alert(); a.title = "Every how many days?"; a.addTextField("3").setNumberPadKeyboard(); a.addAction("OK"); a.addCancelAction("Cancel");
  if ((await a.presentAlert()) < 0) return null;
  const n = parseInt(a.textFieldValue(0), 10);
  return n >= 2 && n <= 365 ? { repeat: "every", every: n } : null;
}

async function addItem(data) {
  const a = new Alert(); a.title = "New item"; a.addTextField("e.g. Water the plants"); a.addAction("Next"); a.addCancelAction("Cancel");
  if ((await a.presentAlert()) < 0) return;
  const name = a.textFieldValue(0).trim(); if (!name) return;
  const rep = await pickRepeat(); if (!rep) return;
  data.items.push({ id: Date.now().toString(36), name, ...rep, created: keyOf(today()), log: [] });
  save(data);
}

function historyText(it) {
  const s = stats(it);
  if (s.oneOff) return label(it) + ", added " + sayDay(fromKey(it.created)) + "\n" + (s.doneNow ? "Done " + sayDay(s.last) : "Not done yet");
  const pct = s.total ? Math.round(s.hits / s.total * 100) : 0;
  return [label(it) + ", since " + sayDay(fromKey(it.created)),
    "Checked off " + s.hits + " of " + s.total + " " + unit(it) + " (" + pct + "%)",
    "Current streak: " + s.streak + " · best: " + s.best,
    "Last " + s.strip.length + ": " + s.strip,
    "Last done: " + (s.last != null ? sayDay(s.last) : "never")].join("\n");
}

async function itemMenu(data, it) {
  const i = await ask(it.name, historyText(it), ["Rename", "Change how often"], "Delete");
  if (i === 0) {
    const a = new Alert(); a.title = "Rename"; a.addTextField("Name", it.name); a.addAction("Save"); a.addCancelAction("Cancel");
    if ((await a.presentAlert()) === 0 && a.textFieldValue(0).trim()) it.name = a.textFieldValue(0).trim();
  } else if (i === 1) {
    const rep = await pickRepeat(); if (rep) { delete it.every; Object.assign(it, rep); }
  } else if (i === 2) {
    const sure = await ask("Delete " + it.name + "?", "Its history goes too. This can't be undone.", [], "Delete");
    if (sure === 0) data.items = data.items.filter(x => x !== it);
  }
  save(data);
}

async function runApp(data) {
  const t = new UITable(); t.showSeparators = true;
  const build = () => {
    t.removeAllRows();
    const h = new UITableRow(); h.isHeader = true; h.addText("To-do", "Tap an item to tick it · ⋯ for history");
    t.addRow(h);
    for (const it of visible(data)) {
      const s = stats(it), r = new UITableRow(); r.height = 60; r.dismissOnSelect = false;
      const sub = label(it) + (s.oneOff ? "" : " · " + s.hits + "/" + s.total + " " + unit(it) + (s.streak > 1 ? " · streak " + s.streak : ""));
      const cell = r.addText((s.doneNow ? "✓  " : "○  ") + it.name, sub); cell.widthWeight = 85;
      if (s.doneNow) cell.titleColor = Color.gray();
      r.onSelect = () => { toggle(it); save(data); build(); };
      const more = r.addButton("⋯"); more.widthWeight = 15; more.rightAligned();
      more.onTap = () => { itemMenu(data, it).then(build); };
      t.addRow(r);
    }
    const add = new UITableRow(); add.height = 56; add.dismissOnSelect = false;
    add.addText("＋  Add item").titleColor = Color.blue();
    add.onSelect = () => { addItem(data).then(build); };
    t.addRow(add);
    t.reload();
  };
  build();
  await t.present(false);
}

// ---------- main ----------
const data = await load();
if (config.runsInWidget) Script.setWidget(buildWidget(data));
else await runApp(data);
Script.complete();
