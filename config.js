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
  FREE_MIN_HOURS: 2,

  // 類別與顏色。「忙碌」是私人類別在公開頁顯示的名稱。
  // 私人類別要和 Apps Script 裡的 PRIVATE_CATEGORIES 一致。
  CATEGORIES: [
    { name: '凱克私團', color: '#c8102e' },
    { name: '帶本', color: '#1f6fb2' },
    { name: '打本', color: '#16897a' },
    { name: '測本', color: '#d96c00' },
    { name: '遊域', color: '#2f7d32' },
    { name: '劇光燈', color: '#b8860b' },
    { name: '從前從前', color: '#8e3fa8' },
    { name: '時光繹站', color: '#00838f' },
    { name: '上班', color: '#8a8f98', private: true },
    { name: '私人行程', color: '#8a8f98', private: true },
    { name: '不在台北', color: '#8a8f98', private: true },
    { name: '補眠', color: '#8a8f98', private: true },
    { name: '暫時鎖定', color: '#8a8f98', private: true }
  ],
  BUSY: { name: '忙碌', color: '#8a8f98' },
  OTHER_COLOR: '#7a4fb0'
};
