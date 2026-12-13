import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

// gofile.io の静的アセット(CSS/フォント/アイコンJS/画像)をそのまま中継する。
// 「ファイル共有風」モードが本家と同じ見た目になるようにするためのプロキシ。
// mnaoki20081106-afk/tiktoklite-gofile の src/server.js の /mirror/* と同じ範囲のみ許可する。
const MIRROR_ALLOW = /^\/(assets|js|dist)\//;

export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const rel = '/' + path.join('/');
  if (!MIRROR_ALLOW.test(rel)) return new NextResponse('not found', { status: 404 });

  try {
    const upstream = await fetch(`https://gofile.io${rel}`, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    const buf = Buffer.from(await upstream.arrayBuffer());
    const headers: HeadersInit = { 'Cache-Control': 'public, max-age=3600' };
    const ct = upstream.headers.get('content-type');
    if (ct) headers['Content-Type'] = ct;
    return new NextResponse(buf, { status: upstream.status, headers });
  } catch {
    return new NextResponse('upstream error', { status: 502 });
  }
}
