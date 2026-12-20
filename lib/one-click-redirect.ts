/**
 * TikTok 招待リンクの「ワンクリック化」専用の URL ビルダ。
 *
 * ## 対応する招待リンクの系統
 *
 * `pro_scan_code.dc6ed5f4.js` の内部テーブルより、本 LP(`pro_scan_code`)が
 * 発行しうる招待リンクには少なくとも次の変種がある:
 *
 *   pro_jp  : aid=473824 / scheme snssdk473824:   / OneLink /4P4E / applink /lite_redirect/
 *   pro_eu  : aid=473824 / scheme snssdk473824:   / OneLink /EGgf / applink /lite_redirect/
 *   t_only  : aid=1180   / scheme snssdkonly1180: / OneLink /BAuo / applink /t_only_redirect/
 *   m_only  : aid=1233   / scheme snssdkonly1233: / OneLink /bIdt / applink /m_only_redirect/
 *
 * 本モジュールが扱うのは日本向けの 2 系統。
 *
 *   - TikTok Lite(aid=473824、pro_jp)  : 入口 `https://lite.tiktok.com/t/<code>`
 *   - 本家 TikTok(aid=1180、t_only)    : 入口 `https://www.tiktok.com/d/2/<code>`
 *
 * どちらの入口も同一の招待 LP `www.tiktok.com/ug/incentive/share/pro_scan_code`
 * に展開され、クエリの `aid` / `share_app_id` で変種が決まる。
 *
 * ## 以前の誤り(Lite 版・修正済み)
 *
 * 以前は path に `/EGgf`(pro_eu)を使っていた。本家 LP のテンプレート JS も
 * サーバーの page_context.region に応じて /EGgf と /4P4E を切り替えており、
 * 日本以外の IP (Vercel edge は殆どの場合 US/SG) から LP を取ると region=US として
 * /EGgf が焼き込まれた LP が返ってくる。この /EGgf OneLink は内部テーブルで
 * **「US 向け App Store ID(6741796873)」** にルーティングされ、日本の端末が
 * 踏むと「このAppは地域で使われていません」になる。本モジュールはそもそも
 * LP を信じず、aid から決定論的に variant を選ぶ。
 *
 * ## ストア固定
 *
 * AppsFlyer の IP geo で US/MY などに飛ばされないよう、各変種の JP ストア URL を
 * `af_ios_url` / `af_android_url` で明示する。本家 TikTok の iOS ID(1235601864)は
 * 全世界共通だが、`af_ios_url` を JP 固定にすることで AppsFlyer のストア振り分けが
 * 介在する余地を消す。
 *
 * ## 招待者トラッキング
 *
 * `share_page_data` は af_dp 内の app scheme URL のクエリに差し込まれる。
 * OneLink → App Store / Play Store(Android は Play Install Referrer 経由)で
 * 跨いだ後、初回起動時に AppsFlyer SDK が同クリックの `af_dp` をアプリへ返し、
 * アプリがサーバーで `share_page_data` を検証して招待関係を確定する。
 * `wid` は LP サーバーが都度発行する値なのでこちらでは再現せず付けない
 * (`share_page_data` だけで照合は成立する)。
 */

// 招待 LP の URL prefix(両変種で共通)。
const LP_URL_PREFIX = 'https://www.tiktok.com/ug/incentive/share/pro_scan_code';

// 短縮入口の URL 形。
const LITE_SHORT_RE = /^https:\/\/lite\.tiktok\.com\/t\/[A-Za-z0-9_-]+\/?$/i;
const MAIN_SHORT_RE = /^https:\/\/(?:www\.)?tiktok\.com\/d\/2\/[A-Za-z0-9_-]+\/?$/i;

// pro_scan_code.dc6ed5f4.js の `ty.referral.inApp`。両変種共通。
const INAPP_HOST = 'inapp.tiktokv.com';

const IOS_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const FETCH_TIMEOUT_MS = 5000;

type VariantKey = 'lite_jp' | 'main_jp';

/**
 * aid ごとの招待リンク組み立てパラメータ。
 * 全て `pro_scan_code.dc6ed5f4.js` の内部テーブルから取った実測値。
 */
interface Variant {
  aid: string;
  /** app scheme のプロトコル(末尾の "://" を含まない)。 */
  schemeProtocol: string;
  /** scheme の landing、`webview` または `lynxview`。 */
  schemeHandler: string;
  /** scheme の `url=` に入る inapp 絶対 URL。 */
  inappLandingUrl: string;
  /** OneLink の host(aid 別)。 */
  onelinkHost: string;
  /** OneLink の path(/4P4E, /BAuo 等)。 */
  onelinkPath: string;
  /** AppsFlyer OneLink の campaign 名。 */
  campaign: string;
  /** iOS ストア URL(JP 固定)。 */
  iosStoreUrl: string;
  /** Android ストア URL(JP 版パッケージ固定)。 */
  androidStoreUrl: string;
  /**
   * Applink 中継 URL(tiktokv.com/<applinkPath>)のパス名。
   * pro_scan_code.dc6ed5f4.js の内部テーブルより:
   *   pro_jp (473824): "/lite_redirect/"
   *   t_only (1180)  : "/t_only_redirect/"
   * この中継は aid ごとに別のアプリが AASA で claim しているため、
   * Universal Link が **正しいアプリ側へしか** 発火しない。
   * `null` のとき、本モジュールは中継を使わず OneLink を直で返す。
   */
  applinkPathname: string | null;
}

const VARIANTS: Record<VariantKey, Variant> = {
  // TikTok Lite JP(aid=473824、pro_jp)
  lite_jp: {
    aid: '473824',
    schemeProtocol: 'snssdk473824',
    schemeHandler: 'webview',
    // `pro_scan_code.dc6ed5f4.js` の 473824 既定: /falcon/incentive_campaign/gold_coin.html
    inappLandingUrl: `https://${INAPP_HOST}/falcon/incentive_campaign/gold_coin.html`,
    onelinkHost: 'snssdk473824.onelink.me',
    onelinkPath: '/4P4E',
    campaign: 'UG_Referral_JP',
    iosStoreUrl: 'https://apps.apple.com/jp/app/id6447160980',
    androidStoreUrl:
      'https://play.google.com/store/apps/details?id=com.ss.android.ugc.tiktok.lite',
    // Lite は現在 OneLink 直指しで既に実機で招待成立確認済み。
    // 既存の経路を壊さないため、中継 null で OneLink を直で返す。
    // 必要なら将来 "/lite_redirect/" に差し替えて Universal Link 経路に寄せる。
    applinkPathname: null,
  },
  // 本家 TikTok JP(aid=1180、t_only)
  main_jp: {
    aid: '1180',
    schemeProtocol: 'snssdkonly1180',
    schemeHandler: 'webview',
    // `pro_scan_code.dc6ed5f4.js` の aid=1180 / gameplay=scan_code_support / region=jp は
    //   `https://inapp.tiktokv.com` + Eg(region) = `/falcon/incentive_campaign/task.html`
    inappLandingUrl: `https://${INAPP_HOST}/falcon/incentive_campaign/task.html`,
    onelinkHost: 'snssdk1180.onelink.me',
    onelinkPath: '/BAuo',
    campaign: 'UG_Referral_JP',
    // 本家 TikTok(iOS id1235601864) / Android com.ss.android.ugc.trill。
    // JP 版 App Store 掲載に固定して AppsFlyer の geo ルーティングを無効化する。
    iosStoreUrl: 'https://apps.apple.com/jp/app/id1235601864',
    androidStoreUrl:
      'https://play.google.com/store/apps/details?id=com.ss.android.ugc.trill',
    // `/t_only_redirect/*` は www.tiktokv.com の AASA で
    // `com.ss.iphone.ugc.Ame`(本家 TikTok 1180)のみが claim している。
    // OneLink を直で踏ませると AppsFlyer の web interstitial 側で
    // TikTok Lite(別アプリ)にフォールバックされることが確認されたため、
    // 本家 TikTok 招待は実 CTA と同じく `/t_only_redirect/` 中継経由にして、
    // 既インストール時は Universal Link で本家 TikTok にだけ発火させる。
    applinkPathname: '/t_only_redirect/',
  },
};

// Applink 中継の host。pro_scan_code.dc6ed5f4.js では region が JP/CN 系なら
// `www.tiktokv.com`、それ以外は `app-va.tiktokv.com`。本モジュールが扱うのは
// 両変種とも JP coin 招待なので www 固定で問題ない。
const APPLINK_HOST = 'www.tiktokv.com';

/** aid から variant を決める。将来 aid=1233/1340 等を追加する場合はここに足す。 */
function variantFromAid(aid: string | null | undefined): Variant | null {
  if (aid === '473824') return VARIANTS.lite_jp;
  if (aid === '1180') return VARIANTS.main_jp;
  return null;
}

/** 短縮入口 URL の host/path から variant の暫定推定(fetch 前の分岐用)。 */
function variantFromShortUrl(raw: string): Variant | null {
  if (LITE_SHORT_RE.test(raw)) return VARIANTS.lite_jp;
  if (MAIN_SHORT_RE.test(raw)) return VARIANTS.main_jp;
  return null;
}

// -----------------------------------------------------------------------------
// 入力判定(呼び出し側 UI からの型ガード)
// -----------------------------------------------------------------------------

/** TikTok Lite の公式短縮招待リンク(`lite.tiktok.com/t/...`)か。 */
export function isTikTokLiteShortInvite(raw: string): boolean {
  return LITE_SHORT_RE.test(raw.trim());
}

/** 本家 TikTok の公式短縮招待リンク(`www.tiktok.com/d/2/...`)か。 */
export function isTikTokMainShortInvite(raw: string): boolean {
  return MAIN_SHORT_RE.test(raw.trim());
}

/** いずれかの短縮招待リンクか。 */
export function isTikTokShortInvite(raw: string): boolean {
  const t = raw.trim();
  return LITE_SHORT_RE.test(t) || MAIN_SHORT_RE.test(t);
}

/** 展開済み招待 LP か(両変種で URL prefix は共通)。 */
export function isTikTokLiteInviteLp(raw: string): boolean {
  return raw.trim().startsWith(LP_URL_PREFIX);
}

/** いずれかの招待リンク(短縮 or LP)か。UI のガードで使う。 */
export function isTikTokInviteLink(raw: string): boolean {
  return isTikTokShortInvite(raw) || isTikTokLiteInviteLp(raw);
}

// -----------------------------------------------------------------------------
// fetch と LP パラメータ抽出
// -----------------------------------------------------------------------------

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

interface LpParams {
  variant: Variant;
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
}

/**
 * LP の URL 文字列から、ワンクリック OneLink の組み立てに必要なパラメータを
 * 素のクエリとして取り出す。URLSearchParams.get は `+` と `%2F` を 1 段デコードする。
 * build 側でもう一度 set する時に正しく 1 段エンコードされるので、
 * share_page_data の二重/三重エンコードは起きない。
 *
 * aid / share_app_id から variant を決める。一方しか無い場合はそれを採用。
 * variant が特定できない招待(aid=1233 や 1340)は現状サポート外として弾く。
 */
function extractLpParams(lpUrl: string): LpParams {
  const u = new URL(lpUrl);
  if (!u.toString().startsWith(LP_URL_PREFIX)) {
    throw new Error('展開先が TikTok の招待LPではありませんでした。');
  }
  const sharePageData = u.searchParams.get('share_page_data');
  if (!sharePageData) {
    throw new Error('招待LPのクエリに share_page_data が見つかりませんでした。');
  }
  const aid = u.searchParams.get('share_app_id') || u.searchParams.get('aid');
  const variant = variantFromAid(aid);
  if (!variant) {
    throw new Error(
      `対応していない aid の招待LPです: aid=${aid ?? 'null'}。対応aid: 473824 / 1180`,
    );
  }
  const incPid =
    u.searchParams.get('inc_pid') || 'coin_referral_onelink_scan_code_support_mentor';
  return {
    variant,
    sharePageData,
    incPid,
    gdLabel: u.searchParams.get('gd_label') || '',
    mediaSource: u.searchParams.get('media_source') || incPid,
    enterFrom: u.searchParams.get('enter_from') || 'scan_code',
    gameplay: u.searchParams.get('gameplay') || 'scan_code_support',
    shareAppId: aid || variant.aid,
    shareTime: u.searchParams.get('share_time') || '',
    shareRegion: u.searchParams.get('share_region') || '',
    d: u.searchParams.get('_d') || '',
    uCode: u.searchParams.get('u_code') || '',
  };
}

// -----------------------------------------------------------------------------
// scheme / OneLink ビルダ
// -----------------------------------------------------------------------------

/**
 * inapp URL を組み立てる。LP の中で JS が CTA に仕込むのと同じ形で、
 * share_page_data をこの URL のクエリに戻す。アプリ内 WebView はここに
 * 書いた全パラメータを受け取り、招待画面を描画する。
 */
function buildInappLandingUrl(p: LpParams): string {
  const u = new URL(p.variant.inappLandingUrl);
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

/** `<schemeProtocol>://<handler>?url=<inapp>` 形式の app scheme URL を組む。 */
function buildAppScheme(inappUrl: string, v: Variant): string {
  const params = new URLSearchParams({ url: inappUrl });
  return `${v.schemeProtocol}://${v.schemeHandler}?${params.toString()}`;
}

/**
 * AppsFlyer OneLink URL を組み立てる。
 *
 * 3 層構成:
 *   OneLink URL            ← af_dp に scheme、af_ios/android_url に JP ストアを固定
 *     └ <schemeProtocol>://webview?url=<inapp>
 *           └ inapp URL に share_page_data / u_code 等
 */
function buildOneLink(scheme: string, p: LpParams): string {
  const v = p.variant;
  const u = new URL(`https://${v.onelinkHost}${v.onelinkPath}`);
  u.searchParams.set('domain_source', 'tiktok');
  u.searchParams.set('af_dp', scheme);
  u.searchParams.set('pid', p.incPid);
  // JP の coin 招待は両変種で `UG_Referral_JP` 固定。share_region が明示的に
  // 非 JP でも、本モジュールが扱うのは JP 向け招待(aid=473824 / 1180)のみ。
  u.searchParams.set('c', v.campaign);
  if (p.gdLabel) u.searchParams.set('gd_label', p.gdLabel);
  if (p.mediaSource) u.searchParams.set('media_source', p.mediaSource);
  u.searchParams.set('is_retargeting', 'true');
  u.searchParams.set('af_web_dp', 'https://www.tiktok.com');
  u.searchParams.set('af_android_store_csl', 't');

  // ストアを JP に固定する(AppsFlyer の IP geo で US/MY/EU に飛ばされないように)。
  u.searchParams.set('af_ios_url', v.iosStoreUrl);
  u.searchParams.set('af_android_url', v.androidStoreUrl);

  // 既インストールの iOS Safari で app scheme fallback を有効化する。
  u.searchParams.set('af_force_deeplink', 'true');

  return u.toString();
}

// -----------------------------------------------------------------------------
// エントリポイント
// -----------------------------------------------------------------------------

/**
 * 入力は次のいずれか:
 *   - TikTok Lite 公式短縮招待リンク(`lite.tiktok.com/t/<code>`)
 *   - 本家 TikTok 公式短縮招待リンク(`www.tiktok.com/d/2/<code>`)
 *   - 既に展開済みの招待 LP URL(`www.tiktok.com/ug/incentive/share/pro_scan_code?...`)
 *
 * ワンクリックで AppStore / Play へ落ちる OneLink URL を返す。
 */
export async function buildOneClickInviteOneLink(raw: string): Promise<string> {
  const input = (raw || '').trim();
  if (!input) throw new Error('招待リンクが空です。');

  let lpUrl: string;
  if (variantFromShortUrl(input)) {
    lpUrl = await fetchLocation(input);
    if (!lpUrl.startsWith(LP_URL_PREFIX)) {
      throw new Error('短縮リンクの展開先が TikTok の招待LPではありませんでした。');
    }
  } else if (isTikTokLiteInviteLp(input)) {
    lpUrl = input;
  } else {
    throw new Error(
      'TikTok 公式の招待リンク(lite.tiktok.com/t/... / www.tiktok.com/d/2/... / 招待LP URL)を入力してください。',
    );
  }

  const params = extractLpParams(lpUrl);
  const inapp = buildInappLandingUrl(params);
  const scheme = buildAppScheme(inapp, params.variant);
  const oneLink = buildOneLink(scheme, params);

  // Applink 中継があればそこで包む(本家 TikTok の `/t_only_redirect/` 等)。
  // 中継の AASA は aid 専用アプリだけが claim しているので、既インストール時に
  // Universal Link でピンポイントに正しいアプリへ飛ばせる。
  const applink = params.variant.applinkPathname;
  if (applink) {
    return buildApplinkRelayUrl(applink, scheme, oneLink);
  }
  return oneLink;
}

/**
 * pro_scan_code.dc6ed5f4.js の `Rg` 関数が吐くのと同じ形式の中継 URL を組む:
 *
 *   https://www.tiktokv.com/<applinkPath>?redirect_url=<scheme>&dl=<OneLink>&decode_once=1
 *
 * - `redirect_url`: 1 段 URL エンコードされた app scheme。Universal Link で
 *   アプリに渡り、`decode_once=1` で アプリ側が 1 回だけ decode して開く。
 * - `dl`: OneLink URL(af_dp は入れたまま)。ブラウザで開いた時のサーバー 302 先。
 * - `decode_once=1`: redirect_url を server/app が 1 回だけデコードする合図。
 */
function buildApplinkRelayUrl(
  applinkPathname: string,
  scheme: string,
  oneLinkUrl: string,
): string {
  const relayBase = `https://${APPLINK_HOST}${applinkPathname}`;
  // 手で組む。URLSearchParams.set は内部で再度エンコードするため、
  // scheme に含まれる `:` や `/` が二重エンコードされる懸念は無い(URL仕様どおり)。
  const params = new URLSearchParams();
  params.set('redirect_url', scheme);
  params.set('dl', oneLinkUrl);
  params.set('decode_once', '1');
  return `${relayBase}?${params.toString()}`;
}
