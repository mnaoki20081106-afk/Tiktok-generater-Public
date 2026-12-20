import { cookies } from 'next/headers';
import { after } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isLikelyBot, recordLinkTap } from '@/lib/analytics';
import { DEVICE_COOKIE } from '@/lib/device';
import { normalizePublicDestinationUrl } from '@/lib/server/surprise/decide';

export const dynamic = 'force-dynamic';

/**
 * タップ計測専用のサーバー 302 リレー。
 *
 * ## 背景
 * 遷移先が TikTok Lite の OneLink(https://snssdk473824.onelink.me/4P4E)などの
 * Universal Link だと、iOS Safari は navigator.sendBeacon の POST が flush される
 * 前にブラウザのプロセスをアプリへ handoff してしまい、/api/visit-tap に届かない
 * ケースが多発する。結果としてダッシュボードのタップ数が 0 になる。
 *
 * ## 方針
 * ビーコン方式は捨てて、タップ時に一度だけ我々のサーバーを経由させる。
 * - クライアント: `window.location.href = '/t/<slug>?h=<encoded>'`
 * - サーバー:   1) タップ記録(after()で非同期) 2) h= を検証して 302
 * - 302 先が OneLink であれば、Safari は Universal Link をリダイレクトチェーンの
 *   終端で検知して「TikTok Liteで開きますか？」を出す = 既存の招待経路は無改変。
 *
 * ## open redirect 対策
 * h= は次のいずれかを満たしたときだけ許可する:
 *   A) サイトに紐づく「既知の候補」と完全一致: site.content_data.tiktokUrl、
 *      オーナーの default_redirect_url、surprise prize URL(有効時)の正規化前後。
 *   B) 招待/ストア/計測の信頼ホストに限定: *.onelink.me, *.tiktokv.com,
 *      *.tiktok.com, apps.apple.com, play.google.com。これらはこの製品が
 *      遷移先として意図しているホストで、クエリも AppsFlyer/TikTok 側で解釈される
 *      ため、任意サイトへの踏み台にはならない。
 *
 * 一致しない場合は realUrl(フォールバック)へ 302 する。欠落してもユーザーが
 * どこかに迷子にならないようにする。
 *
 * ## 招待トラッキングへの影響
 * 302 の Location に積むのは、/[slug] ページが本来 window.location.href に
 * 代入していたのと同じ文字列(= OneLink URL)。1 バイトも変えない。
 * share_page_data/af_dp/af_ios_url 等はすべてそのまま TikTok 側へ届く。
 */

const TRUSTED_TAP_DESTINATION_HOST = /^(?:(?:[a-z0-9-]+\.)?onelink\.me|(?:[a-z0-9-]+\.)?tiktokv\.com|(?:[a-z0-9-]+\.)?tiktok\.com|apps\.apple\.com|play\.google\.com)$/i;

function parseHttpsUrl(raw: unknown): URL | null {
  if (typeof raw !== 'string') return null;
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u : null;
  } catch {
    return null;
  }
}

async function getOwnerDefaultRedirectUrl(userId: string): Promise<string | null> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.auth.admin.getUserById(userId);
    if (error || !data?.user) return null;
    const raw = data.user.user_metadata?.default_redirect_url;
    return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

/**
 * h= の検証で使う「このサイトで配信されうる URL の集合」。
 * normalizePublicDestinationUrl は OneLink 展開が済んだ URL に対しては no-op のため、
 * 生/正規化の両方を候補に入れておけば viewer 側で baked された文字列と照合できる。
 */
async function buildDestinationCandidates(site: {
  content_data: unknown;
  user_id: string;
}): Promise<{ candidates: Set<string>; fallback: string | null }> {
  const admin = createAdminClient();
  const candidates = new Set<string>();

  const content = (site.content_data || {}) as { tiktokUrl?: unknown };
  const siteUrl = typeof content.tiktokUrl === 'string' ? content.tiktokUrl.trim() : '';
  const realUrl = siteUrl || (await getOwnerDefaultRedirectUrl(site.user_id)) || null;

  const addPair = async (raw: string | null) => {
    if (!raw) return;
    candidates.add(raw);
    try {
      const normalized = await normalizePublicDestinationUrl(raw);
      if (normalized) candidates.add(normalized);
    } catch {
      // ignore
    }
  };

  await addPair(realUrl);

  const { data: config } = await admin
    .from('surprise_config')
    .select('prize_url, prize_url_optimized, enabled')
    .eq('id', 1)
    .maybeSingle();
  if (config?.enabled) {
    const prize = (typeof config.prize_url_optimized === 'string' && config.prize_url_optimized.trim())
      || (typeof config.prize_url === 'string' && config.prize_url.trim())
      || '';
    if (prize) await addPair(prize);
  }

  return { candidates, fallback: realUrl };
}

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const url = new URL(request.url);
  const hRaw = url.searchParams.get('h');

  const supabase = createAdminClient();
  const { data: site } = await supabase.from('sites').select('*').eq('slug', slug).maybeSingle();
  if (!site) {
    return new Response('not found', { status: 404, headers: { 'Content-Type': 'text/plain;charset=UTF-8' } });
  }

  const { candidates, fallback } = await buildDestinationCandidates(site);

  let destination: string | null = null;
  if (hRaw) {
    if (candidates.has(hRaw)) {
      destination = hRaw;
    } else {
      const parsed = parseHttpsUrl(hRaw);
      if (parsed && TRUSTED_TAP_DESTINATION_HOST.test(parsed.hostname)) {
        destination = parsed.toString();
      }
    }
  }
  if (!destination) destination = fallback;
  if (!destination) {
    return new Response('destination not configured', {
      status: 404,
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
    });
  }

  const userAgent = request.headers.get('user-agent');
  const cookieStore = await cookies();
  const deviceId = cookieStore.get(DEVICE_COOKIE)?.value ?? null;
  if (!isLikelyBot(userAgent)) {
    after(() => recordLinkTap(supabase, site.id, deviceId));
  }

  return new Response(null, {
    status: 302,
    headers: {
      Location: destination,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      // iOS Safari の Universal Link 検出は最終 URL で動くため、302 を挟んでも OK。
      // 302 を受けた直後に次のナビゲーションへ入れるよう Connection は閉じる方針で。
      'Vary': 'User-Agent',
    },
  });
}
