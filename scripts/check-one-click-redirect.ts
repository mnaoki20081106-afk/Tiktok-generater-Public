import assert from 'node:assert/strict';
import {
  buildOneClickInviteOneLink,
  isTikTokLiteInviteLp,
  isTikTokLiteShortInvite,
} from '../lib/one-click-redirect.ts';

// --- 入力判定 ---
assert.equal(isTikTokLiteShortInvite('https://lite.tiktok.com/t/ZS95W6SwBYwNt-lt5jl/'), true);
assert.equal(isTikTokLiteShortInvite('https://lite.tiktok.com/t/ZS95W6SwBYwNt-lt5jl'), true);
assert.equal(isTikTokLiteShortInvite('https://www.tiktok.com/ug/incentive/share/pro_scan_code?x=1'), false);
assert.equal(isTikTokLiteShortInvite('https://example.com/'), false);
assert.equal(isTikTokLiteInviteLp('https://www.tiktok.com/ug/incentive/share/pro_scan_code?x=1'), true);
assert.equal(isTikTokLiteInviteLp('https://lite.tiktok.com/t/abc'), false);

// --- LP からワンクリック OneLink を組み立てる(ネットワーク無しで LP URL を直接渡す) ---
// share_page_data は `+` と `%2F` を含む Base64 相当の文字列(可読性のため短縮)。
const SPD = 'AAAA+BBBB/CCCCDDDD==';
const lp =
  'https://www.tiktok.com/ug/incentive/share/pro_scan_code' +
  '?aid=473824&share_app_id=473824' +
  '&gameplay=scan_code_support&enter_from=scan_code' +
  '&inc_pid=coin_referral_onelink_scan_code_support_mentor' +
  '&media_source=coin_referral_onelink_scan_code_support_mentor' +
  '&gd_label=click_wap_coin_scan_code_support_mentor' +
  '&share_time=1796934750452&share_region=JP' +
  '&share_page_data=' + encodeURIComponent(SPD) +
  '&_d=edk5230b65hafc';

const oneLink = await buildOneClickInviteOneLink(lp);
const olu = new URL(oneLink);

// --- OneLink 本体の骨格 ---
// path は pro_jp(/4P4E)を使う。pro_scan_code.dc6ed5f4.js の内部テーブルで
// pro_jp:"/4P4E"、pro_eu:"/EGgf"。以前 /EGgf を使っていたが、/EGgf は
// 内部で US限定の App Store ID(6741796873)にルーティングされるため、
// 日本の端末で「このAppは地域で使われていません」が出ていた。
assert.equal(olu.origin, 'https://snssdk473824.onelink.me', 'OneLink host is TikTok Pro(= TikTok Lite JP) AppsFlyer app ID');
assert.equal(olu.pathname, '/4P4E', 'OneLink path is 4P4E (pro_jp, JP coin invite)');
assert.equal(olu.searchParams.get('domain_source'), 'tiktok');
assert.equal(olu.searchParams.get('pid'), 'coin_referral_onelink_scan_code_support_mentor');
assert.equal(olu.searchParams.get('c'), 'UG_Referral_JP');
assert.equal(olu.searchParams.get('gd_label'), 'click_wap_coin_scan_code_support_mentor');
assert.equal(olu.searchParams.get('media_source'), 'coin_referral_onelink_scan_code_support_mentor');
assert.equal(olu.searchParams.get('is_retargeting'), 'true');
assert.equal(olu.searchParams.get('af_web_dp'), 'https://www.tiktok.com');
assert.equal(olu.searchParams.get('af_android_store_csl'), 't');

// --- JP ストア固定(AppsFlyer の IP geo で US/EU にルーティングされないように) ---
assert.equal(olu.searchParams.get('af_ios_url'), 'https://apps.apple.com/jp/app/id6447160980',
  'iOS は JP App Store の TikTok Lite(id6447160980)に固定する');
assert.equal(olu.searchParams.get('af_android_url'),
  'https://play.google.com/store/apps/details?id=com.ss.android.ugc.tiktok.lite',
  'Android は JP 版パッケージの Play Store に固定する');
assert.equal(olu.searchParams.get('af_force_deeplink'), 'true',
  'iOS Safari で既インストール時にアプリスキームを優先させる');

// --- af_dp に埋め込まれた app scheme ---
const scheme = olu.searchParams.get('af_dp')!;
assert.ok(scheme.startsWith('snssdk473824://webview?url='), 'af_dp holds snssdk473824 app scheme');

// scheme の中の url= は 1 段だけ URL エンコードされている。URLSearchParams で読み直す。
const schemeParams = new URLSearchParams(scheme.split('?')[1]);
const inapp = schemeParams.get('url')!;
assert.ok(inapp.startsWith('https://inapp.tiktokv.com/falcon/incentive_campaign/gold_coin.html'),
  'scheme url=... points at inapp gold_coin landing');

// --- inapp URL のクエリ(ここで share_page_data が元の + と / を保って戻っている) ---
const inappU = new URL(inapp);
assert.equal(inappU.searchParams.get('share_page_data'), SPD, 'share_page_data は 3 層エンコードを抜けても元の値に戻る(+ / を保つ)');
assert.equal(inappU.searchParams.get('inc_pid'), 'coin_referral_onelink_scan_code_support_mentor');
assert.equal(inappU.searchParams.get('enter_from'), 'scan_code');
assert.equal(inappU.searchParams.get('gameplay'), 'scan_code_support');
assert.equal(inappU.searchParams.get('share_app_id'), '473824');
assert.equal(inappU.searchParams.get('share_region'), 'JP');
assert.equal(inappU.searchParams.get('_d'), 'edk5230b65hafc');

// --- share_page_data が無い LP は拒否 ---
await assert.rejects(
  () => buildOneClickInviteOneLink('https://www.tiktok.com/ug/incentive/share/pro_scan_code?aid=473824'),
  /share_page_data/,
  'share_page_data が無ければエラー',
);

// --- TikTok Lite の招待系以外は拒否 ---
await assert.rejects(
  () => buildOneClickInviteOneLink('https://example.com/'),
  /TikTok Lite/,
  '関係ない URL は拒否',
);
await assert.rejects(
  () => buildOneClickInviteOneLink(''),
  /空/,
  '空入力は拒否',
);

// --- 短縮リンクはネットワーク fetch を試みるので、fetch をモックして通す ---
const originalFetch = globalThis.fetch;
try {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : (input as Request).url;
    if (url.startsWith('https://lite.tiktok.com/t/')) {
      return new Response(null, { status: 302, headers: { location: lp } });
    }
    throw new Error('unexpected fetch target: ' + url);
  }) as typeof fetch;

  const viaShort = await buildOneClickInviteOneLink('https://lite.tiktok.com/t/ZS95W6SwBYwNt-lt5lX/');
  assert.equal(viaShort, oneLink, '短縮経由でも LP から直接作ったのと同一の OneLink が出る');
} finally {
  globalThis.fetch = originalFetch;
}

console.log('✅ one-click invite OneLink builder checks passed');
