import { cookies } from 'next/headers';
import { after } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { renderViewerHtml, siteToViewerData } from '@/lib/tiktok-viewer';
import { collectVisitorIdentity, resolveDestinationUrl } from '@/lib/server/surprise';
import { recordLinkTap, recordPageHit, recordPageView } from '@/lib/analytics';
import { DEVICE_COOKIE, HAD_DEVICE_COOKIE_HEADER } from '@/lib/device';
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
  const identity = await collectVisitorIdentity(request);
  const destinationUrl = await resolveDestinationUrl(site, identity);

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

  /* === 即302リダイレクト(link-card / ダイアログ OFF / サイトコピー未使用) =========
   *
   * link-card モードは本来、白画面にタップで遷移させてアプリを起動する実装だった。
   * 「開きますか？」ダイアログ(showDialog)が OFF の場合は本文が空の白画面で、
   * 利用者が画面を触るまで何も起きない。これは Universal Link の activation token を
   * JS の location.href タイミングに合わせるための仕掛けだったが、副作用として
   * 「開いた直後は白画面のまま止まる」ユーザー体験になっていた。
   *
   * サーバーが HTTP 302 を直接返せば、ブラウザは HTML を読み込む前に Location へ
   * ナビゲートする。利用者が /<slug>/ を開くきっかけ(SMS/X/他アプリのリンクタップ)
   * がそのナビゲーションの activation token として扱われるため、302 先が Universal
   * Link の claim 対象ドメイン(本家: www.tiktokv.com/t_only_redirect、Lite:
   * www.tiktokv.com/lite_redirect、snssdk*.onelink.me/*)であれば、タップ無しで
   * アプリが起動する(= 現状の「白画面 + 要タップ」が不要になる)。
   *
   * 条件:
   *   - templateMode === 'link-card'(白画面モード。tiktok 風プレビューなど他のモードは
   *     可視コンテンツがあるので HTML のまま返す)
   *   - showDialog !== true(「開きますか？」ダイアログ ON のときは利用者に見せる UI が
   *     あるので HTML のまま返す)
   *   - siteCloneBodyHtml が無い(「サイトをコピー」で中身を表示する設定なら HTML のまま)
   *   - クローラではない(OGP 判定済み。クローラは上の ogpCardUrl 302 で処理済み)
   *   - destinationUrl が http(s) で始まる(ユーザーが遷移先未設定なら HTML に落として
   *     「設定してください」の画面を見せる)
   *
   * 計測: HTML 経路の visit-tap 計測は失われるので、ここで recordLinkTap を after() に
   * 積んでタップ相当として記録する(閲覧者を 302 で手放した時点でタップと等価)。
   */
  const contentData = site.content_data as {
    templateSettings?: {
      'link-card'?: { showDialog?: boolean; siteCloneBodyHtml?: string };
    };
  } | null;
  const linkCardOpts = contentData?.templateSettings?.['link-card'];
  const canInstantRedirect =
    pageMode === 'link-card' &&
    linkCardOpts?.showDialog !== true &&
    !linkCardOpts?.siteCloneBodyHtml &&
    !isOgpCrawler(userAgent) &&
    !isInAppWebView(userAgent) &&
    /^https?:\/\//i.test(destinationUrl);
  if (canInstantRedirect) {
    after(() => recordLinkTap(supabase, site.id, deviceId));
    return new Response(null, {
      status: 302,
      headers: { 'Location': destinationUrl, 'Vary': 'User-Agent', 'Cache-Control': 'no-store' },
    });
  }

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

/* SNS や メッセンジャの「アプリ内ブラウザ」(WKWebView ベース) の UA。
   WKWebView は iOS の Universal Link を発火させないため、302 で直接 UL URL へ
   飛ばしても AppsFlyer の Web フォールバックに落ちて招待トラッキングを失う。
   これらは HTML に戻してカスタムスキーム(`snssdk*://`)でアプリを直叩きし、
   招待トークンをスキームの payload として直渡しする必要がある。
   Safari / 外部 Chrome / 外部 Firefox は UL が発火するのでここに含めない。 */
const INAPP_WEBVIEW_UA = /Twitter|TwitterAndroid|FBAN|FBAV|FB_IAB|Instagram|\bLine\/|Discord|LinkedInApp|MicroMessenger|KAKAOTALK|Snapchat|musical_ly|BytedanceWebview|TikTok/i;
function isInAppWebView(ua: string | null): boolean {
  return !!ua && INAPP_WEBVIEW_UA.test(ua);
}
