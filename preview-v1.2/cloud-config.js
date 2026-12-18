/* 正式环境：把 api.wisdomplatform.cn 改成你的后端域名；本地开发自动指向 127.0.0.1:8787
   Capacitor/原生打包 WebView 里 origin 可能是 https://localhost 或 capacitor://localhost，
   不能把它当成开发机 localhost，因此原生环境固定走 HTTPS 后端。 */
(function () {
  if (window.WISDOM_API_BASE) return;
  var host = location.hostname;
  var isNative = false;
  try {
    if (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()) isNative = true;
    else if (location.protocol === 'capacitor:' || location.protocol === 'file:') isNative = true;
    else if (host === 'localhost' && (window.androidBridge || (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.bridge))) isNative = true;
  } catch (_) {}
  if (isNative) {
    window.WISDOM_API_BASE = window.WISDOM_PACKAGED_API_BASE || 'https://api.wisdomplatform.cn';
  } else if (host === '127.0.0.1' || host === 'localhost') {
    window.WISDOM_API_BASE = 'http://127.0.0.1:8787';
  } else {
    window.WISDOM_API_BASE = 'https://api.wisdomplatform.cn';
  }
})();
