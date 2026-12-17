/**
 * 凱克行程表：Google Apps Script 後端
 *
 * 貼到試算表的「擴充功能 → Apps Script」，部署成「網頁應用程式」。
 * - GET  ?action=events  → 公開行程（私人類別只回傳「忙碌」與時間）
 * - POST {action, password, ...} → 輸入頁用：login / list / add / update / delete
 *
 * 密碼放在「專案設定 → 指令碼屬性」，名稱 ADMIN_PASSWORD。
 */

// 試算表 ID（網址 /d/ 和 /edit 中間那段）。這樣不管 Apps Script 綁在哪裡，都會讀寫這個試算表。
const SPREADSHEET_ID = ''; // 例：'1AbC...xyz'，留空則使用綁定的試算表

const SHEET_NAME = '行程';
const HEADERS = ['ID', '日期', '開始', '結束', '類別', '名稱', '地點/備註', '更新時間'];

// 這些類別在公開頁只顯示「忙碌」，名稱與備註不會送出
const PRIVATE_CATEGORIES = ['上班', '私人行程', '不在台北'];
const BUSY_LABEL = '忙碌';

const MAX_BATCH = 500;

/* ---------- HTTP ---------- */

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'events';
  if (action !== 'events') return json_({ ok: false, error: 'unknown action' });

  const cache = CacheService.getScriptCache();
  let out = cache.get('public');
  if (!out) {
    out = JSON.stringify({
      ok: true,
      updated: new Date().toISOString(),
      events: readEvents_().map(toPublic_)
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
        return json_({ ok: true, events: readEvents_(true) });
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
    sh.getRange('A:H').setNumberFormat('@'); // 全部存成文字，避免被轉成日期格式
    sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.setColumnWidth(1, 80);
    sh.setColumnWidth(6, 180);
    sh.setColumnWidth(7, 140);
  }
  return sh;
}

/** 讀出所有行程。fillIds=true 時，替手動輸入、沒有 ID 的列補上 ID。 */
function readEvents_(fillIds) {
  const sh = sheet_();
  const last = sh.getLastRow();
  if (last < 2) return [];
  const rows = sh.getRange(2, 1, last - 1, 7).getDisplayValues();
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
      note: String(r[6]).trim()
    });
  });
  events.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  return events;
}

function toPublic_(ev) {
  const base = { date: ev.date, start: ev.start, end: ev.end };
  if (PRIVATE_CATEGORIES.indexOf(ev.cat) >= 0) {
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
    String(ev.note || '').trim()
  ];
}

function addEvents_(list) {
  if (!Array.isArray(list) || !list.length) return { ok: false, error: '沒有要新增的行程' };
  if (list.length > MAX_BATCH) return { ok: false, error: '一次最多新增 ' + MAX_BATCH + ' 筆' };
  const now = stamp_();
  const rows = list.map(ev => [newId_()].concat(clean_(ev), [now]));
  const sh = sheet_();
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, HEADERS.length).setNumberFormat('@').setValues(rows);
  return { ok: true, added: rows.length };
}

function updateEvent_(ev) {
  const row = findRow_(ev.id);
  if (!row) return { ok: false, error: '找不到這筆行程，可能已被刪除' };
  sheet_().getRange(row, 2, 1, 7).setValues([clean_(ev).concat([stamp_()])]);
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

/* ---------- 格式整理（也給舊資料轉換用） ---------- */

function pad2_(n) { return ('0' + n).slice(-2); }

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

/* ---------- 舊月曆分頁轉換（只需執行一次） ---------- */

const SLOT_DEFAULT = { '早': ['09:00', '13:00'], '中': ['13:00', '18:00'], '晚': ['18:00', '23:00'] };
const SLOT_ORDER = ['早', '中', '晚'];
const SKIP_STATUS = ['', '可預約/指定', '可預約', '可指定'];

/**
 * 在 Apps Script 編輯器選這個函式按「執行」。
 * 讀取所有名為 YYYY-MM 的月曆分頁，轉成一列一筆寫進「行程」分頁。
 * 舊分頁不會被修改。
 */
function migrateOldSheets() {
  const ss = ss_();
  const sh = sheet_();
  if (sh.getLastRow() > 1) {
    throw new Error('「行程」分頁已經有資料。為避免重複，請先刪除第 2 列以下的資料再執行。');
  }
  let events = [];
  let found = 0;
  ss.getSheets().forEach(s => {
    const m = s.getName().match(/^(\d{4})-(\d{1,2})$/);
    if (!m) return;
    found++;
    const grid = s.getRange(1, 1, Math.min(s.getMaxRows(), 150), 8).getDisplayValues();
    events = events.concat(parseMonthGrid_(grid, +m[1], +m[2]));
  });
  if (!found) throw new Error('在試算表「' + ss.getName() + '」裡找不到 YYYY-MM 月份分頁，請確認 SPREADSHEET_ID。');
  events.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  if (events.length) addEvents_(events);
  CacheService.getScriptCache().remove('public');
  Logger.log('從 ' + found + ' 個月份分頁轉換了 ' + events.length + ' 筆行程到「' + ss.getName() + '」的「' + SHEET_NAME + '」分頁');
}

/** 把一個月曆分頁（前 8 欄的顯示值）轉成行程陣列。 */
function parseMonthGrid_(grid, year, month) {
  const cell = (r, c) => String((grid[r] || [])[c] || '').trim();
  const isHeader = r => cell(r, 1) === '禮拜一';
  const out = [];

  for (let i = 0; i < grid.length; i++) {
    if (!isHeader(i)) continue;
    const dateRow = i + 1;

    // 找出這一週的早／中／晚區塊，每個區塊最多 4 列：狀態、時間、名稱、備註
    const slots = {};
    for (let j = i + 2; j < grid.length && !isHeader(j); j++) {
      const label = cell(j, 0);
      if (!SLOT_DEFAULT[label]) continue;
      const rows = [j];
      for (let k = j + 1; k < j + 4 && k < grid.length && !isHeader(k) && !cell(k, 0); k++) rows.push(k);
      slots[label] = rows;
    }

    for (let c = 1; c <= 7; c++) {
      const day = parseInt(cell(dateRow, c), 10);
      if (!day) continue;
      const date = year + '-' + pad2_(month) + '-' + pad2_(day);

      const items = SLOT_ORDER.map(label => {
        const rows = slots[label];
        if (!rows) return null;
        const v = n => (rows[n] !== undefined ? cell(rows[n], c) : '');
        return { slot: label, status: v(0), time: v(1), name: v(2), note: v(3) };
      });

      // 相鄰而且內容一樣的時段合併成同一筆
      const groups = [];
      items.forEach(it => {
        if (!it || SKIP_STATUS.indexOf(it.status) >= 0) { groups.push(null); return; }
        const prev = groups[groups.length - 1];
        if (prev && prev.status === it.status && prev.time === it.time && prev.name === it.name && prev.note === it.note) {
          prev.last = it.slot;
        } else {
          groups.push({ status: it.status, time: it.time, name: it.name, note: it.note, first: it.slot, last: it.slot });
        }
      });

      groups.forEach(g => {
        if (!g) return;
        let start = SLOT_DEFAULT[g.first][0];
        let end = SLOT_DEFAULT[g.last][1];
        const tm = g.time.match(/^(\d{3,4})?\s*[-~～–]\s*(\d{3,4})?$/);
        if (tm) {
          if (tm[1]) start = normTime_(tm[1]);
          if (tm[2]) end = normTime_(tm[2]);
        } else if (!g.time && g.first === '早' && g.last === '晚' && PRIVATE_CATEGORIES.indexOf(g.status) >= 0) {
          start = ''; end = ''; // 整天
        }
        out.push({ date: date, start: start, end: end, cat: g.status, name: g.name, note: g.note });
      });
    }
  }
  return out;
}
