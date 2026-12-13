import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { fetchNewsClone, NewsCloneError } from '@/lib/news-clone';

export const dynamic = 'force-dynamic';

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
    const result = await fetchNewsClone(url);
    return NextResponse.json(result);
  } catch (e) {
    const message = e instanceof NewsCloneError ? e.message : 'サイトを取得できませんでした。';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
