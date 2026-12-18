// 網站設定：部署 Apps Script 後，把「網頁應用程式網址」貼到 API_URL。
window.SCHEDULE_CONFIG = {
  API_URL: 'https://script.google.com/macros/s/AKfycbyZLINuK1MwKZlBGlKs-mtqttUYLq0mk6_WjAChBY0shc9RwYMxiE7X0961ElyQh-jnZw/exec',

  TITLE: '凱克的行程表',
  IG: 'kac_larpgm', // 留空就不顯示預約資訊

  // 時間軸範圍：8 = 08:00，26 = 隔天 02:00（跨午夜的場次會畫在同一天）
  DAY_START: 8,
  DAY_END: 26,

  // 「空檔」只計算這段時間內、至少這麼長的空白
  FREE_FROM: 9,
  FREE_TO: 24,
  FREE_MIN_HOURS: 3,

  // 類別在輸入頁管理（存在試算表「類別」分頁）。
  // 「忙碌」是私人類別在公開頁顯示的名稱與顏色。
  // 這些類別的備註欄會換成指定名稱，存檔時自動加上「名稱: 」前綴
  NOTE_LABELS: { '帶本': '店家', '打本': '店家', '凱克私團': '地點' },
  // 這些類別在輸入頁會多一欄「預約玩家」（只存在試算表，公開頁不顯示）
  PLAYER_CATS: ['凱克私團'],
  // 這些類別的「名稱」欄會有下拉建議，列出這些類別曾經填過的劇本名
  NAME_SUGGEST_CATS: ['帶本', '凱克私團'],

  BUSY: { name: '忙碌', color: '#8a8f98' },
  OTHER_COLOR: '#7a4fb0'
};
