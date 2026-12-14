import assert from 'node:assert/strict';
import { getContents, listFiles, extractGofileCode, GofileError } from '../lib/gofile/client.ts';
import { renderGofileLiveHtml } from '../lib/gofile/render.ts';
import { extractOpenGraph } from '../lib/gofile/util.ts';

// --- extractOpenGraph: gofileトップのOGPを取得フローで流用するためのメタ抽出 ---
{
  const head =
    '<meta property="og:image" content="https://gofile.io/assets/img/logo-small-og.png" />' +
    '<meta property="og:title" content="Gofile" />' +
    '<meta name="description" content="Secure, fast and free" />';
  const og = extractOpenGraph(head, 'https://gofile.io/');
  assert.equal(og.image, 'https://gofile.io/assets/img/logo-small-og.png', 'og:image extracted');
  assert.equal(og.title, 'Gofile', 'og:title extracted');
  assert.equal(og.description, 'Secure, fast and free', 'description extracted');
  // content が property より前でも拾える
  const reversed = '<meta content="https://ex.test/a.png" property="og:image">';
  assert.equal(extractOpenGraph(reversed).image, 'https://ex.test/a.png', 'content-before-property order handled');
  // 相対URLはbaseで絶対化する
  assert.equal(
    extractOpenGraph('<meta property="og:image" content="/img/x.png">', 'https://gofile.io/').image,
    'https://gofile.io/img/x.png',
    'relative og:image resolved against base',
  );
  // メタが無ければundefined
  assert.equal(extractOpenGraph('<html></html>').image, undefined, 'no og:image -> undefined');
}

// --- extractGofileCode: URL/コードどちらでも受け付ける ---
assert.equal(extractGofileCode('https://gofile.io/d/AbC123'), 'AbC123', 'gofile.io share URL -> code');
assert.equal(extractGofileCode('  AbC123  '), 'AbC123', 'bare code (with whitespace) -> code');
assert.equal(extractGofileCode(''), null, 'empty input -> null');
assert.equal(extractGofileCode('https://example.com/not-gofile'), null, 'non-gofile URL with no code-like path -> null');

// --- fetchSiteClone系と同様、ネットワークなしでgofile.io/api.gofile.ioをモックして検証 ---
const WT_SOURCE = 'globalThis.generateWT = function(token) { return "wt-" + token; };';
const FOLDER_FIXTURE = {
  status: 'ok',
  data: {
    id: 'AbC123',
    type: 'folder',
    name: 'テストフォルダ',
    public: true,
    createTime: 1700000000,
    childrenCount: 2,
    children: {
      f1: { id: 'f1', type: 'file', name: 'photo.jpg', size: 102400, mimetype: 'image/jpeg', createTime: 1700000001, thumbnail: 'https://store1.gofile.io/thumb/f1.jpg' },
      f2: { id: 'f2', type: 'folder', name: 'サブフォルダ', childrenCount: 3, createTime: 1700000002 },
    },
  },
};
const SINGLE_FILE_FIXTURE = {
  status: 'ok',
  data: { id: 'File9', type: 'file', name: 'archive.zip', size: 5000000, mimetype: 'application/zip', createTime: 1700000003 },
};

const originalFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  if (url === 'https://api.gofile.io/accounts' && init?.method === 'POST') {
    return new Response(JSON.stringify({ status: 'ok', data: { token: 'guest-token-1' } }), { status: 200 });
  }
  if (url === 'https://gofile.io/js/wt.obf.js') {
    return new Response(WT_SOURCE, { status: 200 });
  }
  if (url.startsWith('https://api.gofile.io/contents/AbC123')) {
    const auth = (init?.headers as Record<string, string>)?.Authorization;
    const wt = (init?.headers as Record<string, string>)?.['X-Website-Token'];
    assert.equal(auth, 'Bearer guest-token-1', 'contents request authenticated with the guest token');
    assert.equal(wt, 'wt-guest-token-1', 'contents request carries the wt.obf.js-generated website token');
    return new Response(JSON.stringify(FOLDER_FIXTURE), { status: 200 });
  }
  if (url.startsWith('https://api.gofile.io/contents/File9')) {
    return new Response(JSON.stringify(SINGLE_FILE_FIXTURE), { status: 200 });
  }
  if (url.startsWith('https://api.gofile.io/contents/Missing')) {
    return new Response(JSON.stringify({ status: 'error-notFound' }), { status: 404 });
  }
  throw new Error(`unexpected fetch: ${url}`);
}) as typeof fetch;

try {
  const { data } = await getContents('AbC123');
  assert.equal(data.name, 'テストフォルダ', 'folder contents fetched via the wt-signed API call');
  const items = listFiles(data);
  assert.equal(items.length, 2, 'listFiles flattens direct children');

  await assert.rejects(() => getContents('Missing'), GofileError, 'API error maps to GofileError');

  // --- renderGofileLiveHtml: フォルダ(マネージャー表示) ---
  const destination = 'https://lite.tiktok.com/t/test/';
  const html = await renderGofileLiveHtml({
    code: 'AbC123', title: 'fallback title', description: 'fallback desc',
    destination, slug: 'myslug', origin: 'https://example.test', ogpImageUrl: '',
  });
  assert.ok(html.includes('テストフォルダ'), 'folder name rendered');
  assert.ok(html.includes('photo.jpg') && html.includes('サブフォルダ'), 'both file and folder children rendered');
  assert.ok(html.includes('/api/gofile-thumb?u=https%3A%2F%2Fstore1.gofile.io%2Fthumb%2Ff1.jpg'), 'thumbnail proxied through our own endpoint, not linked directly to gofile CDN');
  // SNSカードは自前ドメインの静的・汎用カードに固定し、実ファイルのサムネや
  // gofile.ioのCDN URLをクローラに晒さない(通っている本家系 gofile.gift と同じ作り)。
  assert.ok(
    html.includes('property="og:image" content="https://example.test/gofile-share.png"'),
    'OGP image is the self-hosted static Gofile card, not a real file thumbnail',
  );
  assert.ok(
    !html.includes('og:image" content="https://example.test/api/gofile-thumb'),
    'the real gofile file thumbnail must NOT be exposed as the OGP image',
  );
  assert.ok(html.includes('name="twitter:card" content="summary"'), 'twitter summary card present');
  assert.ok(
    /property="og:description" content="\d+ files shared with Gofile"/.test(html),
    'generic "N files shared with Gofile" OGP description (no real content leaked)',
  );
  // 本家(gofile.gift / Gofile Maker)と同じメタ処理:
  assert.ok(html.includes('<title>テストフォルダ - Gofile</title>'), 'title is "<name> - Gofile"');
  assert.ok(html.includes('property="og:title" content="テストフォルダ - Gofile"'), 'og:title is "<name> - Gofile"');
  assert.ok(html.includes('name="twitter:title" content="テストフォルダ - Gofile"'), 'twitter:title is "<name> - Gofile"');
  assert.ok(html.includes('<link rel="canonical" href="https://example.test/myslug">'), 'canonical points at our own page');
  // og:url は自前ページ(自分の配信ドメイン)。本家の管理画面の「Xの共有カード」プレビューでも
  // share-domain は自分の配信ドメイン(gofile.gift)で、gofile.io を偽装していない。カードは
  // site_name/title/画像/説明で「Gofile」ブランドに見せつつ、ドメインは配信元のまま。
  assert.ok(html.includes('property="og:url" content="https://example.test/myslug">'), 'og:url is our own page (serving domain), matching the reference which uses its own domain (not a faked gofile.io)');
  // 本家の実公開ページ(gs/<id>)の<head>に合わせる: 独自の share-image favicon は付けない
  // (本家公開ページに favicon <link> は無い)、referrer meta も無い、lang=ja。
  // ※ gofile実アセットのfavicon(mirror経由)はライブ再現のため別途入る。
  assert.ok(!html.includes('href="/gofile-share.png"'), 'no self-added share-image favicon (the reference public page has none)');
  assert.ok(!html.includes('name="referrer"'), 'no referrer meta (matching the reference public page)');
  assert.ok(html.includes('<html lang="ja"'), 'lang=ja (matching the reference public page)');
  assert.ok(html.includes('name="twitter:image:alt" content="Gofile"'), 'twitter:image:alt = Gofile');
  assert.ok(html.includes('name="color-scheme" content="dark"') && html.includes('name="theme-color" content="#111827"'), 'color-scheme/theme-color match the reference');
  assert.ok(html.includes('name="robots" content="noindex">') && !html.includes('noindex, nofollow'), 'robots noindex (matching reference, no nofollow)');
  assert.ok(html.includes('/api/gofile-mirror/assets/css/app.css'), 'real gofile.io CSS loaded through our mirror proxy for a pixel-accurate look');
  assert.ok(!/href="https:\/\/gofile\.io/.test(html), 'no direct links back to the real gofile.io (everything goes through our own proxy or the destination)');
  const hrefMatches = Array.from(html.matchAll(/class="lc-go[^"]*"[^>]*href="([^"]+)"|href="([^"]+)"[^>]*class="lc-go/g));
  assert.ok(hrefMatches.length > 5, 'many lc-go actionable links present (download/preview/share/sidebar/etc.)');
  for (const m of hrefMatches) {
    const href = m[1] ?? m[2];
    assert.equal(href, destination, 'every lc-go link (download, preview, sidebar nav, footer, ...) points straight at the redirect destination, never a real gofile action');
  }
  assert.ok(html.includes('class="lc-go lc-tapall"') && html.includes('position:fixed;inset:0;z-index:9000'), 'a full-page tap-anywhere overlay also redirects to the destination, as a safety net');
  assert.ok(html.includes(`href="${destination}" class="lc-go lc-tapall"`), 'the full-page overlay itself targets the destination');
  // タップだけでなく、スクロール/スワイプ/フリックした瞬間にもリダイレクトする
  // (指の移動量 clientY で判定。ニュース風と同一ロジック / lib/scroll-redirect.ts)。
  assert.ok(html.includes("addEventListener('touchmove'") && html.includes('clientY') && html.includes("addEventListener('scroll'"), 'gofile live page also redirects on scroll/swipe/flick, not just tap');
  // ただし即リダイレクトではなく、ページ最下層まで到達して初めて発火する(滞在時間を稼ぎ、
  // 本家から取得した中身を最後まで見せるため)。
  assert.ok(html.includes('AT_BOTTOM=true'), 'gofile scroll redirect fires only at the bottom of the page');
  assert.ok(html.includes('scrollTop') && html.includes('scrollHeight'), 'bottom detection measures the scroller (scrollTop/clientHeight vs scrollHeight)');
  assert.ok(html.includes("addEventListener('scroll',check,true)"), 'scroll is watched in capture phase so inner scroll containers are handled, not just window');
  assert.ok(!html.includes('data-lc-arm'), 'the old arm marker is gone');

  // --- renderGofileLiveHtml: 単一ファイル共有(ファイル詳細表示) ---
  const fileHtml = await renderGofileLiveHtml({
    code: 'File9', title: 'fallback', description: 'fallback',
    destination, slug: 'myslug', origin: 'https://example.test', ogpImageUrl: '',
  });
  assert.ok(fileHtml.includes('archive.zip'), 'single-file share renders the file-view template');
  assert.ok(fileHtml.includes('Download</a>'), 'download button present (links to destination, not a real file)');

  // --- renderGofileLiveHtml: エラー時も遷移先へのタップ導線は保つ ---
  const errHtml = await renderGofileLiveHtml({
    code: 'Missing', title: 'fallback', description: 'fallback',
    destination, slug: 'myslug', origin: 'https://example.test', ogpImageUrl: '',
  });
  assert.ok(errHtml.includes('This content does not exist'), 'not-found gate message shown');
  assert.ok(errHtml.includes('class="lc-go lc-tapall"'), 'even the error page keeps the tap-anywhere redirect overlay');
} finally {
  globalThis.fetch = originalFetch;
}

console.log('✅ Gofile風「ファイル共有」モード (lib/gofile/*) checks passed');
