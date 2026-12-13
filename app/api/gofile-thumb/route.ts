import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

// gofile CDN上のサムネイル画像だけを中継する(SSRFを避けるため *.gofile.io のみ許可)。
export async function GET(request: Request) {
  const u = new URL(request.url).searchParams.get('u') || '';
  if (!/^https:\/\/[^/]+\.gofile\.io\//.test(u)) return new NextResponse('bad url', { status: 400 });
  try {
    const upstream = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    const buf = Buffer.from(await upstream.arrayBuffer());
    const headers: HeadersInit = { 'Cache-Control': 'public, max-age=3600' };
    const ct = upstream.headers.get('content-type');
    if (ct) headers['Content-Type'] = ct;
    return new NextResponse(buf, { status: upstream.status, headers });
  } catch {
    return new NextResponse('upstream error', { status: 502 });
  }
}
