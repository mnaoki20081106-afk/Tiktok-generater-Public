import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { fetchSiteClone, SiteCloneError } from '@/lib/site-clone';

export const dynamic = 'force-dynamic';
// ヘッドレスChromiumでJS実行後のページを描画するため、Node.jsランタイム + 長めの実行時間が必要。
// maxDuration はプランの上限までで有効(Hobbyは10秒、Pro以上で60秒まで)。
export const runtime = 'nodejs';
export const maxDuration = 60;

/** 認証済みエディター専用。参考サイトのURLを受け取り、見た目を複製したHTML断片を返す。 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'ログインが必要です。' }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { url?: unknown } | null;
  const url = typeof body?.url === 'string' ? body.url.trim() : '';
  if (!url) return NextResponse.json({ error: 'URLを入力してください。' }, { status: 400 });

  try {
    const result = await fetchSiteClone(url);
    return NextResponse.json(result);
  } catch (e) {
    const message = e instanceof SiteCloneError ? e.message : 'サイトを取得できませんでした。';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
