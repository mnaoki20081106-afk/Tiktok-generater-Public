import { cookies } from 'next/headers';
import { after } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { renderViewerHtml, siteToViewerData } from '@/lib/tiktok-viewer';
import { resolveDestinationUrl } from '@/lib/surprise';
import { recordPageView } from '@/lib/analytics';
import { DEVICE_COOKIE } from '@/lib/device';
import { hashClientIp } from '@/lib/request-identity';
import { resolvePublicSiteOrigin } from '@/lib/site-url';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  // 作成者識別シグナルはサプライズ抽選の本人除外にだけ使う。公開REST APIへ出さず、
  // Service Roleで非公開のsite_owner_signalsも照合する。
  const supabase = createAdminClient();

  const { data: site } = await supabase.from('sites').select('*').eq('slug', slug).maybeSingle();

  if (!site) {
    return new Response(
      '<!DOCTYPE html><html lang="ja"><head><meta charset="UTF-8"><title>404</title></head>' +
        '<body style="font-family:sans-serif;text-align:center;padding:80px 20px;">' +
        '<h1>404</h1><p>お探しのページは見つかりませんでした。</p></body></html>',
      { status: 404, headers: { 'Content-Type': 'text/html;charset=UTF-8' } }
    );
  }

  const origin = resolvePublicSiteOrigin(request.url);
  const cookieStore = await cookies();
  const deviceId = cookieStore.get(DEVICE_COOKIE)?.value ?? null;
  const ipHash = hashClientIp(request.headers);
  let visitorUserId: string | null = null;
  const hasAuthCookie = cookieStore.getAll().some(cookie => cookie.name.startsWith('sb-') && cookie.name.includes('auth-token'));
  if (hasAuthCookie) {
    try {
      const auth = await createClient();
      const { data: { user } } = await auth.auth.getUser();
      visitorUserId = user?.id ?? null;
    } catch {
      // 認証基盤が一時的に応答しなくても、端末・指紋・IPの照合は継続する。
    }
  }
  const destinationUrl = await resolveDestinationUrl(site, { deviceId, ipHash, userId: visitorUserId });

  const userAgent = request.headers.get('user-agent');
  const cd = (site.content_data as { templateMode?: string; ogpCardUrl?: string } | null) ?? {};
  const templateMode = cd.templateMode;

  // link-card モードでは、OGPクローラだけ別URLへ 302 で素通しする。
  // ogpCardUrl があればそちらへ(カード用の見た目と人間の遷移先を分ける用途)、
  // 無ければ tiktokUrl へそのまま。X / Facebook / Discord 等のカードは、
  // 302 先サイトの OGP(タイトル・画像・ドメイン)を拾う。
  // 人間のアクセスは白いページ(or ダイアログ)を描画し、tiktokUrl へ遷移させる。
  if (templateMode === 'link-card' && isOgpCrawler(userAgent)) {
    const crawlerTarget = typeof cd.ogpCardUrl === 'string' && /^https?:\/\//i.test(cd.ogpCardUrl.trim())
      ? cd.ogpCardUrl.trim()
      : destinationUrl;
    if (/^https?:\/\//i.test(crawlerTarget)) {
      return Response.redirect(crawlerTarget, 302);
    }
  }

  // PV/UU集計用の記録はレスポンス送信をブロックしないよう、応答後に実行する
  after(() => recordPageView(supabase, site.id, deviceId, userAgent));

  const viewerData = siteToViewerData(site, origin);
  viewerData.tiktokUrl = destinationUrl;
  const html = renderViewerHtml(viewerData);

  return new Response(html, {
    headers: { 'Content-Type': 'text/html;charset=UTF-8', 'Cache-Control': 'no-cache' },
  });
}

// SNS/メッセンジャ各社のOGPクローラUA。これらに該当した時だけ 302 で素通す。
const OGP_CRAWLER_UA = /Twitterbot|facebookexternalhit|Facebot|Discordbot|TelegramBot|LinkedInBot|Slackbot-LinkExpanding|Slackbot|WhatsApp|Pinterestbot|SkypeUriPreview|LineBotWebhook|MetaInspector|YandexBot|Googlebot|bingbot|redditbot|Applebot|Embedly|iframely|vkShare|W3C_Validator|Mastodon/i;
function isOgpCrawler(ua: string | null): boolean {
  return !!ua && OGP_CRAWLER_UA.test(ua);
}
