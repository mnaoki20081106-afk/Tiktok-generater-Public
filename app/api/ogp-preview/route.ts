import { NextResponse } from 'next/server';
import { parseHTML } from 'linkedom';

/**
 * ダッシュボードの「OGPをコピー」入力欄のためのプレビュー取得。
 *
 * 公開ページの 302 と同じく Twitterbot を名乗って GET し、og:title / og:image /
 * twitter:card (無ければ og:image の縦横比) だけ抜いて返す。X のカードに
 * そのまま出る見た目を再現するためなので、画像も題名も「クローラが見える値」で揃える。
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const FETCH_TIMEOUT_MS = 8_000;
const MAX_HTML_BYTES = 2 * 1024 * 1024;
const TWITTERBOT_UA = 'Mozilla/5.0 (compatible; Twitterbot/1.0)';

function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  );
}

async function fetchHtmlAsTwitterbot(url: URL): Promise<string> {
  const res = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { 'User-Agent': TWITTERBOT_UA, Accept: 'text/html,application/xhtml+xml' },
  });
  if (!res.ok) throw new Error(`fetch failed: HTTP ${res.status}`);
  const reader = res.body?.getReader();
  if (!reader) return await res.text();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_HTML_BYTES) {
      await reader.cancel().catch(() => {});
      throw new Error('page too large');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf-8');
}

interface OgpPreview {
  title: string;
  image: string | null;
  cardType: 'large' | 'small';
  host: string;
}

export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get('url')?.trim();
  if (!raw) {
    return NextResponse.json({ ok: false, error: 'url is required' }, { status: 400 });
  }
  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid url' }, { status: 400 });
  }
  if (!['http:', 'https:'].includes(target.protocol)) {
    return NextResponse.json({ ok: false, error: 'only http/https is supported' }, { status: 400 });
  }
  if (isPrivateHost(target.hostname)) {
    return NextResponse.json({ ok: false, error: 'private host is blocked' }, { status: 400 });
  }

  let html: string;
  try {
    html = await fetchHtmlAsTwitterbot(target);
  } catch (err) {
    return NextResponse.json({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      host: target.host,
    });
  }

  const { document } = parseHTML(html);
  // 標準では twitter:* は name= で宣言するが、TikTok など主要サイトの実HTMLは
  // property="twitter:card" のように property= で出す。どちらでも拾えるようにする
  // (ここが片方だけだと twitter:card を取りこぼし、カード種別が常に large に倒れる)。
  const metaContent = (key: string): string => {
    const el =
      document.querySelector(`meta[name="${key}"]`) ||
      document.querySelector(`meta[property="${key}"]`);
    return el?.getAttribute('content')?.trim() || '';
  };
  const title =
    metaContent('twitter:title') ||
    metaContent('og:title') ||
    document.querySelector('title')?.textContent?.trim() ||
    target.host;
  const rawImage = metaContent('twitter:image') || metaContent('og:image');
  let image: string | null = null;
  if (rawImage) {
    try {
      image = new URL(rawImage, target).href;
    } catch {
      image = null;
    }
  }
  const twitterCard = metaContent('twitter:card').toLowerCase();
  let cardType: 'large' | 'small';
  if (twitterCard === 'summary') {
    cardType = 'small';
  } else if (twitterCard === 'summary_large_image' || twitterCard === 'summary_large' || twitterCard === 'player') {
    cardType = 'large';
  } else {
    const w = Number(metaContent('og:image:width'));
    const h = Number(metaContent('og:image:height'));
    cardType = w > 0 && h > 0 && w / h < 1.3 ? 'small' : 'large';
  }

  const payload: { ok: true } & OgpPreview = {
    ok: true,
    title,
    image,
    cardType,
    host: target.host,
  };
  return NextResponse.json(payload, { headers: { 'Cache-Control': 'no-store' } });
}
