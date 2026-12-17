// 公開頁與輸入頁共用的工具
(function () {
  const C = window.SCHEDULE_CONFIG;
  const WD = ['日', '一', '二', '三', '四', '五', '六'];

  const pad = n => String(n).padStart(2, '0');
  const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const monday = d => addDays(d, -((d.getDay() + 6) % 7));
  const today = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
  const toMin = t => { if (!t) return null; const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const fmtMin = m => pad(Math.floor(m / 60) % 24) + ':' + pad(m % 60);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // 後端還沒回傳類別時（例如 Apps Script 尚未更新）用的預設值
  const DEFAULT_CATS = [['凱克私團', '#c8102e'], ['帶本', '#1f6fb2'], ['打本', '#16897a'], ['測本', '#d96c00'], ['遊域', '#2f7d32'],
    ['劇光燈', '#b8860b'], ['從前從前', '#8e3fa8'], ['時光繹站', '#00838f']].map(([name, color]) => ({ name, color }));
  let cats = DEFAULT_CATS;
  const setCats = list => { cats = Array.isArray(list) && list.length ? list : DEFAULT_CATS; };
  const getCats = () => cats;

  function color(cat) {
    if (cat === C.BUSY.name) return C.BUSY.color;
    const c = cats.find(x => x.name === cat);
    return c ? c.color : C.OTHER_COLOR;
  }

  /** 行程在當天時間軸上的位置（分鐘），跨午夜時結束時間 > 1440 */
  function span(ev) {
    let s = toMin(ev.start), e = toMin(ev.end);
    if (s == null && e == null) return { s: C.DAY_START * 60, e: C.DAY_END * 60, allDay: true };
    if (s == null) s = C.DAY_START * 60;
    if (e == null) return { s, e: s + 120, open: true };
    if (e <= s) e += 1440;
    return { s, e };
  }

  function timeLabel(ev) {
    const sp = span(ev);
    if (sp.allDay) return '整天';
    if (sp.open) return ev.start + ' 起';
    return ev.start + '–' + ev.end + (sp.e > 1440 ? '（跨夜）' : '');
  }

  /** 範圍內的空檔（分鐘區間） */
  function gaps(list) {
    const from = C.FREE_FROM * 60, to = C.FREE_TO * 60, min = C.FREE_MIN_HOURS * 60;
    const busy = list.map(span).map(x => [Math.max(x.s, from), Math.min(x.e, to)]).filter(x => x[1] > x[0]).sort((a, b) => a[0] - b[0]);
    const out = [];
    let cur = from;
    busy.forEach(([s, e]) => { if (s - cur >= min) out.push([cur, s]); cur = Math.max(cur, e); });
    if (to - cur >= min) out.push([cur, to]);
    return out;
  }

  window.S = { C, WD, setCats, getCats, pad, ymd, parse, addDays, monday, today, toMin, fmtMin, esc, color, span, timeLabel, gaps };
})();
