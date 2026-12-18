{
  const { C, WD, setCats, getCats, ymd, parse, addDays, today, esc, color, span, timeLabel } = window.S;
  const $ = id => document.getElementById(id);
  const KEY = 'kac-admin-pw';
  const OTHER = '__other';

  let pw = '';
  let events = [];
  let holidays = [];
  let catEdit = [];
  let rule = null;
  let editing = null;
  let month = new Date(today().getFullYear(), today().getMonth(), 1);

  /* ---------- API ---------- */
  async function api(action, extra) {
    if (!C.API_URL) throw new Error('config.js 還沒填 API_URL');
    const res = await fetch(C.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ action, password: pw }, extra))
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || '失敗');
    return data;
  }

  let toastTimer;
  function toast(msg, err) {
    const t = $('toast');
    t.textContent = msg;
    t.className = 'on' + (err ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.className = ''), err ? 5000 : 2500);
  }

  /* ---------- 登入 ---------- */
  async function login(p, quiet) {
    pw = p;
    $('loginBtn').disabled = true;
    try {
      await api('login');
      try { $('remember').checked ? localStorage.setItem(KEY, p) : localStorage.removeItem(KEY); } catch (e) {}
      $('login').hidden = true;
      $('app').hidden = false;
      await refresh();
    } catch (err) {
      if (!quiet) toast(err.message, true);
      try { localStorage.removeItem(KEY); } catch (e) {}
    } finally {
      $('loginBtn').disabled = false;
    }
  }
  $('loginForm').addEventListener('submit', e => { e.preventDefault(); login($('pw').value); });

  /* ---------- 備註前綴（店家: / 地點:） ---------- */
  const LABELS = C.NOTE_LABELS || {};
  const noteLabel = cat => LABELS[cat] || '';
  const nameCats = C.NAME_SUGGEST_CATS || [];
  let namesFor = null;
  // 名稱下拉：只列出「目前所選類別」曾經填過的劇本名
  function drawNames() {
    const cat = catValue();
    if (!nameCats.includes(cat)) { $('name').removeAttribute('list'); return; }
    $('name').setAttribute('list', 'names');
    if (namesFor === cat) return;
    namesFor = cat;
    const list = [...new Set(events.filter(e => !e.auto && e.cat === cat).map(e => e.name).filter(Boolean))].sort();
    $('names').innerHTML = list.map(n => '<option value="' + esc(n) + '">').join('');
  }
  const hasPlayer = cat => (C.PLAYER_CATS || []).includes(cat);
  const PREFIX_RE = new RegExp('^\\s*(' + Object.values(LABELS).map(l => l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\s*[:：]\\s*');
  function stripPrefix(note) {
    return Object.keys(LABELS).length ? String(note || '').replace(PREFIX_RE, '') : String(note || '');
  }
  function withPrefix(cat, raw) {
    const l = noteLabel(cat);
    if (!l) return String(raw || '').trim();
    const v = stripPrefix(String(raw || '').trim()).trim();
    return v ? l + ': ' + v : '';
  }

  /* ---------- 24 小時制時間選單 ---------- */
  const two = n => String(n).padStart(2, '0');
  document.querySelectorAll('.tsel').forEach(box => {
    const id = box.dataset.for;
    const hours = '<option value="">--</option>' + Array.from({ length: 24 }, (_, h) => '<option>' + two(h) + '</option>').join('');
    const mins = Array.from({ length: 12 }, (_, m) => '<option>' + two(m * 5) + '</option>').join('');
    box.innerHTML = '<select aria-label="時">' + hours + '</select><span>:</span><select aria-label="分">' + mins + '</select>';
    box.addEventListener('change', () => {
      const [h, m] = box.querySelectorAll('select');
      $(id).value = h.value ? h.value + ':' + m.value : '';
    });
  });
  function setTime(id, v) {
    $(id).value = v || '';
    const [h, m] = document.querySelector('.tsel[data-for="' + id + '"]').querySelectorAll('select');
    const mm = /^(\d{2}):(\d{2})$/.exec(v || '');
    h.value = mm ? mm[1] : '';
    if (mm && ![...m.options].some(o => o.value === mm[2])) m.add(new Option(mm[2]));
    m.value = mm ? mm[2] : '00';
  }

  /* ---------- 時長顯示 ---------- */
  function showDuration() {
    const s = $('start').value, e = $('end').value;
    const el = $('dur');
    if ($('allDay').checked || !s || !e) { el.hidden = true; return; }
    const toM = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
    let d = toM(e) - toM(s);
    const night = d <= 0;
    if (night) d += 1440;
    const h = Math.floor(d / 60), m = d % 60;
    el.textContent = '共 ' + (h ? h + ' 小時' : '') + (h && m ? ' ' : '') + (m ? m + ' 分' : '') + (night ? '（跨夜）' : '');
    el.hidden = false;
  }
  $('times').addEventListener('change', showDuration);

  /* ---------- 表單 ---------- */
  function drawCatSelect() {
    const cur = catValue();
    const cats = getCats();
    $('cat').innerHTML = cats.map(c => '<option>' + esc(c.name) + '</option>').join('') + '<option value="' + OTHER + '">其他…</option>';
    if (cur && cats.some(c => c.name === cur)) $('cat').value = cur;
    else if (cur && cur !== OTHER) { $('cat').value = OTHER; $('catOther').value = cur; }
    syncForm();
  }
  $('wds').innerHTML = [1, 2, 3, 4, 5, 6, 0].map(d => '<label><input type="checkbox" value="' + d + '"><span>' + WD[d] + '</span></label>').join('');

  function catValue() {
    if (!$('cat').options.length) return '';
    return $('cat').value === OTHER ? $('catOther').value.trim() : $('cat').value;
  }
  function syncForm() {
    const other = $('cat').value === OTHER;
    $('catOtherWrap').hidden = !other;
    const c = getCats().find(x => x.name === catValue());
    $('privHint').hidden = !(c && c.private);
    $('noteLabel').textContent = noteLabel(catValue()) || '地點／備註';
    $('playerWrap').hidden = !hasPlayer(catValue());
    drawNames();
    $('times').hidden = $('allDay').checked;
    showDuration();
    $('rep').hidden = !$('repeat').checked;
    $('repWrap').hidden = !!editing;
    $('repInfo').textContent = $('repeat').checked ? repeatInfo() : '';
  }
  ['cat', 'allDay', 'repeat', 'until', 'date', 'catOther'].forEach(id => $(id).addEventListener('input', syncForm));
  $('wds').addEventListener('change', syncForm);
  $('repeat').addEventListener('change', () => {
    if ($('repeat').checked && $('date').value) {
      const d = parse($('date').value);
      if (![...$('wds').querySelectorAll('input:checked')].length) $('wds').querySelector('input[value="' + d.getDay() + '"]').checked = true;
      if (!$('until').value) $('until').value = ymd(addDays(d, 27));
    }
    syncForm();
  });

  function repeatDates() {
    const from = $('date').value, to = $('until').value;
    const days = [...$('wds').querySelectorAll('input:checked')].map(x => +x.value);
    if (!from || !to || to < from || !days.length) return [];
    const out = [];
    for (let d = parse(from); ymd(d) <= to && out.length < 501; d = addDays(d, 1)) if (days.includes(d.getDay())) out.push(ymd(d));
    return out;
  }
  function repeatInfo() {
    const ds = repeatDates();
    if (!ds.length) return '選擇星期幾和結束日期';
    if (ds.length > 500) return '一次最多 500 筆，請縮短期間';
    return '會建立 ' + ds.length + ' 筆：' + ds.slice(0, 4).map(s => +s.slice(5, 7) + '/' + +s.slice(8)).join('、') + (ds.length > 4 ? '…' : '');
  }

  function readForm() {
    const ev = {
      date: $('date').value,
      start: $('allDay').checked ? '' : $('start').value,
      end: $('allDay').checked ? '' : $('end').value,
      cat: catValue(),
      name: $('name').value.trim(),
      note: withPrefix(catValue(), $('note').value),
      player: hasPlayer(catValue()) ? $('player').value.trim() : ''
    };
    if (!ev.date) throw new Error('請選日期');
    if (!ev.cat) throw new Error('請填類別');
    if (!$('allDay').checked && !ev.start) throw new Error('請填開始時間，或勾選整天');
    return ev;
  }

  function fillForm(ev) {
    $('date').value = ev.date;
    $('allDay').checked = !ev.start && !ev.end;
    setTime('start', ev.start);
    setTime('end', ev.end);
    const known = getCats().some(c => c.name === ev.cat);
    $('cat').value = known ? ev.cat : OTHER;
    $('catOther').value = known ? '' : ev.cat;
    $('name').value = ev.name;
    $('note').value = stripPrefix(ev.note);
    $('player').value = ev.player || '';
    $('repeat').checked = false;
  }

  function startEdit(id) {
    editing = events.find(e => e.id === id) || null;
    if (!editing) return;
    fillForm(editing);
    $('formTitle').textContent = '修改行程';
    $('save').textContent = '儲存修改';
    $('cancel').hidden = false;
    syncForm();
    drawList();
    $('formTitle').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function stopEdit() {
    editing = null;
    $('formTitle').textContent = '新增行程';
    $('save').textContent = '新增';
    $('cancel').hidden = true;
    $('name').value = '';
    $('note').value = '';
    $('player').value = '';
    syncForm();
    drawList();
  }
  $('cancel').addEventListener('click', stopEdit);

  $('ev').addEventListener('submit', async e => {
    e.preventDefault();
    let ev;
    try { ev = readForm(); } catch (err) { toast(err.message, true); return; }
    $('save').disabled = true;
    try {
      if (editing) {
        await api('update', { event: Object.assign({ id: editing.id }, ev) });
        toast('已儲存');
        month = new Date(parse(ev.date).getFullYear(), parse(ev.date).getMonth(), 1);
        editing = null;
        stopEdit();
      } else {
        let list = [ev];
        if ($('repeat').checked) {
          const ds = repeatDates();
          if (!ds.length || ds.length > 500) throw new Error(repeatInfo());
          list = ds.map(d => Object.assign({}, ev, { date: d }));
        }
        const r = await api('add', { events: list });
        toast('已新增 ' + r.added + ' 筆');
        $('repeat').checked = false;
        $('name').value = '';
        $('note').value = '';
    $('player').value = '';
        month = new Date(parse(ev.date).getFullYear(), parse(ev.date).getMonth(), 1);
        syncForm();
      }
      await refresh();
    } catch (err) {
      toast(err.message, true);
    } finally {
      $('save').disabled = false;
    }
  });

  /* ---------- 列表 ---------- */
  async function refresh() {
    try {
      const r = await api('list');
      events = r.events;
      holidays = r.holidays || [];
      rule = r.rule;
      setCats(r.categories);
      catEdit = getCats().map(c => ({ name: c.name, color: c.color, private: c.private, from: c.name }));
      drawCatSelect();
      drawCats();
      drawRule();
      drawHolidays();
    } catch (err) {
      toast(err.message, true);
    }
    const uniq = k => [...new Set(events.filter(e => !e.auto).map(e => e[k]).filter(Boolean))].sort();
    namesFor = '';
    drawNames();
    const notes = [...new Set(uniq('note').map(stripPrefix).filter(Boolean))].sort();
    $('notes').innerHTML = notes.map(n => '<option value="' + esc(n) + '">').join('');
    drawList();
  }

  let pastOpen = false;
  function drawList() {
    $('mLabel').textContent = month.getFullYear() + ' 年 ' + (month.getMonth() + 1) + ' 月';
    const prefix = ymd(month).slice(0, 7);
    const list = events.filter(e => e.date.startsWith(prefix)).sort((a, b) => (a.date.localeCompare(b.date)) || (span(a).s - span(b).s));
    if (!list.length) {
      $('list').innerHTML = '<p class="hint">這個月還沒有行程。</p>';
    } else {
      const todayStr = ymd(today());
      let html = '', past = '', cur = '', days = 0, pastN = 0;
      list.forEach(ev => {
        if (ev.date < todayStr) { pastN++; if (ev.date !== cur) days++; }
        const before = html;
        html = '';
        if (ev.date !== cur) {
          cur = ev.date;
          const d = parse(cur);
          html += '<h3>' + (d.getMonth() + 1) + '/' + d.getDate() + '（' + WD[d.getDay()] + '）</h3>';
        }
        if (ev.auto) {
          html += '<div class="item auto" style="--c:' + color(ev.cat) + '"><span></span>' +
            '<div class="t"><time>' + esc(timeLabel(ev)) + '</time><span class="cat">' + esc(ev.cat) + '</span><span class="tag">自動排班</span></div>' +
            '<div class="b"><button type="button" data-off="' + esc(ev.date) + '">這天休假</button></div></div>';
        } else {
        html += '<div class="item' + (editing && editing.id === ev.id ? ' editing' : '') + '" style="--c:' + color(ev.cat) + '">' +
          '<input type="checkbox" data-sel="' + esc(ev.id) + '" aria-label="選取">' +
          '<div class="t"><time>' + esc(timeLabel(ev)) + '</time><span class="cat">' + esc(ev.cat) + '</span>' +
          (ev.name ? '<span>' + esc(ev.name) + '</span>' : '') + (ev.note ? '<small>' + esc(ev.note) + '</small>' : '') + (ev.player ? '<small>玩家: ' + esc(ev.player) + '</small>' : '') + '</div>' +
          '<div class="b"><button type="button" data-edit="' + esc(ev.id) + '">修改</button>' +
          '<button type="button" class="danger" data-del="' + esc(ev.id) + '">刪除</button></div></div>';
        }
        if (ev.date < todayStr) { past += html; html = before; } else html = before + html;
      });
      if (past && !html) html = past;
      else if (past) {
        html = '<details class="past"' + (pastOpen ? ' open' : '') + '><summary>已過去的 ' + days + ' 天（' + pastN + ' 筆）</summary>' + past + '</details>' + html;
      }
      $('list').innerHTML = html;
    }
    syncSel();
  }

  function syncSel() {
    const n = $('list').querySelectorAll('input[data-sel]:checked').length;
    $('delSel').disabled = !n;
    $('delSel').textContent = n ? '刪除選取（' + n + '）' : '刪除選取';
  }

  async function del(ids) {
    if (!ids.length || !confirm('確定要刪除 ' + ids.length + ' 筆行程嗎？')) return;
    try {
      const r = await api('delete', { ids });
      toast('已刪除 ' + r.deleted + ' 筆');
      if (editing && ids.includes(editing.id)) stopEdit();
      await refresh();
    } catch (err) {
      toast(err.message, true);
    }
  }

  $('list').addEventListener('click', e => {
    const ed = e.target.closest('[data-edit]');
    if (ed) startEdit(ed.dataset.edit);
    const dl = e.target.closest('[data-del]');
    if (dl) del([dl.dataset.del]);
    const off = e.target.closest('[data-off]');
    if (off) addHol([{ date: off.dataset.off, note: '休假' }]);
  });

  /* ---------- 自動排班與假日 ---------- */
  $('ruleDays').innerHTML = [1, 2, 3, 4, 5, 6, 0].map(d => '<label><input type="checkbox" value="' + d + '"><span>' + WD[d] + '</span></label>').join('');

  function drawRule() {
    if (!rule) return;
    $('ruleOn').checked = rule.on;
    setTime('ruleStart', rule.start);
    setTime('ruleEnd', rule.end);
    $('ruleDays').querySelectorAll('input').forEach(x => (x.checked = rule.days.includes(+x.value)));
  }
  $('ruleForm').addEventListener('submit', async e => {
    e.preventDefault();
    const r = {
      on: $('ruleOn').checked,
      days: [...$('ruleDays').querySelectorAll('input:checked')].map(x => +x.value),
      start: $('ruleStart').value,
      end: $('ruleEnd').value,
      cat: (rule && rule.cat) || '上班'
    };
    if (!r.start || !r.end) { toast('請填上下班時間', true); return; }
    $('ruleSave').disabled = true;
    try { await api('setRule', { rule: r }); toast('規則已儲存'); await refresh(); }
    catch (err) { toast(err.message, true); }
    finally { $('ruleSave').disabled = false; }
  });

  function drawHolidays() {
    const t = ymd(today());
    const up = holidays.filter(h => h.date >= t);
    $('holList').innerHTML = up.length
      ? '<h3>今天以後的假日（' + up.length + '）</h3>' + up.map(h => {
          const d = parse(h.date);
          return '<div class="item auto"><span></span><div class="t"><time>' + (d.getMonth() + 1) + '/' + d.getDate() + '（' + WD[d.getDay()] + '）</time>' +
            (h.note ? '<small>' + esc(h.note) + '</small>' : '') + '</div><div class="b"><button type="button" class="danger" data-hdel="' + esc(h.date) + '">移除</button></div></div>';
        }).join('')
      : '<p class="hint">今天以後還沒有假日。</p>';
  }

  async function addHol(list) {
    try {
      const r = await api('addHolidays', { holidays: list });
      toast(r.added ? '已加入 ' + r.added + ' 天假日' : '這些日子已經在假日清單裡');
      await refresh();
    } catch (err) { toast(err.message, true); }
  }
  $('holForm').addEventListener('submit', e => {
    e.preventDefault();
    const from = $('holFrom').value, to = $('holTo').value || from;
    if (!from || to < from) { toast('日期範圍不正確', true); return; }
    const list = [];
    for (let d = parse(from); ymd(d) <= to && list.length <= 366; d = addDays(d, 1)) list.push({ date: ymd(d), note: $('holNote').value.trim() });
    if (list.length > 366) { toast('一次最多一年', true); return; }
    addHol(list).then(() => { $('holTo').value = ''; $('holNote').value = ''; });
  });
  $('impYear').value = today().getFullYear() + 1;
  $('impBtn').addEventListener('click', async () => {
    const y = parseInt($('impYear').value, 10);
    if (!(y >= 2000 && y <= 2100)) { toast('請輸入年份', true); return; }
    $('impBtn').disabled = true;
    $('impBtn').textContent = '匯入中…';
    try {
      const r = await api('importHolidays', { year: y });
      toast(y + ' 年國定假日：新增 ' + r.added + ' 天' + (r.found > r.added ? '（' + (r.found - r.added) + ' 天原本就有）' : ''));
      await refresh();
    } catch (err) {
      toast(err.message, true);
    } finally {
      $('impBtn').disabled = false;
      $('impBtn').textContent = '匯入這一年';
    }
  });
  $('holList').addEventListener('click', async e => {
    const b = e.target.closest('[data-hdel]');
    if (!b) return;
    try { await api('deleteHolidays', { dates: [b.dataset.hdel] }); toast('已移除'); await refresh(); }
    catch (err) { toast(err.message, true); }
  });
  $('list').addEventListener('change', syncSel);
  $('list').addEventListener('toggle', e => { if (e.target.matches('details.past')) pastOpen = e.target.open; }, true);
  $('delSel').addEventListener('click', () => del([...$('list').querySelectorAll('input[data-sel]:checked')].map(x => x.dataset.sel)));
  $('mPrev').addEventListener('click', () => { month = new Date(month.getFullYear(), month.getMonth() - 1, 1); drawList(); });
  $('mNext').addEventListener('click', () => { month = new Date(month.getFullYear(), month.getMonth() + 1, 1); drawList(); });
  $('reload').addEventListener('click', refresh);

  /* ---------- 類別管理 ---------- */
  function drawCats() {
    $('catList').innerHTML = catEdit.map((c, i) =>
      '<div class="crow" data-i="' + i + '">' +
      '<input type="color" value="' + esc(c.color) + '" data-k="color" aria-label="顏色">' +
      '<input type="text" value="' + esc(c.name) + '" data-k="name" aria-label="名稱" placeholder="類別名稱">' +
      '<label class="chk"><input type="checkbox" data-k="private"' + (c.private ? ' checked' : '') + '>私人</label>' +
      '<div class="b"><button type="button" data-mv="-1" aria-label="上移"' + (i ? '' : ' disabled') + '>↑</button>' +
      '<button type="button" data-mv="1" aria-label="下移"' + (i < catEdit.length - 1 ? '' : ' disabled') + '>↓</button>' +
      '<button type="button" class="danger" data-rm aria-label="刪除">✕</button></div></div>').join('');
  }
  $('catList').addEventListener('input', e => {
    const row = e.target.closest('.crow'), k = e.target.dataset.k;
    if (!row || !k) return;
    catEdit[+row.dataset.i][k] = k === 'private' ? e.target.checked : e.target.value;
  });
  $('catList').addEventListener('click', e => {
    const row = e.target.closest('.crow');
    if (!row) return;
    const i = +row.dataset.i;
    const mv = e.target.closest('[data-mv]');
    if (mv) {
      const j = i + (+mv.dataset.mv);
      [catEdit[i], catEdit[j]] = [catEdit[j], catEdit[i]];
      drawCats();
    }
    if (e.target.closest('[data-rm]')) { catEdit.splice(i, 1); drawCats(); }
  });
  $('catAdd').addEventListener('click', () => {
    catEdit.push({ name: '', color: '#7a4fb0', private: false, from: '' });
    drawCats();
    const inputs = $('catList').querySelectorAll('input[data-k="name"]');
    inputs[inputs.length - 1].focus();
  });
  $('catSave').addEventListener('click', async () => {
    const before = {};
    getCats().forEach(c => { before[c.name] = c; });
    const nowPublic = catEdit.filter(c => c.from && before[c.from] && before[c.from].private && !c.private).map(c => c.name);
    if (nowPublic.length && !confirm('「' + nowPublic.join('」「') + '」改成公開後，這些行程的名稱和備註會出現在公開頁。確定嗎？')) return;
    $('catSave').disabled = true;
    try {
      await api('setCategories', { categories: catEdit.map(c => ({ name: c.name.trim(), color: c.color, private: c.private, from: c.from })) });
      toast('類別已儲存');
      await refresh();
    } catch (err) {
      toast(err.message, true);
    } finally {
      $('catSave').disabled = false;
    }
  });
  $('catReset').addEventListener('click', () => {
    catEdit = getCats().map(c => ({ name: c.name, color: c.color, private: c.private, from: c.name }));
    drawCats();
  });

  /* ---------- 開始 ---------- */
  $('date').value = ymd(today());
  $('holFrom').value = ymd(today());
  syncForm();
  let saved = '';
  try { saved = localStorage.getItem(KEY) || ''; } catch (e) {}
  if (saved) { $('pw').value = saved; login(saved, true); }
}
