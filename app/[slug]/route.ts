import { cookies } from 'next/headers';
import { after } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { renderViewerHtml, siteToViewerData } from '@/lib/tiktok-viewer';
import { resolveDestinationUrl } from '@/lib/surprise';
import { recordPageHit, recordPageView } from '@/lib/analytics';
import { DEVICE_COOKIE, HAD_DEVICE_COOKIE_HEADER } from '@/lib/device';
import { hashClientIp } from '@/lib/request-identity';
import { resolvePublicSiteOrigin } from '@/lib/site-url';
import { renderGofileLiveHtml } from '@/lib/gofile/render';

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

  // gofile.pl の /io/<id> と同じ UA 分岐 302: SNS カード用クローラだけ ogpCardUrl
  // (ネイティブに twitter:card を持つ具体ページ) へ 302。X はその最終ページの OGP を
  // 使うため、カードのドメイン表示も本物になる(例: tiktok.com)。人間はこの分岐に
  // 入らず、常に destinationUrl へ進む。
  //
  // クローラ判定の正規表現は「実在のWebブラウザのUAに絶対出ない文字列」だけに絞る。
  // WhatsApp はこれを含めると WhatsApp アプリ内ブラウザで実際にタップした人間まで
  //誤判定してしまうため、意図的に含めない(過去にこれが人間の遷移を壊す実バグだった)。
  // 「ファイル共有風」モードはクローラにもクローラ以外にも同一ページ(自前ドメインの
  // 静的な汎用OGP)を返す。別ドメイン(gofile.io)へ302で飛ばすクロスドメインの
  // クローキングは、og:urlと実体のドメイン不一致としてXのスパム判定に直撃するため
  // このモードでは行わない(gofile.gift等、通っている本家系と同じ作りに合わせる)。
  const pageMode = (site.content_data as { templateMode?: unknown } | null)?.templateMode;
  const cardUrlRaw = (site.content_data as { ogpCardUrl?: unknown } | null)?.ogpCardUrl;
  if (pageMode !== 'file' && typeof cardUrlRaw === 'string' && /^https?:\/\//i.test(cardUrlRaw.trim()) && isOgpCrawler(userAgent)) {
    return new Response(null, {
      status: 302,
      headers: { 'Location': cardUrlRaw.trim(), 'Vary': 'User-Agent', 'Cache-Control': 'no-store' },
    });
  }

  // PV/UU集計用の記録はレスポンス送信をブロックしないよう、応答後に実行する
  const hadCookie = request.headers.get(HAD_DEVICE_COOKIE_HEADER) === '1';
  const referer = request.headers.get('referer');
  after(() => Promise.all([
    recordPageView(supabase, site.id, deviceId, userAgent),
    recordPageHit(supabase, { siteId: site.id, userAgent, hadCookie, deviceId, referer }),
  ]));

  const viewerData = siteToViewerData(site, origin);
  viewerData.tiktokUrl = destinationUrl;

  // 「ファイル共有風」モードでgofileのコードが設定されている場合、アクセスのたびに
  // gofile.ioの実データをライブ取得して本家と同じ見た目で描画する(lib/gofile/render.ts)。
  const gofileCode = viewerData.templateSettings?.file?.gofileCode;
  if (viewerData.templateMode === 'file' && gofileCode) {
    const html = await renderGofileLiveHtml({
      code: gofileCode,
      title: viewerData.title,
      description: viewerData.description,
      destination: destinationUrl,
      slug: viewerData.slug,
      origin,
      ogpImageUrl: viewerData.ogpImageUrl,
    });
    return new Response(html, {
      headers: {
        'Content-Type': 'text/html;charset=UTF-8',
        'Cache-Control': 'no-store, max-age=0',
        'Vary': 'User-Agent',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      },
    });
  }

  const html = renderViewerHtml(viewerData);

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html;charset=UTF-8',
      'Cache-Control': 'no-cache',
      'Vary': 'User-Agent',
    },
  });
}

// SNS/メッセンジャ各社の「リンクプレビュー専用」クローラUA。
// 実在の人間用ブラウザ(X/LINE/WhatsAppのアプリ内ブラウザ等)が絶対に送らない
// 固有文字列だけに限定する。"WhatsApp" はアプリ内ブラウザの通常ナビゲーションにも
// 載る場合があるため、意図的に含めていない。
const OGP_CRAWLER_UA = /Twitterbot|facebookexternalhit|Facebot|Discordbot|TelegramBot|LinkedInBot|Slackbot-LinkExpanding|Pinterestbot|SkypeUriPreview|LineBotWebhook|MetaInspector|Embedly|iframely|vkShare|W3C_Validator/i;
function isOgpCrawler(ua: string | null): boolean {
  return !!ua && OGP_CRAWLER_UA.test(ua);
}
