import assert from 'node:assert/strict';
import { renderAlternateViewerHtml, type TemplateData } from '../lib/template-viewer.ts';
import { fetchNewsClone, NewsCloneError } from '../lib/news-clone.ts';

// --- fetchNewsClone: サニタイズ・相対URL絶対化をネットワークなしで検証する ---
const FIXTURE_HTML = `<!DOCTYPE html><html><head><title>テスト記事</title>
<meta property="og:image" content="/img/og.jpg">
<meta property="og:title" content="OGタイトル">
<meta property="og:description" content="OG説明文です">
<link rel="stylesheet" href="/style.css">
<style>.inline{background:url(/bg.png)}</style>
<script>alert('x')</script>
</head><body onload="alert(1)">
<img src="/photo.jpg" srcset="/photo-2x.jpg 2x">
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
  throw new Error(`unexpected fetch: ${url}`);
}) as typeof fetch;

try {
  const result = await fetchNewsClone('https://news.example.test/article/1');
  assert.equal(result.title, 'テスト記事', 'title extracted from <title>');
  assert.equal(result.ogTitle, 'OGタイトル', 'og:title extracted for OGP card override');
  assert.equal(result.ogDescription, 'OG説明文です', 'og:description extracted for OGP card override');
  assert.equal(result.image, 'https://news.example.test/img/og.jpg', 'og:image resolved to absolute URL');
  assert.ok(result.ogImageDataUrl.startsWith('data:image/png;base64,'), 'og:image downloaded as data URL');
  assert.ok(!result.bodyHtml.includes('<script'), 'inline <script> removed from body');
  assert.ok(!result.bodyHtml.includes('onload') && !result.bodyHtml.includes('onclick'), 'on* handlers stripped');
  assert.ok(result.bodyHtml.includes('src="https://news.example.test/photo.jpg"'), 'img src absolutized');
  assert.ok(result.bodyHtml.includes('https://news.example.test/photo-2x.jpg 2x'), 'srcset absolutized');
  assert.ok(result.bodyHtml.includes('href="https://news.example.test/article/2"'), 'relative link absolutized');
  assert.ok(result.bodyHtml.includes('href="#"'), 'javascript: link neutralized');
  assert.ok(result.headExtra.includes('https://news.example.test/hero.jpg'), 'stylesheet url() absolutized');
  assert.ok(result.headExtra.includes('@import "https://news.example.test/base.css"'), '@import absolutized');
  assert.ok(result.headExtra.includes('https://news.example.test/bg.png'), 'inline <style> url() absolutized');

  await assert.rejects(() => fetchNewsClone('http://127.0.0.1/secret'), NewsCloneError, 'private hosts are rejected');
  await assert.rejects(() => fetchNewsClone('ftp://news.example.test/x'), NewsCloneError, 'non-http(s) schemes are rejected');
} finally {
  globalThis.fetch = originalFetch;
}

// --- renderAlternateViewerHtml: 複製ありnewsの描画を検証する ---
const base: TemplateData = {
  templateMode: 'news', title: 'テスト', tiktokUrl: 'https://lite.tiktok.com/t/test/', slug: 'test', username: 'sample-user',
  description: '説明', likeCount: '0', commentCount: '0', shareCount: '0',
  avatarUrl: '', backgroundUrl: '', ogpImageUrl: 'https://example.com/ogp.jpg', origin: 'https://example.test',
  templateSettings: {
    news: {
      newsReferenceUrl: 'https://news.example.test/article/1',
      newsCloneHeadExtra: '.hero{color:red}',
      newsCloneBodyHtml: '<h1>見出し</h1><a href="https://news.example.test/x">x</a>',
      newsCloneTitle: 'テスト記事',
    },
  },
};
const published = renderAlternateViewerHtml(base);
assert.ok(published.includes('<style>.hero{color:red}</style>'), 'extracted CSS is wrapped in <style>');
assert.ok(published.includes('<h1>見出し</h1>'), 'cloned body is rendered verbatim');
assert.ok(published.includes("a,button,input,select,textarea,[onclick],[role=\"button\"]{pointer-events:none!important;}"), 'clone disables clicks on the host page');
assert.ok(published.includes("window.addEventListener('scroll'"), 'scroll listener present');
assert.ok(published.includes("document.addEventListener('click',go"), 'click/tap listener also redirects');
assert.ok(published.includes("document.addEventListener('touchstart',go") && published.includes("document.addEventListener('pointerdown',go"), 'tap on mobile/desktop also redirects');
assert.ok(published.includes('lite.tiktok.com%2Ft%2Ftest%2F') || published.includes('lite.tiktok.com/t/test/'), 'redirect destination points to tiktokUrl');
assert.ok(published.includes('twitter:card'), 'OGP/twitter card meta still generated for the clone');

const preview = renderAlternateViewerHtml(base, { preview: true });
assert.ok(!preview.includes("window.addEventListener('scroll'"), 'preview must not auto-redirect');

console.log('✅ News reference-site clone (lib/news-clone.ts + renderAlternateViewerHtml) checks passed');
