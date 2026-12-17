{
  const { C, WD, pad, ymd, parse, addDays, monday, today, fmtMin, esc, color, span, timeLabel, gaps } = window.S;
  const $ = id => document.getElementById(id);
  const HOURS = C.DAY_END - C.DAY_START;
  const T0 = C.DAY_START * 60;

  let byDate = {};
  let view = 'week';
  try { view = localStorage.getItem('kac-view') || 'week'; } catch (e) {}
  let anchor = today();

  document.title = C.TITLE;
  $('title').textContent = C.TITLE;
  if (C.IG) {
    $('sub').innerHTML = '色塊是已經有行程的時段，空白時段都可以預約。預約請私訊 IG <a href="https://www.instagram.com/' +
      encodeURIComponent(C.IG) + '/" target="_blank" rel="noopener">@' + esc(C.IG) + '</a>';
  }

  function blocks(list, mini) {
    return list.map(ev => {
      const sp = span(ev);
      const s = Math.max(sp.s, T0), e = Math.min(sp.e, C.DAY_END * 60);
      if (e <= s) return '';
      const left = (s - T0) / (HOURS * 60) * 100, width = (e - s) / (HOURS * 60) * 100;
      const label = ev.busy ? '忙碌' : (ev.name || ev.cat);
      const tip = timeLabel(ev) + ' ' + (ev.busy ? '忙碌' : [ev.cat, ev.name, ev.note].filter(Boolean).join(' · '));
      return '<div class="blk' + (ev.busy ? ' busy' : '') + '" style="--c:' + color(ev.cat) + ';left:' + left.toFixed(3) +
        '%;width:' + width.toFixed(3) + '%" title="' + esc(tip) + '">' + (mini ? '' : '<span>' + esc(label) + '</span>') + '</div>';
    }).join('');
  }

  function weekHTML() {
    const start = monday(anchor), t = ymd(today());
    let axis = '';
    for (let h = C.DAY_START; h <= C.DAY_END; h += 2) {
      axis += '<span style="left:' + ((h - C.DAY_START) / HOURS * 100) + '%">' + pad(h % 24) + '</span>';
    }
    let html = '<div class="week" style="--hours:' + HOURS + '"><div class="axis" aria-hidden="true">' + axis + '</div>';
    for (let i = 0; i < 7; i++) {
      const d = addDays(start, i), key = ymd(d);
      const list = (byDate[key] || []).slice().sort((a, b) => span(a).s - span(b).s);
      const past = key < t;
      const items = list.map(ev => ev.busy
        ? '<li class="busy"><i style="--c:' + color(ev.cat) + '"></i><time>' + esc(timeLabel(ev)) + '</time>忙碌</li>'
        : '<li style="--c:' + color(ev.cat) + '"><i></i><time>' + esc(timeLabel(ev)) + '</time><span class="cat">' + esc(ev.cat) +
          '</span>' + (ev.name ? '<span>' + esc(ev.name) + '</span>' : '') + (ev.note ? '<small>' + esc(ev.note) + '</small>' : '') + '</li>');
      if (!past) gaps(list).forEach(([s, e]) => items.push('<li class="free"><i></i>空檔 ' + fmtMin(s) + '–' + (e >= 1440 ? '24:00' : fmtMin(e)) + '</li>'));
      html += '<section class="day' + (key === t ? ' today' : '') + (past ? ' past' : '') + '">' +
        '<div class="dh"><b>' + d.getDate() + '</b><span><span class="m">' + (d.getMonth() + 1) + '月・</span>週' + WD[d.getDay()] + '</span></div>' +
        '<div class="dm"><div class="track">' + blocks(list) + '</div><ul class="evs">' + items.join('') + '</ul></div></section>';
    }
    return html + '</div>';
  }

  function monthHTML() {
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const last = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
    const t = ymd(today());
    let html = '<div class="month" style="--hours:' + HOURS + '">' + ['一', '二', '三', '四', '五', '六', '日'].map(w => '<div class="wd">' + w + '</div>').join('');
    for (let d = monday(first); d <= last || d.getDay() !== 1; d = addDays(d, 1)) {
      const key = ymd(d), out = d.getMonth() !== first.getMonth();
      const list = (byDate[key] || []).slice().sort((a, b) => span(a).s - span(b).s);
      const lis = list.slice(0, 3).map(ev => '<li class="' + (ev.busy ? 'busy' : '') + '" style="--c:' + color(ev.cat) + '">' +
        esc((ev.start || '整天') + ' ' + (ev.busy ? '忙碌' : (ev.name || ev.cat))) + '</li>').join('') +
        (list.length > 3 ? '<li style="--c:transparent">還有 ' + (list.length - 3) + ' 筆</li>' : '');
      html += '<button class="cell' + (out ? ' out' : '') + (key === t ? ' today' : '') + (key < t ? ' past' : '') + '" data-d="' + key +
        '"' + (out ? ' tabindex="-1" aria-hidden="true"' : ' aria-label="' + (d.getMonth() + 1) + '月' + d.getDate() + '日，' + list.length + ' 筆行程"') +
        '><b>' + d.getDate() + '</b><div class="track">' + blocks(list, true) + '</div><ul>' + lis + '</ul></button>';
    }
    return html + '</div>';
  }

  function rangeLabel() {
    if (view === 'month') return anchor.getFullYear() + ' 年 ' + (anchor.getMonth() + 1) + ' 月';
    const s = monday(anchor), e = addDays(s, 6);
    return (s.getFullYear() !== today().getFullYear() ? s.getFullYear() + ' 年 ' : '') +
      (s.getMonth() + 1) + '/' + s.getDate() + ' – ' + (e.getMonth() + 1) + '/' + e.getDate();
  }

  function render() {
    $('vWeek').setAttribute('aria-pressed', view === 'week');
    $('vMonth').setAttribute('aria-pressed', view === 'month');
    $('range').textContent = rangeLabel();
    $('view').innerHTML = view === 'week' ? weekHTML() : monthHTML();
  }

  function move(n) {
    anchor = view === 'week' ? addDays(anchor, 7 * n) : new Date(anchor.getFullYear(), anchor.getMonth() + n, 1);
    render();
  }
  function setView(v) {
    view = v;
    try { localStorage.setItem('kac-view', v); } catch (e) {}
    render();
  }

  $('prev').addEventListener('click', () => move(-1));
  $('next').addEventListener('click', () => move(1));
  $('now').addEventListener('click', () => { anchor = today(); render(); });
  $('vWeek').addEventListener('click', () => setView('week'));
  $('vMonth').addEventListener('click', () => setView('month'));
  $('view').addEventListener('click', e => {
    const cell = e.target.closest('.cell[data-d]');
    if (cell) { anchor = parse(cell.dataset.d); setView('week'); scrollTo({ top: 0 }); }
  });
  addEventListener('keydown', e => {
    if (e.target.closest('input,select,textarea')) return;
    if (e.key === 'ArrowLeft') move(-1);
    if (e.key === 'ArrowRight') move(1);
  });

  async function load() {
    if (!C.API_URL) {
      $('view').innerHTML = '<p class="msg">還沒設定資料來源：請在 config.js 填入 Apps Script 的網址。</p>';
      return;
    }
    try {
      const res = await fetch(C.API_URL + '?action=events');
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || '讀取失敗');
      byDate = {};
      data.events.forEach(ev => (byDate[ev.date] = byDate[ev.date] || []).push(ev));
      const u = new Date(data.updated);
      $('foot').textContent = '資料讀取時間 ' + (u.getMonth() + 1) + '/' + u.getDate() + ' ' + pad(u.getHours()) + ':' + pad(u.getMinutes());
      render();
    } catch (err) {
      $('view').innerHTML = '<p class="msg">行程讀取失敗，請稍後重新整理。（' + esc(err.message) + '）</p>';
    }
  }

  render();
  $('view').innerHTML = '<p class="msg">讀取行程中…</p>';
  load();
}
