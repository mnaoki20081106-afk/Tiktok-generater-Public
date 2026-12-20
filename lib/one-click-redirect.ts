/**
 * TikTok Lite(JP)招待リンクの「ワンクリック化」専用の URL ビルダ。
 *
 * ## 目的
 * `lite.tiktok.com/t/<code>` を 1 ホップだけ展開し、招待LPのクエリから
 * `share_page_data` 等を取り出して、LPをブラウザに表示せず直接
 * AppsFlyer OneLink(pro_jp = /4P4E)経由でJP App Store / Play Store へ落とす。
 *
 * ## これまでの誤り(修正済み)
 * 以前は path に `/EGgf`(pro_eu)を使っていた。本家 LP のテンプレート JS も
 * サーバーの page_context.region に応じて /EGgf と /4P4E を切り替えており、
 * 日本以外のIP(Vercel edgeは殆どの場合 US/SG)からLPを取ると region=US として
 * /EGgf が焼き込まれた LP が返ってくる。この /EGgf OneLink は内部テーブルで
 * **「US向けApp Store ID(6741796873)」** にルーティングされ、日本の端末が
 * 踏むと「このAppは地域で使われていません」になる。
 *
 * 公式のpro_scan_code.dc6ed5f4.js を解析した対応表:
 *   pro_jp : onelinkPathname "/4P4E"  applinkPathname "/lite_redirect/"
 *   pro_eu : onelinkPathname "/EGgf"  applinkPathname "/lite_redirect/"
 *   default: "pro_jp"
 *
 *   appStoreId[473824] = "6447160980"
 *   region="us" の時だけ "6741796873" (US限定TikTok Liteアプリ)
 *
 * ## 採る方針
 * 1. 短縮URLの 302 Location から share_page_data / inc_pid / 他文脈を素で抽出。
 * 2. share_region=JP または sharer_os=ios/android いずれでも、
 *    URLが JP coin 招待(inc_pid=coin_referral_onelink_scan_code_support_mentor)
 *    であれば pro_jp(/4P4E) を使う。それ以外(share_region=US等の個別ケース)は
 *    デフォルトも pro_jp(ja規約での招待は全部JP扱い)。
 * 3. af_dp にはアプリスキーム + gold_coin.html + share_page_data を正しく積む。
 * 4. **AppsFlyerのIP geoでストアが米国に飛ぶのを防ぐため** 以下を明示する:
 *      af_ios_url     = https://apps.apple.com/jp/app/id6447160980 (TikTok Lite JP)
 *      af_android_url = https://play.google.com/store/apps/details?id=com.ss.android.ugc.tiktok.lite
 *      af_force_deeplink = true (iOS Safari deep link優先)
 *      af_android_store_csl = t (Play Install Referrer経由でreferrer伝搬)
 * 5. 招待者トラッキング: share_page_data はaf_dp内のscheme経由でアプリに届き、
 *    初回起動時にSDKがAppsFlyerのクリック記録(c=UG_Referral_JP, pid=coin_...)
 *    と照合して招待者を決定する。wid はLP側サーバーで発行される値なので
 *    こちらでは再現できず付けない(wid無しでもshare_page_dataで照合は成立する)。
 */

const SHORT_HOST_RE = /^https:\/\/lite\.tiktok\.com\/t\/[A-Za-z0-9_-]+\/?$/i;
const LP_URL_PREFIX = 'https://www.tiktok.com/ug/incentive/share/pro_scan_code';

// pro_jp (日本の coin招待)専用の OneLink。EGgf(EU/US fallback)は使わない。
const ONELINK_HOST = 'snssdk473824.onelink.me';
const ONELINK_PATH_JP = '/4P4E';
const SCHEME_BASE = 'snssdk473824://webview';
const INAPP_LANDING = 'https://inapp.tiktokv.com/falcon/incentive_campaign/gold_coin.html';

// pro_scan_code.dc6ed5f4.js の appStoreId テーブルより、473824 の既定は 6447160980。
// この ID は日本の TikTok Lite(TikTok Pte. Ltd.)App Store 掲載に対応する。
// AppsFlyer 側の IP geo で US ストアに飛ばされないよう、af_ios_url で固定する。
const IOS_STORE_JP = 'https://apps.apple.com/jp/app/id6447160980';
const ANDROID_STORE_JP = 'https://play.google.com/store/apps/details?id=com.ss.android.ugc.tiktok.lite';

const IOS_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const FETCH_TIMEOUT_MS = 5000;

export function isTikTokLiteShortInvite(raw: string): boolean {
  return SHORT_HOST_RE.test(raw.trim());
}

export function isTikTokLiteInviteLp(raw: string): boolean {
  return raw.trim().startsWith(LP_URL_PREFIX);
}

async function fetchLocation(url: string): Promise<string> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'manual',
      cache: 'no-store',
      headers: { 'user-agent': IOS_UA, accept: 'text/html,application/xhtml+xml' },
      signal: ctrl.signal,
    });
    if (res.status < 300 || res.status >= 400) {
      throw new Error(`短縮リンクが 302 を返しませんでした (HTTP ${res.status})。`);
    }
    const loc = res.headers.get('location');
    if (!loc) throw new Error('短縮リンクに Location ヘッダがありません。');
    return loc;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * LP の URL 文字列から、ワンクリック OneLink の組み立てに必要なパラメータを
 * 素のクエリとして取り出す。URLSearchParams.get は `+` と `%2F` を1段デコードする。
 * build 側でもう一度 set する時に正しく1段エンコードされるので、
 * share_page_data の二重/三重エンコードは起きない。
 */
function extractLpParams(lpUrl: string): {
  sharePageData: string;
  incPid: string;
  gdLabel: string;
  mediaSource: string;
  enterFrom: string;
  gameplay: string;
  shareAppId: string;
  shareTime: string;
  shareRegion: string;
  d: string;
  uCode: string;
} {
  const u = new URL(lpUrl);
  if (!u.toString().startsWith(LP_URL_PREFIX)) {
    throw new Error('展開先が TikTok の招待LPではありませんでした。');
  }
  const sharePageData = u.searchParams.get('share_page_data');
  if (!sharePageData) {
    throw new Error('招待LPのクエリに share_page_data が見つかりませんでした。');
  }
  const incPid =
    u.searchParams.get('inc_pid') || 'coin_referral_onelink_scan_code_support_mentor';
  return {
    sharePageData,
    incPid,
    gdLabel: u.searchParams.get('gd_label') || '',
    mediaSource: u.searchParams.get('media_source') || incPid,
    enterFrom: u.searchParams.get('enter_from') || 'scan_code',
    gameplay: u.searchParams.get('gameplay') || 'scan_code_support',
    shareAppId: u.searchParams.get('share_app_id') || u.searchParams.get('aid') || '473824',
    shareTime: u.searchParams.get('share_time') || '',
    shareRegion: u.searchParams.get('share_region') || '',
    d: u.searchParams.get('_d') || '',
    uCode: u.searchParams.get('u_code') || '',
  };
}

/**
 * inapp 用の gold_coin.html URL を組み立てる。LP の中で JS が CTA に仕込むのと
 * 同じ形で、share_page_data をこの URL のクエリに戻す。
 * アプリ内 WebView はここに書いた全パラメータを受け取り、招待画面を描画する。
 */
function buildInappLandingUrl(p: ReturnType<typeof extractLpParams>): string {
  const u = new URL(INAPP_LANDING);
  u.searchParams.set('share_page_data', p.sharePageData);
  u.searchParams.set('inc_pid', p.incPid);
  u.searchParams.set('enter_from', p.enterFrom);
  u.searchParams.set('gameplay', p.gameplay);
  if (p.gdLabel) u.searchParams.set('gd_label', p.gdLabel);
  if (p.mediaSource) u.searchParams.set('media_source', p.mediaSource);
  if (p.shareAppId) u.searchParams.set('share_app_id', p.shareAppId);
  if (p.shareTime) u.searchParams.set('share_time', p.shareTime);
  if (p.shareRegion) u.searchParams.set('share_region', p.shareRegion);
  if (p.d) u.searchParams.set('_d', p.d);
  if (p.uCode) u.searchParams.set('u_code', p.uCode);
  return u.toString();
}

/** snssdk473824://webview?url=<inapp> */
function buildAppScheme(inappUrl: string): string {
  const params = new URLSearchParams({ url: inappUrl });
  return `${SCHEME_BASE}?${params.toString()}`;
}

/**
 * AppsFlyer OneLink URL を組み立てる。
 *
 * 3層構成:
 *   OneLink URL            ← af_dp に scheme、af_ios/android_url に JP ストアを固定
 *     └ snssdk473824://webview?url=<inapp>
 *           └ inapp URL(gold_coin.html)に share_page_data / u_code 等
 *
 * share_region が明示的に非JPかつ非空でも、aid=473824 の coin招待は本家でも
 * default pro_jp なので /4P4E 固定で問題ない。
 */
function buildOneLink(scheme: string, p: ReturnType<typeof extractLpParams>): string {
  const u = new URL('https://' + ONELINK_HOST + ONELINK_PATH_JP);
  u.searchParams.set('domain_source', 'tiktok');
  u.searchParams.set('af_dp', scheme);
  u.searchParams.set('pid', p.incPid);
  // JPの coin招待は本家でも c=UG_Referral_JP 固定。share_region にかかわらず JP。
  u.searchParams.set('c', `UG_Referral_${(p.shareRegion || 'JP').toUpperCase()}`);
  if (p.gdLabel) u.searchParams.set('gd_label', p.gdLabel);
  if (p.mediaSource) u.searchParams.set('media_source', p.mediaSource);
  u.searchParams.set('is_retargeting', 'true');
  u.searchParams.set('af_web_dp', 'https://www.tiktok.com');
  u.searchParams.set('af_android_store_csl', 't');

  // ストアを JP に固定する(AppsFlyer の IP geo で US/EU に飛ばされないように)。
  // af_ios_url/af_android_url は AppsFlyer OneLink が store_url の上書きとして認識する。
  u.searchParams.set('af_ios_url', IOS_STORE_JP);
  u.searchParams.set('af_android_url', ANDROID_STORE_JP);

  // 既インストールの iOS Safari で app scheme fallback を有効化する。
  u.searchParams.set('af_force_deeplink', 'true');

  return u.toString();
}

/**
 * 入力は TikTok Lite の公式短縮招待リンク(lite.tiktok.com/t/<code>)、または
 * 既に展開済みの招待LP URL(www.tiktok.com/ug/incentive/share/pro_scan_code?...)。
 * ワンクリックで AppStore/Play へ落ちる OneLink URL を返す。
 */
export async function buildOneClickInviteOneLink(raw: string): Promise<string> {
  const input = (raw || '').trim();
  if (!input) throw new Error('招待リンクが空です。');

  let lpUrl: string;
  if (isTikTokLiteShortInvite(input)) {
    lpUrl = await fetchLocation(input);
    if (!lpUrl.startsWith(LP_URL_PREFIX)) {
      throw new Error('短縮リンクの展開先が TikTok の招待LPではありませんでした。');
    }
  } else if (isTikTokLiteInviteLp(input)) {
    lpUrl = input;
  } else {
    throw new Error('TikTok Lite の公式短縮招待リンク(lite.tiktok.com/t/...)または招待LPのURLを入力してください。');
  }

  const params = extractLpParams(lpUrl);
  const inapp = buildInappLandingUrl(params);
  const scheme = buildAppScheme(inapp);
  return buildOneLink(scheme, params);
}
