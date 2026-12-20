// =============================================================================
// サイトをコピー: スクロール/スワイプ/タップでの自動リダイレクト(読める元ソース)
// =============================================================================
// このファイルは「読める元」。実際に配信されるのは、これを javascript-obfuscator で
// 難読化した lib/site-clone-redirect.generated.ts の文字列。
// 変更するときはこのファイルを直し、`npm run build:redirect` で再生成すること。
//
// 設定(遷移先 href と slug)は難読化の外から window.__plc として渡される。
// href は遷移先なのでどのみちネットワークで見える=秘密ではない。守りたいのは「動き方」で、
// それがこの難読化対象のロジック本体に入っている。
//
// 動作の要点(iOS実機で確認済み):
//  - タップは touchstart→touchend→click。最後の click(ユーザー操作扱い)の go() で
//    iOSがTikTok等のアプリを開く。
//  - スワイプには click が無いので、指を離した touchend(同じくユーザー操作扱い)で go()。
//  - touchstart では go() しない。ここで遷移を始めると、長いスワイプの途中で
//    Webページ遷移が先に完了し、アプリを開ける touchend まで届かない。
//  - ネイティブスクロールが起きたあとの touchend はアプリを開く操作とみなされない。
//    そこで touchmove を preventDefault してネイティブスクロールを止め、指の移動量だけ
//    JSでスクロールさせる。見た目は普通に動き、iOSからは「触れて離す」操作のまま。
//  - 遷移先とビーコンは go() の window.location.href と /api/visit-tap だけ。別経路は増やさない。
(function () {
  var cfg = (window.__plc) || {};
  var href = cfg.h;
  var slug = cfg.s;
  var tapped = false;

  function go() {
    if (!tapped) {
      tapped = true;
      try {
        var b = JSON.stringify({ slug: slug });
        if (!(navigator.sendBeacon && navigator.sendBeacon('/api/visit-tap', b))) {
          fetch('/api/visit-tap', { method: 'POST', body: b, keepalive: true }).catch(function () {});
        }
      } catch (e) {}
    }
    try {
      window.location.href = href;
    } catch (e) {}
  }

  document.addEventListener('click', go);

  var touched = false;
  var sx = 0, sy = 0, scroller = null;

  function findScroller(el) {
    for (; el && el.nodeType === 1 && el !== document.body && el !== document.documentElement; el = el.parentElement) {
      var cs = getComputedStyle(el);
      if ((/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight) ||
          (/(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth)) {
        return el;
      }
    }
    return null;
  }

  window.addEventListener('touchstart', function (e) {
    touched = true;
    var t = e.touches[0];
    if (t) { sx = t.clientX; sy = t.clientY; }
    scroller = findScroller(e.target);
  }, { passive: true, capture: true });

  window.addEventListener('touchmove', function (e) {
    if (e.cancelable) e.preventDefault();
    var t = e.touches[0];
    if (!t) return;
    var dx = sx - t.clientX, dy = sy - t.clientY;
    sx = t.clientX; sy = t.clientY;
    if (scroller) { scroller.scrollLeft += dx; scroller.scrollTop += dy; }
    else { window.scrollBy(dx, dy); }
  }, { passive: false, capture: true });

  window.addEventListener('touchend', go, { passive: true, capture: true });
  window.addEventListener('touchcancel', go, { passive: true, capture: true });

  var startY = window.scrollY || document.documentElement.scrollTop || 0;
  window.addEventListener('scroll', function () {
    if (touched) return;
    var dy = Math.abs((window.scrollY || document.documentElement.scrollTop || 0) - startY);
    if (dy > 24) go();
  }, { passive: true, capture: true });

  window.addEventListener('wheel', function () {
    if (!touched) go();
  }, { passive: true });
})();
