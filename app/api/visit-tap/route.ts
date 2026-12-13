import { cookies } from 'next/headers';
import { createAdminClient } from '@/lib/supabase/admin';
import { isLikelyBot, recordLinkTap } from '@/lib/analytics';
import { DEVICE_COOKIE } from '@/lib/device';

export const dynamic = 'force-dynamic';

/**
 * 公開ページで「リンク先へ進む」タップが起きた瞬間に navigator.sendBeacon で送られる。
 * ページを開いた回数(page_views)とは別に、実際に進んだ回数を数えるためだけのもの。
 * 遷移先の解決(/api/visit)とは無関係で、何を返しても閲覧者の遷移には影響しない。
 */
export async function POST(request: Request) {
  // sendBeacon は text/plain で送る(プリフライト不要にするため)ので、本文を手で JSON として読む
  const raw = await request.text().catch(() => '');
  let slug: string | null = null;
  try {
    const body = JSON.parse(raw) as { slug?: unknown };
    slug = typeof body.slug === 'string' && body.slug.length <= 200 ? body.slug : null;
  } catch {
    slug = null;
  }
  if (!slug || isLikelyBot(request.headers.get('user-agent'))) return new Response(null, { status: 204 });

  const supabase = createAdminClient();
  const { data: site } = await supabase.from('sites').select('id').eq('slug', slug).maybeSingle();
  if (!site) return new Response(null, { status: 204 });

  const cookieStore = await cookies();
  const deviceId = cookieStore.get(DEVICE_COOKIE)?.value ?? null;
  await recordLinkTap(supabase, site.id, deviceId);
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}
