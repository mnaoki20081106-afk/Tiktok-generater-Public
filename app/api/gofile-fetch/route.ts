import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getContents, listFiles, extractGofileCode, GofileError } from '@/lib/gofile/client';
import { extractOpenGraph } from '@/lib/gofile/util';

export const dynamic = 'force-dynamic';

const GOFILE_HOME = 'https://gofile.io/';

/** gofile.io のトップページから本物のOGP(画像/タイトル/説明)を取得する。
 *  失敗しても取得フロー全体は止めないよう、常に安全に空を返す。 */
async function fetchGofileHomeOgp(): Promise<{ image?: string; title?: string; description?: string }> {
  try {
    const res = await fetch(GOFILE_HOME, {
      headers: { 'User-Agent': 'Mozilla/5.0', 'Accept': 'text/html' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return {};
    const html = await res.text();
    return extractOpenGraph(html, GOFILE_HOME);
  } catch {
    return {};
  }
}

/** 認証済みエディター専用。gofileのURL/コードを確認し、タイトルと件数だけ返す
 *  (本番ページの描画は毎回ライブでgofile APIを呼ぶため、ここでは確認用のプレビュー情報のみ)。 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'ログインが必要です。' }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { url?: unknown } | null;
  const raw = typeof body?.url === 'string' ? body.url.trim() : '';
  if (!raw) return NextResponse.json({ error: 'URLまたはコードを入力してください。' }, { status: 400 });

  const code = extractGofileCode(raw);
  if (!code) return NextResponse.json({ error: 'gofile.io のURL、または共有コードを入力してください。' }, { status: 400 });

  try {
    const { data } = await getContents(code);
    const items = listFiles(data);
    // gofile.io トップページの本物のOGPを取得して返す(エディタ側でOGP画像を上書き保存する)
    const ogp = await fetchGofileHomeOgp();
    return NextResponse.json({
      code,
      title: data.name || code,
      type: data.type,
      itemCount: data.type === 'folder' ? items.length : 1,
      ogImage: ogp.image || null,
      ogTitle: ogp.title || null,
      ogDescription: ogp.description || null,
    });
  } catch (e) {
    const gofileMessages: Record<string, string> = {
      'error-notFound': 'このコンテンツは見つかりませんでした。',
      'error-notPublic': 'このコンテンツは公開設定になっていません。',
      'error-password': 'パスワード保護されたコンテンツです(現在パスワード付きは未対応です)。',
    };
    const message = e instanceof GofileError ? gofileMessages[e.code] || `取得に失敗しました(${e.code})。` : '取得できませんでした。';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
