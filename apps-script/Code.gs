/**
 * 凱克行程表：Google Apps Script 後端
 *
 * 貼到試算表的「擴充功能 → Apps Script」，部署成「網頁應用程式」。
 * - GET  ?action=events  → 公開行程（私人類別只回傳「忙碌」與時間）
 * - POST {action, password, ...} → 輸入頁用：login / list / add / update / delete /
 *   addHolidays / importHolidays / deleteHolidays / setRule / setCategories
 *
 * 密碼放在「專案設定 → 指令碼屬性」，名稱 ADMIN_PASSWORD。
 */

// 試算表 ID（網址 /d/ 和 /edit 中間那段）。這樣不管 Apps Script 綁在哪裡，都會讀寫這個試算表。
const SPREADSHEET_ID = '1_78Ih1DbmHineNBDDQhZ7x-FJfBevtK2dSUWVlSumDs'; // 例：'1AbC...xyz'，留空則使用綁定的試算表

const SHEET_NAME = '行程';
const HEADERS = ['ID', '日期', '開始', '結束', '類別', '名稱', '地點/備註', '更新時間', '預約玩家'];
// 「預約玩家」只在輸入頁看得到；toPublic_ 不會輸出它。

// 類別存在「類別」分頁，可以在輸入頁管理。私人類別在公開頁只顯示「忙碌」，名稱與備註不會送出。
const CAT_SHEET = '類別';
const DEFAULT_CATEGORIES = [
  ['凱克私團', '#c8102e', false], ['帶本', '#1f6fb2', false], ['打本', '#16897a', false], ['測本', '#d96c00', false],
  ['遊域', '#2f7d32', false], ['劇光燈', '#b8860b', false], ['從前從前', '#8e3fa8', false], ['時光繹站', '#00838f', false],
  ['上班', '#8a8f98', true], ['私人行程', '#8a8f98', true], ['不在台北', '#8a8f98', true], ['補眠', '#8a8f98', true], ['暫時鎖定', '#8a8f98', true]
];
const NEW_CAT_COLOR = '#7a4fb0';
const BUSY_LABEL = '忙碌';

const MAX_BATCH = 500;

// 自動排班：規則存在指令碼屬性 WORK_RULE，可以在輸入頁修改
const HOLIDAY_SHEET = '假日';
const DEFAULT_RULE = { on: true, days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00', cat: '上班' };
const AUTO_MONTHS_BACK = 1;   // 自動排班往前產生幾個月
const AUTO_MONTHS_AHEAD = 12; // 往後產生幾個月

/* ---------- HTTP ---------- */

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'events';
  if (action !== 'events') return json_({ ok: false, error: 'unknown action' });

  const cache = CacheService.getScriptCache();
  let out = cache.get('public');
  if (!out) {
    const cats = readCategories_();
    const priv = privateSet_(cats);
    out = JSON.stringify({
      ok: true,
      updated: new Date().toISOString(),
      categories: cats.filter(c => !c.private).map(c => ({ name: c.name, color: c.color })),
      events: allEvents_().map(ev => toPublic_(ev, priv))
    });
    if (out.length < 90000) cache.put('public', out, 120);
  }
  return ContentService.createTextOutput(out).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  let req;
  try {
    req = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: '資料格式錯誤' });
  }
  if (!checkPassword_(req.password)) {
    Utilities.sleep(1500);
    return json_({ ok: false, error: '密碼錯誤' });
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    switch (req.action) {
      case 'login':
        return json_({ ok: true });
      case 'list':
        return json_({ ok: true, events: allEvents_(true), holidays: readHolidays_(), rule: getRule_(), categories: readCategories_() });
      case 'setCategories':
        return json_(setCategories_(req.categories || []));
      case 'addHolidays':
        return json_(addHolidays_(req.holidays || []));
      case 'importHolidays':
        return json_(importHolidays_(req.year));
      case 'deleteHolidays':
        return json_(deleteHolidays_(req.dates || []));
      case 'setRule':
        return json_(setRule_(req.rule || {}));
      case 'add':
        return json_(addEvents_(req.events || []));
      case 'update':
        return json_(updateEvent_(req.event || {}));
      case 'delete':
        return json_(deleteEvents_(req.ids || []));
      default:
        return json_({ ok: false, error: 'unknown action' });
    }
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    CacheService.getScriptCache().remove('public');
    lock.releaseLock();
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function checkPassword_(pw) {
  const real = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
  return !!real && typeof pw === 'string' && pw === real;
}

/* ---------- 資料表 ---------- */

function ss_() {
  return SPREADSHEET_ID ? SpreadsheetApp.openById(SPREADSHEET_ID) : SpreadsheetApp.getActive();
}

function sheet_() {
  const ss = ss_();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME, 0);
    sh.getRange('A:I').setNumberFormat('@'); // 全部存成文字，避免被轉成日期格式
    sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.setColumnWidth(1, 80);
    sh.setColumnWidth(6, 180);
    sh.setColumnWidth(7, 140);
  } else if (sh.getRange(1, 9).getDisplayValue() !== HEADERS[8]) {
    // 舊的分頁沒有「預約玩家」欄：補上標題
    sh.getRange('I:I').setNumberFormat('@');
    sh.getRange(1, 9).setValue(HEADERS[8]).setFontWeight('bold');
  }
  return sh;
}

/** 讀出所有行程。fillIds=true 時，替手動輸入、沒有 ID 的列補上 ID。 */
function readEvents_(fillIds) {
  const sh = sheet_();
  const last = sh.getLastRow();
  if (last < 2) return [];
  const rows = sh.getRange(2, 1, last - 1, 9).getDisplayValues();
  const events = [];
  rows.forEach((r, i) => {
    const date = normDate_(r[1]);
    if (!date) return;
    let id = String(r[0]).trim();
    if (!id && fillIds) {
      id = newId_();
      sh.getRange(i + 2, 1).setValue(id);
    }
    events.push({
      id: id,
      date: date,
      start: normTime_(r[2]),
      end: normTime_(r[3]),
      cat: String(r[4]).trim(),
      name: String(r[5]).trim(),
      note: String(r[6]).trim(),
      player: String(r[8]).trim()
    });
  });
  events.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  return events;
}

function toPublic_(ev, priv) {
  const base = { date: ev.date, start: ev.start, end: ev.end };
  if (ev.auto) { base.cat = BUSY_LABEL; base.busy = true; return base; }
  if (priv[ev.cat]) {
    base.cat = BUSY_LABEL;
    base.busy = true;
  } else {
    base.cat = ev.cat;
    base.name = ev.name;
    base.note = ev.note;
  }
  return base;
}

function clean_(ev) {
  const date = normDate_(ev.date);
  if (!date) throw new Error('日期格式錯誤：' + ev.date);
  const cat = String(ev.cat || '').trim();
  if (!cat) throw new Error('請選擇類別');
  return [
    date,
    normTime_(ev.start),
    normTime_(ev.end),
    cat,
    String(ev.name || '').trim(),
    String(ev.note || '').trim(),
    String(ev.player || '').trim()
  ];
}

function addEvents_(list) {
  if (!Array.isArray(list) || !list.length) return { ok: false, error: '沒有要新增的行程' };
  if (list.length > MAX_BATCH) return { ok: false, error: '一次最多新增 ' + MAX_BATCH + ' 筆' };
  const now = stamp_();
  const rows = list.map(ev => { const v = clean_(ev); return [newId_()].concat(v.slice(0, 6), [now, v[6]]); });
  ensureCategories_(rows.map(r => r[4]));
  const sh = sheet_();
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, HEADERS.length).setNumberFormat('@').setValues(rows);
  return { ok: true, added: rows.length };
}

function updateEvent_(ev) {
  const row = findRow_(ev.id);
  if (!row) return { ok: false, error: '找不到這筆行程，可能已被刪除' };
  const vals = clean_(ev);
  ensureCategories_([vals[3]]);
  sheet_().getRange(row, 2, 1, 8).setValues([vals.slice(0, 6).concat([stamp_(), vals[6]])]);
  return { ok: true };
}

function deleteEvents_(ids) {
  const sh = sheet_();
  const last = sh.getLastRow();
  if (last < 2) return { ok: true, deleted: 0 };
  const col = sh.getRange(2, 1, last - 1, 1).getDisplayValues().map(r => String(r[0]).trim());
  const want = {};
  ids.forEach(id => { if (id) want[id] = true; });
  const rows = [];
  col.forEach((id, i) => { if (want[id]) rows.push(i + 2); });
  rows.sort((a, b) => b - a).forEach(r => sh.deleteRow(r));
  return { ok: true, deleted: rows.length };
}

function findRow_(id) {
  if (!id) return 0;
  const sh = sheet_();
  const last = sh.getLastRow();
  if (last < 2) return 0;
  const col = sh.getRange(2, 1, last - 1, 1).getDisplayValues();
  for (let i = 0; i < col.length; i++) if (String(col[i][0]).trim() === id) return i + 2;
  return 0;
}

function newId_() {
  return Utilities.getUuid().replace(/-/g, '').slice(0, 10);
}

function stamp_() {
  return Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm');
}

/* ---------- 類別 ---------- */

function catSheet_() {
  const ss = ss_();
  let sh = ss.getSheetByName(CAT_SHEET);
  if (!sh) {
    sh = ss.insertSheet(CAT_SHEET, Math.min(2, ss.getSheets().length));
    sh.getRange('A:C').setNumberFormat('@');
    sh.getRange(1, 1, 1, 3).setValues([['名稱', '顏色', '私人']]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange(2, 1, DEFAULT_CATEGORIES.length, 3)
      .setValues(DEFAULT_CATEGORIES.map(c => [c[0], c[1], c[2] ? '是' : '']));
  }
  return sh;
}

function readCategories_() {
  const sh = catSheet_();
  const last = sh.getLastRow();
  if (last < 2) return [];
  const seen = {};
  return sh.getRange(2, 1, last - 1, 3).getDisplayValues()
    .map(r => ({
      name: String(r[0]).trim(),
      color: normColor_(r[1]),
      private: /^(是|y|yes|true|v|1|✓|✔)$/i.test(String(r[2]).trim())
    }))
    .filter(c => c.name && !seen[c.name] && (seen[c.name] = true));
}

function privateSet_(cats) {
  const o = {};
  cats.forEach(c => { if (c.private) o[c.name] = true; });
  return o;
}

function normColor_(v) {
  const s = String(v || '').trim();
  return /^#[0-9a-f]{6}$/i.test(s) ? s.toLowerCase() : NEW_CAT_COLOR;
}

/** 行程用到清單裡沒有的類別時，自動加進清單（公開） */
function ensureCategories_(names) {
  const have = {};
  readCategories_().forEach(c => { have[c.name] = true; });
  const add = [];
  names.forEach(n => { if (n && !have[n]) { have[n] = true; add.push([n, NEW_CAT_COLOR, '']); } });
  if (add.length) {
    const sh = catSheet_();
    sh.getRange(sh.getLastRow() + 1, 1, add.length, 3).setNumberFormat('@').setValues(add);
  }
}

/**
 * 用整份清單取代類別。項目可以帶 from（原本的名稱）表示改名，
 * 改名會一併更新「行程」分頁和自動排班規則。還有行程使用的類別不能刪除。
 */
function setCategories_(list) {
  if (!Array.isArray(list) || !list.length) return { ok: false, error: '至少要有一個類別' };
  const cats = [];
  const names = {};
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    const name = String(c.name || '').trim();
    if (!name) return { ok: false, error: '類別名稱不能空白' };
    if (names[name]) return { ok: false, error: '類別「' + name + '」重複了' };
    names[name] = true;
    cats.push({ name: name, color: normColor_(c.color), private: !!c.private, from: String(c.from || '').trim() });
  }

  const renames = {};
  cats.forEach(c => { if (c.from && c.from !== c.name) renames[c.from] = c.name; });
  const kept = {};
  cats.forEach(c => { kept[c.from || c.name] = true; });

  // 檢查被刪掉的類別有沒有行程在用
  const events = readEvents_();
  const used = {};
  events.forEach(ev => { used[ev.cat] = (used[ev.cat] || 0) + 1; });
  const removed = readCategories_().map(c => c.name).filter(n => !kept[n] && used[n]);
  if (removed.length) {
    return { ok: false, error: '「' + removed[0] + '」還有 ' + used[removed[0]] + ' 筆行程在用，請先修改那些行程再刪除' };
  }

  const rule = getRule_();
  const ruleCat = renames[rule.cat] || rule.cat;
  if (rule.on && !names[ruleCat]) return { ok: false, error: '自動排班使用「' + rule.cat + '」，不能刪除' };

  // 改名：更新行程
  if (Object.keys(renames).length) {
    const sh = sheet_();
    const last = sh.getLastRow();
    if (last >= 2) {
      const rng = sh.getRange(2, 5, last - 1, 1);
      const col = rng.getDisplayValues().map(r => [renames[String(r[0]).trim()] || r[0]]);
      rng.setValues(col);
    }
    if (ruleCat !== rule.cat) setRule_(Object.assign({}, rule, { cat: ruleCat }));
  }

  const sh = catSheet_();
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 3).clearContent();
  sh.getRange(2, 1, cats.length, 3).setNumberFormat('@')
    .setValues(cats.map(c => [c.name, c.color, c.private ? '是' : '']));
  return { ok: true };
}

/* ---------- 自動排班與假日 ---------- */

function getRule_() {
  const raw = PropertiesService.getScriptProperties().getProperty('WORK_RULE');
  let r = {};
  try { r = raw ? JSON.parse(raw) : {}; } catch (e) {}
  return Object.assign({}, DEFAULT_RULE, r);
}

function setRule_(r) {
  const rule = {
    on: !!r.on,
    days: (Array.isArray(r.days) ? r.days : []).map(Number).filter(d => d >= 0 && d <= 6),
    start: normTime_(r.start) || DEFAULT_RULE.start,
    end: normTime_(r.end) || DEFAULT_RULE.end,
    cat: String(r.cat || DEFAULT_RULE.cat).trim()
  };
  PropertiesService.getScriptProperties().setProperty('WORK_RULE', JSON.stringify(rule));
  return { ok: true, rule: rule };
}

function holidaySheet_() {
  const ss = ss_();
  let sh = ss.getSheetByName(HOLIDAY_SHEET);
  if (!sh) {
    sh = ss.insertSheet(HOLIDAY_SHEET, 1);
    sh.getRange('A:B').setNumberFormat('@');
    sh.getRange(1, 1, 1, 2).setValues([['日期', '說明']]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function readHolidays_() {
  const sh = holidaySheet_();
  const last = sh.getLastRow();
  if (last < 2) return [];
  const seen = {};
  return sh.getRange(2, 1, last - 1, 2).getDisplayValues()
    .map(r => ({ date: normDate_(r[0]), note: String(r[1]).trim() }))
    .filter(h => h.date && !seen[h.date] && (seen[h.date] = true))
    .sort((a, b) => a.date.localeCompare(b.date));
}

function addHolidays_(list) {
  const have = {};
  readHolidays_().forEach(h => { have[h.date] = true; });
  const rows = [];
  list.forEach(h => {
    const d = normDate_(h.date);
    if (d && !have[d]) { have[d] = true; rows.push([d, String(h.note || '').trim()]); }
  });
  if (rows.length > MAX_BATCH) return { ok: false, error: '一次最多 ' + MAX_BATCH + ' 天' };
  if (rows.length) {
    const sh = holidaySheet_();
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, 2).setNumberFormat('@').setValues(rows);
  }
  return { ok: true, added: rows.length };
}

/**
 * 匯入某一年的台灣國定假日（只放假的日子）。
 * 資料來源：開源專案 ruyut/TaiwanCalendar（整理自行政院人事行政總處辦公日曆）。
 */
const HOLIDAY_SOURCES = [
  'https://cdn.jsdelivr.net/gh/ruyut/TaiwanCalendar/data/{y}.json',
  'https://raw.githubusercontent.com/ruyut/TaiwanCalendar/master/data/{y}.json'
];

function importHolidays_(year) {
  const y = parseInt(year, 10);
  if (!(y >= 2000 && y <= 2100)) return { ok: false, error: '年份不正確' };
  let data = null;
  for (let i = 0; i < HOLIDAY_SOURCES.length && !data; i++) {
    try {
      const res = UrlFetchApp.fetch(HOLIDAY_SOURCES[i].replace('{y}', y), { muteHttpExceptions: true });
      if (res.getResponseCode() === 200) data = JSON.parse(res.getContentText());
    } catch (e) {}
  }
  if (!Array.isArray(data) || !data.length) {
    return { ok: false, error: y + ' 年的行事曆還沒有資料。人事行政總處通常在前一年 6 月前後公布，請之後再試。' };
  }
  const list = data
    .filter(d => d && d.isHoliday && String(d.description || '').trim())
    .map(d => {
      const m = String(d.date).match(/^(\d{4})(\d{2})(\d{2})$/);
      return m ? { date: m[1] + '-' + m[2] + '-' + m[3], note: String(d.description).trim() } : null;
    })
    .filter(Boolean);
  const r = addHolidays_(list);
  if (!r.ok) return r;
  return { ok: true, year: y, found: list.length, added: r.added };
}

/** 在 Apps Script 編輯器執行一次，授權「連線到外部網站」（匯入國定假日需要） */
function authorizeFetch() {
  const r = importHolidays_(new Date().getFullYear());
  Logger.log(JSON.stringify(r));
}

function deleteHolidays_(dates) {
  const sh = holidaySheet_();
  const last = sh.getLastRow();
  if (last < 2) return { ok: true, deleted: 0 };
  const want = {};
  dates.forEach(d => { want[normDate_(d)] = true; });
  const col = sh.getRange(2, 1, last - 1, 1).getDisplayValues();
  const rows = [];
  col.forEach((r, i) => { if (want[normDate_(r[0])]) rows.push(i + 2); });
  rows.sort((a, b) => b - a).forEach(r => sh.deleteRow(r));
  return { ok: true, deleted: rows.length };
}

/** 手動行程＋自動排班 */
function allEvents_(fillIds) {
  const events = readEvents_(fillIds);
  const auto = autoWork_(events, readHolidays_(), getRule_(), new Date());
  return events.concat(auto).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
}

function toMin_(t) {
  if (!t) return null;
  const p = t.split(':');
  return (+p[0]) * 60 + (+p[1]);
}

/**
 * 依規則產生上班行程。以下日子不排：
 * 假日清單裡的日子，以及上班時段內已經有任何其他行程的日子。
 */
function autoWork_(events, holidays, rule, now) {
  if (!rule.on || !rule.days.length) return [];
  const ws = toMin_(rule.start), we0 = toMin_(rule.end);
  const we = we0 > ws ? we0 : we0 + 1440;

  const off = {};
  holidays.forEach(h => { off[h.date] = true; });
  events.forEach(ev => {
    let s = toMin_(ev.start), e = toMin_(ev.end);
    if (s == null && e == null) { off[ev.date] = true; return; } // 整天
    if (s == null) s = 0;
    if (e == null) e = s + 120;
    if (e <= s) e += 1440;
    if (s < we && e > ws) off[ev.date] = true;
  });

  const out = [];
  const start = new Date(now.getFullYear(), now.getMonth() - AUTO_MONTHS_BACK, 1);
  const end = new Date(now.getFullYear(), now.getMonth() + AUTO_MONTHS_AHEAD + 1, 0);
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    if (rule.days.indexOf(d.getDay()) < 0) continue;
    const date = d.getFullYear() + '-' + pad2_(d.getMonth() + 1) + '-' + pad2_(d.getDate());
    if (off[date]) continue;
    out.push({ id: 'auto-' + date, auto: true, date: date, start: rule.start, end: rule.end, cat: rule.cat, name: '', note: '' });
  }
  return out;
}

/* ---------- 格式整理（也給舊資料轉換用） ---------- */

function pad2_(n) { return ('0' + n).slice(-2); }

function weekday_(date) {
  const p = date.split('-');
  return new Date(+p[0], +p[1] - 1, +p[2]).getDay();
}

/** 2027-1-16、2027/01/16 → 2027-01-16 */
function normDate_(v) {
  const m = String(v || '').trim().match(/^(\d{4})\D(\d{1,2})\D(\d{1,2})/);
  if (!m) return '';
  return m[1] + '-' + pad2_(+m[2]) + '-' + pad2_(+m[3]);
}

/** 1900、19:00、19:00:00、9:5 → 19:00；空白 → '' */
function normTime_(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  let m = s.match(/^(\d{1,2}):(\d{1,2})/);
  if (!m) m = s.match(/^(\d{1,2})(\d{2})$/);
  if (!m) return '';
  const h = +m[1], mi = +m[2];
  if (h > 29 || mi > 59) return '';
  return pad2_(h) + ':' + pad2_(mi);
}

/* ---------- 舊資料轉換（只需執行一次） ---------- */

// 從哪一天開始轉換（YYYY-MM-DD）。留空＝本月 1 號
const MIGRATE_FROM = '';

const SLOT_DEFAULT = { '早': ['09:00', '13:00'], '中': ['13:00', '18:00'], '晚': ['18:00', '23:00'] };
const SKIP_STATUS = ['', '可預約/指定', '可預約', '可指定'];
const CONTINUE_STATUS = '上個行程(續)';

/**
 * 在 Apps Script 編輯器選這個函式按「執行」。
 * 讀取原本輸入用的年度分頁（名稱為 YYYY，例如 2026、2027；一列一個時段），
 * 合併成一列一筆寫進「行程」分頁。原本的分頁不會被修改。
 */
function migrateOldSheets() {
  const ss = ss_();
  const sh = sheet_();
  if (sh.getLastRow() > 1) {
    throw new Error('「行程」分頁已經有資料。為避免重複，請先刪除第 2 列以下的資料再執行。');
  }
  const t = new Date();
  const from = MIGRATE_FROM || Utilities.formatDate(new Date(t.getFullYear(), t.getMonth(), 1), 'Asia/Taipei', 'yyyy-MM-dd');

  let rows = [];
  let found = 0;
  ss.getSheets().forEach(s => {
    if (!/^\d{4}$/.test(s.getName()) || s.getLastRow() < 3) return;
    found++;
    rows = rows.concat(s.getRange(3, 1, s.getLastRow() - 2, 12).getDisplayValues());
  });
  if (!found) throw new Error('在試算表「' + ss.getName() + '」裡找不到 2026、2027 這類年度分頁，請確認 SPREADSHEET_ID。');

  const rule = getRule_();
  const events = parseSlotRows_(rows, from, rule, privateSet_(readCategories_()));
  if (events.length) addEvents_(events);

  // L 欄「假日驗證」有寫的日子轉進假日清單
  const hol = [];
  rows.forEach(r => {
    const d = normDate_(r[0]), note = String(r[11] || '').trim();
    if (d && d >= from && note) hol.push({ date: d, note: note });
  });
  const hr = addHolidays_(hol);
  CacheService.getScriptCache().remove('public');
  Logger.log('從 ' + found + ' 個年度分頁、' + from + ' 以後，轉換了 ' + events.length + ' 筆行程到「' + ss.getName() + '」的「' + SHEET_NAME + '」分頁，假日 ' + hr.added + ' 天');
}

/**
 * 年度分頁每列：A 日期、B 星期、C 時段、D 預定事項（如 K-蝶溯）、E 代碼、F 區段代碼、
 * G 區段狀態、H 時間（如 1900-2300）、I 劇本、J 備註。
 * 同一天相鄰而且內容一樣的時段合併成一筆。
 */
function parseSlotRows_(rows, from, rule, priv) {
  const out = [];
  let open = null; // 目前可以往下延伸的行程
  const flush = () => { if (open) out.push(open.ev); open = null; };

  rows.forEach(r => {
    const date = normDate_(r[0]);
    const slot = String(r[2] || '').trim();
    if (!date || !SLOT_DEFAULT[slot] || date < from) { flush(); return; }
    if (open && open.date !== date) flush();

    const status = String(r[6] || '').trim();
    const time = String(r[7] || '').trim();
    const item = String(r[3] || '').trim();
    let name = String(r[8] || '').trim() || item.replace(/^.-/, '').trim();
    if (name === status) name = '';
    const note = String(r[9] || '').trim();

    if (SKIP_STATUS.indexOf(status) >= 0) { flush(); return; }

    // 規則內平日的「W-上班」交給自動排班，不轉
    if (rule && item === 'W-上班' && !time && rule.days.indexOf(weekday_(date)) >= 0) { flush(); return; }

    if (status === CONTINUE_STATUS && open) { // 「上個行程(續)」：延長上一筆
      if (!open.fixedEnd) open.ev.end = SLOT_DEFAULT[slot][1];
      open.last = slot;
      return;
    }

    const key = [status, time, name, note].join('|');
    if (open && open.key === key) {
      if (!open.fixedEnd) open.ev.end = SLOT_DEFAULT[slot][1];
      open.last = slot;
      return;
    }
    flush();

    let start = SLOT_DEFAULT[slot][0], end = SLOT_DEFAULT[slot][1], fixedEnd = false;
    const tm = time.match(/^(\d{3,4})?\s*[-~～–]\s*(\d{3,4})?$/);
    if (tm) {
      if (tm[1]) start = normTime_(tm[1]);
      if (tm[2]) { end = normTime_(tm[2]); fixedEnd = true; }
    }
    open = {
      date: date, key: key, last: slot, fixedEnd: fixedEnd,
      ev: { date: date, start: start, end: end, cat: status === CONTINUE_STATUS ? '私人行程' : status, name: name, note: note }
    };
    open.ev._private = !!(priv && priv[open.ev.cat]);
  });
  flush();

  // 整天判斷：同一筆涵蓋早到晚、沒有寫時間、而且是私人類別
  return out.map(ev => {
    const allDay = ev._private && ev.start === '09:00' && ev.end === '23:00';
    delete ev._private;
    if (allDay) { ev.start = ''; ev.end = ''; }
    return ev;
  });
}
