import assert from 'node:assert/strict';
import { renderAlternateViewerHtml, type TemplateData } from '../lib/template-viewer.ts';
import { fetchSiteClone, SiteCloneError, type HtmlRenderer } from '../lib/site-clone.ts';

// 実ブラウザを使わずに検証するため、モックfetch経由でHTMLを返すレンダラを注入する
// (本番は既定のヘッドレスChromiumレンダラが使われる)。
const staticRenderer: HtmlRenderer = async (pageUrl) => (await fetch(pageUrl.href)).text();

// --- fetchSiteClone: サニタイズ・相対URL絶対化をネットワークなしで検証する ---
const FIXTURE_HTML = `<!DOCTYPE html><html class="theme-dark" data-x="1"><head><title>テスト記事</title>
<meta property="og:image" content="/img/og.jpg">
<meta property="og:title" content="OGタイトル">
<meta property="og:description" content="OG説明文です">
<meta name="twitter:card" content="summary">
<link rel="stylesheet" href="/style.css">
<style>.inline{background:url(/bg.png)}</style>
<script>alert('x')</script>
</head><body onload="alert(1)" class="page" data-ready="true">
<div id="page-loader" style="position:fixed;inset:0;background:#fff;z-index:9999">loading...</div>
<header class="gnav-loading"><nav>ヘッダーメニュー</nav></header>
<img src="/photo.jpg" srcset="/photo-2x.jpg 2x">
<img class="lazy" src="/placeholder.gif" data-src="/real.jpg" data-srcset="/real-2x.jpg 2x">
<noscript><img src="/noscript-real.jpg" class="ns"></noscript>
<noscript>JavaScriptを有効にしてください。</noscript>
<noscript><style>#js-header{display:none}</style></noscript>
<header id="js-header">JS描画ヘッダー</header>
<a href="/article/2" onclick="alert(2)">next</a>
<a href="javascript:alert(3)">bad</a>
<script>document.write('evil')</script>
</body></html>`;
const FIXTURE_CSS = `.hero{background-image:url('/hero.jpg')}@import "/base.css";`;
const FIXTURE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

const originalFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = String(input);
  if (url === 'https://news.example.test/article/1') {
    return new Response(FIXTURE_HTML, { status: 200, headers: { 'content-type': 'text/html' } });
  }
  if (url === 'https://news.example.test/style.css') {
    return new Response(FIXTURE_CSS, { status: 200, headers: { 'content-type': 'text/css' } });
  }
  if (url === 'https://news.example.test/img/og.jpg') {
    return new Response(FIXTURE_PNG, { status: 200, headers: { 'content-type': 'image/png' } });
  }
  if (url === 'https://news.example.test/article/2') {
    // twitter:card が無いサイト: og:image の縦横比から推測する(横長 → 大きい画像)
    return new Response(
      '<!DOCTYPE html><html><head><title>t</title><meta property="og:image" content="/img/og.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"></head><body><p>x</p></body></html>',
      { status: 200, headers: { 'content-type': 'text/html' } }
    );
  }
  throw new Error(`unexpected fetch: ${url}`);
}) as typeof fetch;

try {
  const result = await fetchSiteClone('https://news.example.test/article/1', staticRenderer);
  assert.equal(result.title, 'テスト記事', 'title extracted from <title>');
  assert.equal(result.ogTitle, 'OGタイトル', 'og:title extracted for OGP card override');
  assert.equal(result.ogDescription, 'OG説明文です', 'og:description extracted for OGP card override');
  assert.equal(result.image, 'https://news.example.test/img/og.jpg', 'og:image resolved to absolute URL');
  assert.ok(result.ogImageDataUrl.startsWith('data:image/png;base64,'), 'og:image downloaded as data URL');
  assert.equal(result.ogCardType, 'small', 'twitter:card=summary maps to the small OGP card type');
  assert.ok(!result.bodyHtml.includes('<script'), 'inline <script> removed from body');
  assert.ok(!result.bodyHtml.includes('page-loader') && !result.bodyHtml.includes('loading...'), 'a full-screen loading overlay (never removed since no JS runs) is stripped out');
  assert.ok(
    result.bodyHtml.includes('ヘッダーメニュー') && result.bodyHtml.includes('gnav-loading'),
    'real content whose class merely contains "loading" (e.g. a header that removes that class once JS finishes) is NOT removed, only confirmed full-screen position:fixed/absolute overlays are'
  );
  assert.ok(!result.bodyHtml.includes('onload') && !result.bodyHtml.includes('onclick'), 'on* handlers stripped');
  assert.ok(result.bodyHtml.includes('src="https://news.example.test/photo.jpg"'), 'img src absolutized');
  assert.ok(result.bodyHtml.includes('https://news.example.test/photo-2x.jpg 2x'), 'srcset absolutized');
  assert.ok(result.bodyHtml.includes('href="https://news.example.test/article/2"'), 'relative link absolutized');
  assert.ok(result.bodyHtml.includes('href="#"'), 'javascript: link neutralized');
  assert.ok(
    result.bodyHtml.includes('src="https://news.example.test/real.jpg"') && !result.bodyHtml.includes('placeholder.gif'),
    'lazy-loaded img (data-src) resolved to the real src, placeholder dropped'
  );
  assert.ok(result.bodyHtml.includes('https://news.example.test/real-2x.jpg 2x'), 'lazy-loaded srcset (data-srcset) resolved');
  assert.ok(
    result.bodyHtml.includes('src="https://news.example.test/noscript-real.jpg"') && !result.bodyHtml.includes('<noscript'),
    'noscript image fallback content is unwrapped, not discarded'
  );
  assert.ok(
    !result.bodyHtml.includes('JavaScriptを有効にしてください'),
    'a noscript "please enable JavaScript" text banner is dropped, not shown as if it were real page content'
  );
  assert.ok(
    result.htmlAttrs.includes('class="theme-dark"') && result.htmlAttrs.includes('data-x="1"'),
    'html element class/data-* attributes captured for theme/dark-mode CSS selectors'
  );
  assert.ok(
    result.bodyAttrs.includes('class="page"') && result.bodyAttrs.includes('data-ready="true"') && !result.bodyAttrs.includes('onload'),
    'body element class/data-* attributes captured, event handlers excluded'
  );
  assert.ok(result.headExtra.includes('https://news.example.test/hero.jpg'), 'stylesheet url() absolutized');
  assert.ok(result.headExtra.includes('@import "https://news.example.test/base.css"'), '@import absolutized');
  assert.ok(result.headExtra.includes('https://news.example.test/bg.png'), 'inline <style> url() absolutized');
  // <noscript> 内の <style>(JS無効時だけのフォールバックで、JS描画済みの要素を隠す指定)は
  // CSSに取り込まない。取り込むと本来見えているヘッダー等まで複製側で消えてしまう。
  assert.ok(
    !result.headExtra.includes('#js-header{display:none}') && !result.headExtra.includes('#js-header { display: none'),
    'a <style> inside <noscript> that hides a JS-rendered element is not pulled into the clone CSS'
  );

  await assert.rejects(() => fetchSiteClone('http://127.0.0.1/secret', staticRenderer), SiteCloneError, 'private hosts are rejected');
  await assert.rejects(() => fetchSiteClone('ftp://news.example.test/x', staticRenderer), SiteCloneError, 'non-http(s) schemes are rejected');

  const wide = await fetchSiteClone('https://news.example.test/article/2', staticRenderer);
  assert.equal(wide.ogCardType, 'large', 'missing twitter:card falls back to og:image aspect ratio (wide -> large)');
  // contentWarning: 本文が十分あれば無し、ほぼ空(JS描画サイト等で取得失敗)なら警告を返す
  const richRenderer: HtmlRenderer = async () => '<!DOCTYPE html><html lang="en"><head><title>t</title></head><body><article><h1>記事の見出しです</h1><p>これは十分な長さの本文テキストで、取得に成功したと判断されるべき内容を含んでいます。</p></article></body></html>';
  const richClone = await fetchSiteClone('https://news.example.test/rich', richRenderer);
  assert.equal(richClone.contentWarning, '', 'a content-rich clone sets no warning');
  const emptyRenderer: HtmlRenderer = async () => '<!DOCTYPE html><html lang="en"><head><title>t</title></head><body><div></div></body></html>';
  const emptyClone = await fetchSiteClone('https://news.example.test/empty', emptyRenderer);
  assert.ok(emptyClone.contentWarning.length > 0, 'a near-empty clone body produces a content warning');
} finally {
  globalThis.fetch = originalFetch;
}

// --- renderAlternateViewerHtml: リンクカードモードの「サイトをコピー」描画を検証する ---
const base: TemplateData = {
  templateMode: 'link-card', title: 'テスト', tiktokUrl: 'https://lite.tiktok.com/t/test/', slug: 'test', username: 'sample-user',
  description: '説明', likeCount: '0', commentCount: '0', shareCount: '0',
  avatarUrl: '', backgroundUrl: '', ogpImageUrl: 'https://example.com/ogp.jpg', origin: 'https://example.test',
  templateSettings: {
    'link-card': {
      siteCloneUrl: 'https://news.example.test/article/1',
      siteCloneHeadExtra: '.hero{color:red}',
      siteCloneBodyHtml: '<h1>見出し</h1><a href="https://news.example.test/x">x</a>',
      siteCloneTitle: 'テスト記事',
      siteCloneHtmlAttrs: 'class="theme-dark" data-x="1"',
      siteCloneBodyAttrs: 'class="page" data-ready="true"',
    },
  },
};
const published = renderAlternateViewerHtml(base);
assert.ok(published.includes('<style>.hero{color:red}</style>'), 'extracted CSS is wrapped in <style>');
assert.ok(published.includes('<h1>見出し</h1>'), 'cloned body is rendered verbatim');
assert.ok(published.includes("a,button,input,select,textarea,[onclick],[role=\"button\"]{pointer-events:none!important;}"), 'clone disables clicks on the host page');
assert.ok(published.includes('<html lang="ja" class="theme-dark" data-x="1">'), 'original <html> class/data-* attrs reproduced so themed CSS selectors still match');
// 元サイトが lang を持つ場合、lang を二重に出さず元の言語を尊重する(従来 <html lang="ja" lang="en"> になっていた)
const withLang = renderAlternateViewerHtml({ ...base, templateSettings: { 'link-card': { ...base.templateSettings!['link-card'], siteCloneHtmlAttrs: 'lang="en" class="twimg-homepage"' } } });
assert.ok(withLang.includes('<html lang="en" class="twimg-homepage">'), 'cloned <html lang> is kept as-is, no duplicate lang attribute');
assert.ok(!/<html lang="ja" lang=/.test(withLang), 'no doubled lang attribute when the source already declares one');
assert.ok(published.includes('<body class="page" data-ready="true">'), 'original <body> class/data-* attrs reproduced');
assert.ok(published.includes("window.addEventListener('scroll'") && published.includes("document.addEventListener('click',go)"), 'tap (click) and desktop scroll redirect via the same go()');
const touchstartHandler = published.match(/addEventListener\('touchstart',function\(e\)\{[\s\S]*?\},\{passive/)?.[0] ?? '';
assert.ok(touchstartHandler.includes('touched=true') && !touchstartHandler.includes('go()'), 'touchstart never navigates: a long swipe must not finish a non-activation web navigation before the app-opening touchend go()');
assert.ok(published.includes("window.addEventListener('touchend',go,{passive:true,capture:true})"), 'a swipe re-runs go() on touchend (a user-activation event, like the click at the end of a tap) so iOS can open the app');
assert.ok(published.includes("if(touched)return;") && !published.includes("addEventListener('touchmove',go"), 'after a touch, non-activation scroll/touchmove calls do not override the touchend navigation');
assert.ok(published.includes("addEventListener('touchmove',function(e){if(e.cancelable)e.preventDefault();") && published.includes('html,body{touch-action:none;}'), 'native scrolling is replaced so a swipe stays a touch-and-release like a tap (iOS did not treat post-native-scroll touchend as an app-opening gesture)');
assert.ok(published.includes('scroller.scrollTop+=dy') && published.includes('window.scrollBy(dx,dy)'), 'the page still visibly scrolls with the finger (JS-driven, including inner scroll containers)');
assert.ok(!renderAlternateViewerHtml(base, { preview: true }).includes('touch-action:none'), 'editor preview stays scrollable');
assert.ok(published.includes("document.addEventListener('click',go)"), 'tap(click) redirects, matching the original link-card behavior exactly');
assert.ok(published.includes('lite.tiktok.com%2Ft%2Ftest%2F') || published.includes('lite.tiktok.com/t/test/'), 'redirect destination points to tiktokUrl');
assert.ok(published.includes('twitter:card'), 'OGP/twitter card meta still generated for the clone');
assert.ok(published.includes("try{window.location.href=href}catch(e){}"), 'redirect is the exact plain window.location.href navigation used by the original link-card (no window.top, no location.href=dest indirection)');
assert.ok(!published.includes('window.top'), 'no window.top indirection (matches the original simple link-card redirect)');
assert.ok(published.includes('html,body,body>*{opacity:1!important;}'), 'forces opacity so a JS-only fade-in/loading screen cannot hide the cloned content');
assert.ok(published.includes('body>*:not([style*="visibility"]){visibility:visible!important;}'), 'forces visibility except for elements whose rendered inline style sets it (e.g. Yahoo #yjSearchPop stays hidden)');
assert.ok(!/body>\*\{[^}]*visibility:visible/.test(published), 'no unconditional visibility override on body children');
assert.ok(published.includes("getElementById('uamods-readmore')") && published.includes("s.position='fixed'") && published.includes("0px -5px 15px 20px #FFFFFF"), 'Yahoo readmore button is fixed to the bottom with the white fade shadow when its slot is below the viewport (emulates the original pickup.js viewCheck)');
const previewHtml = renderAlternateViewerHtml(base, { preview: true });
assert.ok(previewHtml.includes("getElementById('uamods-readmore')"), 'readmore emulation also runs in the editor preview');

const preview = renderAlternateViewerHtml(base, { preview: true });
assert.ok(!preview.includes("document.addEventListener('click',go)"), 'preview must not auto-redirect');

// クローンを設定していない通常のリンクカードは、従来通り白い遷移ページ/ダイアログを描画する
const plainLinkCard = renderAlternateViewerHtml({ ...base, templateSettings: { 'link-card': { showDialog: false } } });
assert.ok(plainLinkCard.includes('id="lc-live"') && !plainLinkCard.includes("window.addEventListener('scroll'"), 'link-card without a clone keeps the normal white transition page');

console.log('✅ Link-card "サイトをコピー" (lib/site-clone.ts + renderAlternateViewerHtml) checks passed');
