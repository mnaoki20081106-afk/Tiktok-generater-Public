import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';

// /api/ogp-preview のメタ取得ロジックを単体で検証する。
// 実サイト(TikTok 等)は twitter:card を <meta property="..."> で宣言するため、
// name= だけ見ると summary を取りこぼして常に large に倒れるバグが発生する。

function metaContent(document: Document, key: string): string {
  const el =
    document.querySelector(`meta[name="${key}"]`) ||
    document.querySelector(`meta[property="${key}"]`);
  return el?.getAttribute('content')?.trim() || '';
}

function decideCardType(document: Document): 'large' | 'small' {
  const twitterCard = metaContent(document, 'twitter:card').toLowerCase();
  if (twitterCard === 'summary') return 'small';
  if (twitterCard === 'summary_large_image' || twitterCard === 'summary_large' || twitterCard === 'player') {
    return 'large';
  }
  const w = Number(metaContent(document, 'og:image:width'));
  const h = Number(metaContent(document, 'og:image:height'));
  return w > 0 && h > 0 && w / h < 1.3 ? 'small' : 'large';
}

function parse(html: string): Document {
  return parseHTML(html).document as unknown as Document;
}

// TikTok 実物: twitter:card は property= で宣言されている
const tiktokHtml = `<!DOCTYPE html><head>
  <meta property="og:title" content="TikTok on TikTok"/>
  <meta property="og:image" content="https://example.com/avatar.jpg"/>
  <meta property="twitter:card" content="summary"/>
  <meta property="twitter:image" content="https://example.com/avatar.jpg"/>
</head><body></body>`;
assert.equal(decideCardType(parse(tiktokHtml)), 'small',
  'TikTok のように property= で twitter:card を出すサイトも small と判定できること');
assert.equal(metaContent(parse(tiktokHtml), 'twitter:image'), 'https://example.com/avatar.jpg',
  'property= の twitter:image も拾えること');

// 標準どおり name= で宣言するサイト
const nameHtml = `<!DOCTYPE html><html><head>
  <meta name="twitter:card" content="summary_large_image"/>
  <meta name="twitter:image" content="https://example.com/wide.jpg"/>
</head></html>`;
assert.equal(decideCardType(parse(nameHtml)), 'large',
  'name= の twitter:card=summary_large_image は large');

// twitter:card が無いときは og:image の縦横比で推測(正方形 → small)
const squareHtml = `<!DOCTYPE html><html><head>
  <meta property="og:image" content="https://example.com/i.jpg"/>
  <meta property="og:image:width" content="200"/>
  <meta property="og:image:height" content="200"/>
</head></html>`;
assert.equal(decideCardType(parse(squareHtml)), 'small',
  'twitter:card なし + 正方形画像 → small');

// twitter:card が無いときは og:image の縦横比で推測(横長 → large)
const wideHtml = `<!DOCTYPE html><html><head>
  <meta property="og:image" content="https://example.com/w.jpg"/>
  <meta property="og:image:width" content="1200"/>
  <meta property="og:image:height" content="630"/>
</head></html>`;
assert.equal(decideCardType(parse(wideHtml)), 'large',
  'twitter:card なし + 横長画像 → large');

// 何も情報が無いときは安全側で large
const emptyHtml = `<!DOCTYPE html><html><head></head></html>`;
assert.equal(decideCardType(parse(emptyHtml)), 'large',
  'シグナルが無ければ large');

console.log('✅ /api/ogp-preview メタ取得: name= と property= どちらの twitter:card も拾える');
