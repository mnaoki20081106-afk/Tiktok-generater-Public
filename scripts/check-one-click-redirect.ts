import assert from 'node:assert/strict';
import {
  buildOneClickInviteOneLink,
  isTikTokInviteLink,
  isTikTokLiteInviteLp,
  isTikTokLiteShortInvite,
  isTikTokMainShortInvite,
  isTikTokShortInvite,
} from '../lib/one-click-redirect.ts';

// --- 入力判定 ---
assert.equal(isTikTokLiteShortInvite('https://lite.tiktok.com/t/ZS95W6SwBYwNt-lt5jl/'), true);
assert.equal(isTikTokLiteShortInvite('https://lite.tiktok.com/t/ZS95W6SwBYwNt-lt5jl'), true);
assert.equal(isTikTokLiteShortInvite('https://www.tiktok.com/d/2/ZS9aCnVgBK8bo-hnCjm/'), false);
assert.equal(isTikTokMainShortInvite('https://www.tiktok.com/d/2/ZS9aCnVgBK8bo-hnCjm/'), true);
assert.equal(isTikTokMainShortInvite('https://www.tiktok.com/d/2/ZS9aCnVgBK8bo-hnCjm'), true);
assert.equal(isTikTokMainShortInvite('https://tiktok.com/d/2/ZS9aCnVgBK8bo-hnCjm/'), true);
assert.equal(isTikTokMainShortInvite('https://www.tiktok.com/d/1/XYZ/'), false, 'aid=1233系(/d/1)は未対応');
assert.equal(isTikTokMainShortInvite('https://www.tiktok.com/d/6/XYZ/'), false, 'Lite系(/d/6)は未対応');
assert.equal(isTikTokMainShortInvite('https://lite.tiktok.com/t/abc'), false);
assert.equal(isTikTokShortInvite('https://lite.tiktok.com/t/abc'), true);
assert.equal(isTikTokShortInvite('https://www.tiktok.com/d/2/abc'), true);
assert.equal(isTikTokShortInvite('https://example.com/'), false);
assert.equal(isTikTokLiteInviteLp('https://www.tiktok.com/ug/incentive/share/pro_scan_code?x=1'), true);
assert.equal(isTikTokLiteInviteLp('https://lite.tiktok.com/t/abc'), false);
assert.equal(isTikTokInviteLink('https://lite.tiktok.com/t/abc'), true);
assert.equal(isTikTokInviteLink('https://www.tiktok.com/d/2/abc'), true);
assert.equal(
  isTikTokInviteLink('https://www.tiktok.com/ug/incentive/share/pro_scan_code?aid=1180'),
  true,
);
assert.equal(isTikTokInviteLink('https://example.com/'), false);

// --- 共通: share_page_data は `+` と `/` を含む Base64 相当 ---
const SPD = 'AAAA+BBBB/CCCCDDDD==';

// =============================================================================
// Lite 変種(aid=473824)
// =============================================================================

const liteLp =
  'https://www.tiktok.com/ug/incentive/share/pro_scan_code' +
  '?aid=473824&share_app_id=473824' +
  '&gameplay=scan_code_support&enter_from=scan_code' +
  '&inc_pid=coin_referral_onelink_scan_code_support_mentor' +
  '&media_source=coin_referral_onelink_scan_code_support_mentor' +
  '&gd_label=click_wap_coin_scan_code_support_mentor' +
  '&share_time=1796934750452&share_region=JP' +
  '&share_page_data=' + encodeURIComponent(SPD) +
  '&_d=edk5230b65hafc';

const liteOneLink = await buildOneClickInviteOneLink(liteLp);
const liteOlu = new URL(liteOneLink);

// --- OneLink 本体 ---
// pro_scan_code.dc6ed5f4.js の内部テーブルで pro_jp:"/4P4E"、pro_eu:"/EGgf"。
// pro_eu は US 限定 App Store ID にルーティングされ日本端末で「地域で使われていません」
// になるため、pro_jp(/4P4E)を固定で使う。
assert.equal(liteOlu.origin, 'https://snssdk473824.onelink.me', 'Lite: AppsFlyer OneLink host');
assert.equal(liteOlu.pathname, '/4P4E', 'Lite: pro_jp path');
assert.equal(liteOlu.searchParams.get('domain_source'), 'tiktok');
assert.equal(liteOlu.searchParams.get('pid'), 'coin_referral_onelink_scan_code_support_mentor');
assert.equal(liteOlu.searchParams.get('c'), 'UG_Referral_JP');
assert.equal(liteOlu.searchParams.get('gd_label'), 'click_wap_coin_scan_code_support_mentor');
assert.equal(liteOlu.searchParams.get('media_source'), 'coin_referral_onelink_scan_code_support_mentor');
assert.equal(liteOlu.searchParams.get('is_retargeting'), 'true');
assert.equal(liteOlu.searchParams.get('af_web_dp'), 'https://www.tiktok.com');
assert.equal(liteOlu.searchParams.get('af_android_store_csl'), 't');

// --- JP ストア固定 ---
assert.equal(
  liteOlu.searchParams.get('af_ios_url'),
  'https://apps.apple.com/jp/app/id6447160980',
  'Lite: iOS は JP App Store の TikTok Lite(id6447160980)に固定',
);
assert.equal(
  liteOlu.searchParams.get('af_android_url'),
  'https://play.google.com/store/apps/details?id=com.ss.android.ugc.tiktok.lite',
  'Lite: Android は JP 版パッケージの Play Store に固定',
);
assert.equal(liteOlu.searchParams.get('af_force_deeplink'), 'true');

// --- af_dp の中 ---
const liteScheme = liteOlu.searchParams.get('af_dp')!;
assert.ok(liteScheme.startsWith('snssdk473824://webview?url='), 'Lite: scheme is snssdk473824');
const liteInapp = new URLSearchParams(liteScheme.split('?')[1]).get('url')!;
assert.ok(
  liteInapp.startsWith('https://inapp.tiktokv.com/falcon/incentive_campaign/gold_coin.html'),
  'Lite: inapp は gold_coin.html',
);
const liteInappU = new URL(liteInapp);
assert.equal(liteInappU.searchParams.get('share_page_data'), SPD, 'Lite: 3層エンコードを抜けても元の値');
assert.equal(liteInappU.searchParams.get('inc_pid'), 'coin_referral_onelink_scan_code_support_mentor');
assert.equal(liteInappU.searchParams.get('share_app_id'), '473824');
assert.equal(liteInappU.searchParams.get('share_region'), 'JP');
assert.equal(liteInappU.searchParams.get('_d'), 'edk5230b65hafc');

// =============================================================================
// 本家 TikTok 変種(aid=1180)
// =============================================================================

const mainLp =
  'https://www.tiktok.com/ug/incentive/share/pro_scan_code' +
  '?aid=1180&share_app_id=1180' +
  '&gameplay=scan_code_support&enter_from=scan_code' +
  '&inc_pid=coin_referral_onelink_scan_code_support_mentor' +
  '&media_source=coin_referral_onelink_scan_code_support_mentor' +
  '&gd_label=click_wap_coin_scan_code_support_mentor' +
  '&share_time=1797784506873&share_region=JP' +
  '&share_page_data=' + encodeURIComponent(SPD) +
  '&_d=edk5230b65hafc';

const mainRelayUrl = await buildOneClickInviteOneLink(mainLp);
const mainRelay = new URL(mainRelayUrl);

// --- 本家の返り値は t_only_redirect 中継(本家 TikTok の AASA のみ claim)---
// 直 OneLink(snssdk1180.onelink.me/BAuo)を踏ませると AppsFlyer web interstitial で
// 別アプリ(TikTok Lite)に飛ばされるため、実 CTA と同じく中継経由に戻す。
assert.equal(
  mainRelay.origin,
  'https://www.tiktokv.com',
  '本家: 返り値は tiktokv.com の中継 URL',
);
assert.equal(
  mainRelay.pathname,
  '/t_only_redirect/',
  '本家: pro_scan_code.dc6ed5f4.js の t_only.applinkPathname と一致',
);
assert.equal(mainRelay.searchParams.get('decode_once'), '1', '本家: decode_once=1 が付く');

// --- 中継の redirect_url(scheme) ---
const mainScheme = mainRelay.searchParams.get('redirect_url')!;
assert.ok(mainScheme.startsWith('snssdkonly1180://webview?url='), '本家: scheme は snssdkonly1180');
const mainInapp = new URLSearchParams(mainScheme.split('?')[1]).get('url')!;
assert.ok(
  mainInapp.startsWith('https://inapp.tiktokv.com/falcon/incentive_campaign/task.html'),
  '本家: inapp は task.html(region=jp の aid=1180 用)',
);
const mainInappU = new URL(mainInapp);
assert.equal(mainInappU.searchParams.get('share_page_data'), SPD, '本家: share_page_data 原型保持');
assert.equal(mainInappU.searchParams.get('share_app_id'), '1180');
assert.equal(mainInappU.searchParams.get('share_region'), 'JP');
assert.equal(mainInappU.searchParams.get('gameplay'), 'scan_code_support');
assert.equal(mainInappU.searchParams.get('enter_from'), 'scan_code');

// --- 中継の dl(アプリ未インストール時に server が 302 する先)---
const mainOneLink = mainRelay.searchParams.get('dl')!;
const mainOlu = new URL(mainOneLink);
assert.equal(mainOlu.origin, 'https://snssdk1180.onelink.me', '本家: 中継の dl は t_only OneLink host');
assert.equal(mainOlu.pathname, '/BAuo', '本家: 中継の dl は /BAuo');
assert.equal(mainOlu.searchParams.get('c'), 'UG_Referral_JP');
assert.equal(mainOlu.searchParams.get('af_force_deeplink'), 'true');
assert.equal(
  mainOlu.searchParams.get('af_ios_url'),
  'https://apps.apple.com/jp/app/id1235601864',
  '本家: iOS は JP App Store の TikTok(id1235601864)に固定',
);
assert.equal(
  mainOlu.searchParams.get('af_android_url'),
  'https://play.google.com/store/apps/details?id=com.ss.android.ugc.trill',
  '本家: Android は com.ss.android.ugc.trill に固定',
);
// 中継経由でも OneLink の af_dp は scheme を保持(Rg の useShortDl=false 相当)
const mainOneLinkAfDp = mainOlu.searchParams.get('af_dp');
assert.ok(
  mainOneLinkAfDp && mainOneLinkAfDp.startsWith('snssdkonly1180://webview?url='),
  '本家: 中継の dl の af_dp は redirect_url と同じ scheme',
);

// --- Lite と本家は返り値の型自体が別 ---
assert.equal(liteOlu.origin, 'https://snssdk473824.onelink.me', 'Lite は OneLink を直で返す(既存挙動)');
assert.notEqual(liteOlu.origin, mainRelay.origin, 'Lite は OneLink 直、本家は tiktokv.com 中継');

// =============================================================================
// エラー系
// =============================================================================

// share_page_data が無い LP は拒否
await assert.rejects(
  () => buildOneClickInviteOneLink('https://www.tiktok.com/ug/incentive/share/pro_scan_code?aid=473824'),
  /share_page_data/,
  'share_page_data が無ければエラー',
);

// 未対応 aid(1233 等)は拒否
await assert.rejects(
  () =>
    buildOneClickInviteOneLink(
      'https://www.tiktok.com/ug/incentive/share/pro_scan_code?aid=1233&share_app_id=1233&share_page_data=' +
        encodeURIComponent(SPD),
    ),
  /対応していない aid/,
  'aid=1233 は未対応として明確に拒否',
);

// 関係ない URL
await assert.rejects(
  () => buildOneClickInviteOneLink('https://example.com/'),
  /TikTok/,
  '関係ない URL は拒否',
);
await assert.rejects(() => buildOneClickInviteOneLink(''), /空/, '空入力は拒否');

// =============================================================================
// 短縮リンクの fetch 展開(両変種)
// =============================================================================

const originalFetch = globalThis.fetch;
try {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : (input as Request).url;
    if (url.startsWith('https://lite.tiktok.com/t/')) {
      return new Response(null, { status: 302, headers: { location: liteLp } });
    }
    if (url.startsWith('https://www.tiktok.com/d/2/')) {
      return new Response(null, { status: 302, headers: { location: mainLp } });
    }
    throw new Error('unexpected fetch target: ' + url);
  }) as typeof fetch;

  const viaLiteShort = await buildOneClickInviteOneLink('https://lite.tiktok.com/t/ZS95W6SwBYwNt-lt5lX/');
  assert.equal(viaLiteShort, liteOneLink, 'Lite 短縮経由でも LP 直指定と同一の OneLink');

  const viaMainShort = await buildOneClickInviteOneLink('https://www.tiktok.com/d/2/ZS9aCnVgBK8bo-hnCjm/');
  assert.equal(viaMainShort, mainRelayUrl, '本家 短縮経由でも LP 直指定と同一の中継 URL');
} finally {
  globalThis.fetch = originalFetch;
}

console.log('✅ one-click invite OneLink builder checks passed (lite_jp + main_jp)');
