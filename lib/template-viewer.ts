import { previewEditorHtml } from './template-preview-editor.ts';
import { TEMPLATE_LAYOUTS } from './template-layouts.ts';
import { REDIRECT_SCRIPT } from './site-clone-redirect.generated.ts';
import { scrollRedirectScript } from './scroll-redirect.ts';

export type TemplateMode = 'link-card' | 'news' | 'instagram' | 'instagram-live' | 'live' | 'x' | 'tiktok' | 'youtube' | 'file';
export type TemplateRow = {
  title?: string; name?: string; image?: string; url?: string; draftImageKey?: string;
  channel?: string; channelAvatar?: string; viewCount?: string; ago?: string; duration?: string;
};
export type TemplateOptions = {
  heading?: string; publisher?: string; body?: string; headline?: string; cta?: string;
  channel?: string; handle?: string; duration?: string; ago?: string; teaser?: string;
  notice?: string; badge?: string; comments?: string; videoUrl?: string; accent?: string;
  youtubeInputMode?: 'auto' | 'detail'; youtubeAutoCount?: number;
  play?: boolean; loop?: boolean; tapAll?: boolean; rows?: TemplateRow[];
  showDialog?: boolean; dialogText?: string;
  // 「リンクカード」モードの「サイトをコピー」機能専用: 参考サイトのHTML/CSSを
  // 取り込んだ複製。lib/site-clone.ts でスクリプト除去・相対URLの絶対化まで
  // 済ませたHTML断片。設定されている間は通常のリンクカード(白い遷移ページ/
  // ダイアログ)ではなくこちらを描画する。
  siteCloneUrl?: string; siteCloneHeadExtra?: string; siteCloneBodyHtml?: string; siteCloneTitle?: string;
  // 元サイトの <html>/<body> のclass等(ダークモード/テーマ切り替えなど)。
  // body.innerHTMLだけでは複製されないCSSセレクタのマッチを再現するために使う。
  siteCloneHtmlAttrs?: string; siteCloneBodyAttrs?: string;
  // 「ファイル共有風」モード専用: gofile.ioの共有コード。設定されている間、本番
  // ページ(app/[slug]/route.ts)はアクセスのたびにgofile.ioの実データをライブ取得し、
  // 本家と同じ見た目(lib/gofile/配下)で描画する(lib/gofile/render.ts)。
  // タイトル/件数はエディターでの確認表示にだけ使う(本番の表示内容はライブ取得優先)。
  gofileCode?: string; gofileTitle?: string; gofileItemCount?: number;
};
export type TemplateSettings = Partial<Record<TemplateMode, TemplateOptions>>;
export const LINK_CARD_DEFAULT_DIALOG = '"Tiktok" で開きますか？';
export const LINK_CARD_DIALOG_MAXLEN = 200;
export type TemplateData = {
  templateMode: TemplateMode; title: string; tiktokUrl: string; slug: string; username: string;
  description: string; likeCount: string; commentCount: string; shareCount: string;
  avatarUrl: string; backgroundUrl: string; ogpImageUrl: string; origin: string;
  templateSettings?: TemplateSettings;
  ogpCardType?: 'large' | 'small';
  ogpCardDomain?: string;
};

export const TEMPLATE_FIELDS: Partial<Record<TemplateMode, { key: keyof TemplateOptions; label: string; multiline?: boolean; placeholder?: string }[]>> = {
  news: [{ key: 'heading', label: '記事の見出し' }, { key: 'publisher', label: '媒体名' }, { key: 'body', label: '本文', multiline: true }, { key: 'duration', label: '動画の長さ', placeholder: '1:35' }, { key: 'badge', label: 'バッジ（空欄で非表示）' }],
  instagram: [{ key: 'heading', label: 'アカウント名' }, { key: 'headline', label: '見出し文', multiline: true }],
  'instagram-live': [{ key: 'heading', label: 'アカウント名' }, { key: 'notice', label: 'おしらせの文', multiline: true }, { key: 'comments', label: '流れるコメント（1行に1つ）', multiline: true }],
  live: [{ key: 'heading', label: '配信者名' }, { key: 'accent', label: 'アクセントカラー', placeholder: '#ff4f9a' }, { key: 'comments', label: '流れるコメント（1行に1つ）', multiline: true }],
  x: [{ key: 'heading', label: '表示名' }, { key: 'handle', label: 'ユーザー名（@）' }, { key: 'body', label: '投稿文', multiline: true }],
  youtube: [{ key: 'heading', label: '動画のタイトル' }, { key: 'channel', label: 'チャンネル名' }, { key: 'handle', label: 'ハンドル（@）' }, { key: 'duration', label: '動画の長さ', placeholder: '8:24' }, { key: 'ago', label: '投稿からの経過', placeholder: '3 日前' }, { key: 'teaser', label: '先頭のコメント' }],
  file: [{ key: 'heading', label: 'フォルダ名' }],
};
export function defaultTemplateOptions(mode: TemplateMode, d: Pick<TemplateData, 'title' | 'username' | 'description'>): TemplateOptions {
  const account = d.username || 'your_account';
  const ctas: Record<string, string> = { news: '記事全文を読む', instagram: 'Instagramを開く', 'instagram-live': '参加をリクエスト', live: 'フォローする', x: '開く', youtube: 'チャンネル登録', file: '' };
  return {
    heading: ['instagram', 'instagram-live', 'live', 'x'].includes(mode) ? account : d.title,
    publisher: '', body: d.description, headline: d.description || `${account}のストーリーズが消える前にチェックしよう`,
    cta: ctas[mode] ?? '', channel: account, handle: account, duration: mode === 'youtube' ? '8:24' : '1:35',
    ago: '3 日前', teaser: '', notice: `${account}のライブ動画への参加リクエストを送信できます。`,
    comments: mode === 'live' ? 'こんばんは〜\n初見です！\n待ってた' : 'きたー！\nまってました\n今日も見てます',
    play: mode !== 'instagram', loop: true, tapAll: true, badge: '',
    youtubeInputMode: mode === 'youtube' ? 'auto' : undefined,
    youtubeAutoCount: mode === 'youtube' ? 3 : undefined,
    rows: mode === 'file' ? ['IMG_4821.JPG', 'IMG_4822.JPG', 'IMG_4823.JPG', 'IMG_4824.JPG'].map(name => ({ name }))
      : mode === 'youtube' ? ['【保存版】これだけは知っておきたい基本', 'やってはいけない3つのこと', '初心者がつまずくポイントまとめ'].map(title => ({ title })) : [],
  };
}
function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
// URLs appear in both HTML attributes and quoted CSS url(). Restrict schemes and
// encode syntax characters before HTML escaping. blob: is allowed only in the editor.
function safeUrl(value: unknown, preview = false): string {
  const raw = String(value ?? '');
  if (preview && /^data:image\/(?:png|jpeg|webp|gif);base64,[a-z\d+/=]+$/i.test(raw)) return raw;
  try {
    const url = new URL(raw);
    if (!['https:', 'http:', ...(preview ? ['blob:'] : [])].includes(url.protocol)) return '';
    return url.href.replace(/[\s'"<>\\(){}]/g, c => encodeURIComponent(c).replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29'));
  } catch { return ''; }
}
function fill(template: string, values: Record<string, string>): string {
  // A single pass ensures user text containing {{tokens}} is never interpreted.
  return template.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => values[key] ?? '');
}

/* 本家 `t_only_redirect` / Lite `lite_redirect` URL から、内側のアプリスキーム URL を取り出す。
   スキーム URL は `?redirect_url=` に入っていて、`snssdk*://roma_redirect/?...share_page_data=...`
   の形。招待トークン(share_page_data)が scheme の payload として直接乗っているため、
   X / Instagram / Line などの in-app WebView(Universal Link を発火させない WKWebView)で
   タップ時に `location.href = scheme` すれば、OS がスキームを横取りしてアプリへ直渡し。
   AppsFlyer の Web 経由を迂回するので、招待関係が途中で失われない。
   取り出せない(そもそも UL 中継 URL でない)ときは null を返して、呼び出し側は
   従来通り元 URL を 1 段で叩く。 */
function extractAppSchemeFromLaunchUrl(url: string): string | null {
  try {
    const u = new URL(url);
    if (!/^(www|app-va)\.tiktokv\.com$/i.test(u.hostname)) return null;
    if (!/^\/(t_only|lite)_redirect\/?$/i.test(u.pathname)) return null;
    const scheme = u.searchParams.get('redirect_url');
    if (!scheme) return null;
    if (!/^snssdk(only)?\d+:\/\//i.test(scheme)) return null;
    return scheme;
  } catch {
    return null;
  }
}

function renderLinkCardViewerHtml(d: TemplateData, preview: boolean): string {
  const destination = safeUrl(d.tiktokUrl) || '#';
  const hrefJson = JSON.stringify(destination).replace(/</g, '\\u003c');
  /* 招待の UL 中継 URL(本家 t_only_redirect / Lite lite_redirect)なら、
     アプリ内 WebView 用にカスタムスキームを取り出して primary 遷移先にする。
     未インストール環境では 1.5 秒後に元の UL 中継 URL(= AppsFlyer OneLink へ
     サーバー 302 するもの)へフォールバックして、ストア経由でインストール後に
     AppsFlyer SDK がトークンを拾う。pagehide / visibilitychange でタイマを
     止めるので、アプリが起動して X へ戻った瞬間に誤発火しない。 */
  const appScheme = extractAppSchemeFromLaunchUrl(destination);
  const schemeJson = JSON.stringify(appScheme).replace(/</g, '\\u003c');
  const opts = d.templateSettings?.['link-card'] ?? {};
  const showDialog = opts.showDialog === true;
  const dialogRaw = typeof opts.dialogText === 'string' ? opts.dialogText.trim() : '';
  const dialogText = dialogRaw ? dialogRaw.slice(0, LINK_CARD_DIALOG_MAXLEN) : LINK_CARD_DEFAULT_DIALOG;
  const dialogHtml = esc(dialogText);
  const slugJson = JSON.stringify(d.slug).replace(/</g, '\\u003c');
  const tracking = preview ? '' : `<script>(function(){
    var s=document.createElement('script');s.src='/fp.js';s.async=true;
    s.onload=function(){if(!window.FingerprintJS)return;window.FingerprintJS.load().then(function(a){return a.get()}).then(function(r){return fetch('/api/visit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({slug:${slugJson},fp:r.visitorId})})}).then(function(r){return r&&r.ok?r.json():null}).then(function(d){if(!d||!d.href)return;try{var u=new URL(d.href);if(!/^https?:$/.test(u.protocol))return;window.__linkCardHref=u.href}catch(e){}}).catch(function(){})};document.head.appendChild(s);
  })();</script>`;
  const body = showDialog
    ? `<main class="lc-live" id="lc-live"><div class="lc-dialog" role="dialog" aria-modal="true"><p class="lc-msg">${dialogHtml}</p><div class="lc-actions"><button type="button" class="lc-btn lc-cancel" id="lc-cancel">キャンセル</button><button type="button" class="lc-btn lc-ok" id="lc-ok">開く</button></div></div></main>`
    : `<main class="lc-live" id="lc-live"></main>`;
  /* タップ時の遷移ロジック:
     1) サプライズ抽選(__linkCardHref)が当たったときは、何より先にそれを踏む
        (当たりの URL はスキームと無関係なので、タップ 1 段で遷移)。
     2) スキーム URL があるなら、まずそれを叩いてアプリを直起動させる。
        アプリ未インストール時は何も起きず、1.5 秒後の setTimeout で
        OneLink 中継(= 元の href)へフォールバックしてストアへ流す。
        アプリが起動して bfcache で戻ってきたときの誤発火を避けるため、
        pagehide / visibilitychange でタイマを止める。
     3) スキームが無いなら、従来通り元 URL を 1 段で叩く。 */
  const liveScript = preview ? '' : (showDialog
    ? `<script>(function(){
    var href=${hrefJson},scheme=${schemeJson};
    var tapped=false;
    function go(){if(!tapped){tapped=true;try{var b=JSON.stringify({slug:${slugJson}});if(!(navigator.sendBeacon&&navigator.sendBeacon('/api/visit-tap',b)))fetch('/api/visit-tap',{method:'POST',body:b,keepalive:true}).catch(function(){})}catch(e){}}var win=window.__linkCardHref;if(win){try{window.location.href=win}catch(e){}return;}if(scheme){try{window.location.href=scheme}catch(e){}var timer=setTimeout(function(){try{window.location.href=href}catch(e){}},1500);function cancel(){clearTimeout(timer);}window.addEventListener('pagehide',cancel,{once:true});document.addEventListener('visibilitychange',function(){if(document.hidden)cancel();});return;}try{window.location.href=href}catch(e){}}
    var ok=document.getElementById('lc-ok'),cancel=document.getElementById('lc-cancel'),live=document.getElementById('lc-live');
    if(ok)ok.addEventListener('click',function(e){e.stopPropagation();go();});
    if(cancel)cancel.addEventListener('click',function(e){e.stopPropagation();go();});
  })();</script>`
    : `<script>(function(){
    var href=${hrefJson},scheme=${schemeJson};
    var tapped=false;
    function go(){if(!tapped){tapped=true;try{var b=JSON.stringify({slug:${slugJson}});if(!(navigator.sendBeacon&&navigator.sendBeacon('/api/visit-tap',b)))fetch('/api/visit-tap',{method:'POST',body:b,keepalive:true}).catch(function(){})}catch(e){}}var win=window.__linkCardHref;if(win){try{window.location.href=win}catch(e){}return;}if(scheme){try{window.location.href=scheme}catch(e){}var timer=setTimeout(function(){try{window.location.href=href}catch(e){}},1500);function cancel(){clearTimeout(timer);}window.addEventListener('pagehide',cancel,{once:true});document.addEventListener('visibilitychange',function(){if(document.hidden)cancel();});return;}try{window.location.href=href}catch(e){}}
    document.addEventListener('click',go);
  })();</script>`);
  const twitterCard = d.ogpCardType === 'small' ? 'summary' : 'summary_large_image';
  // gofile.pl と同じ構造にする: og:url は自分のドメインのまま、twitter:domain は出さず、
  // og:site_name にブランド名 (ユーザが「ブランド名」欄で入力した文字列) を入れる。
  // X のカードはそれでブランドとして認識する。
  const brand = (d.ogpCardDomain || '').trim();
  const ogSiteName = brand ? `<meta property="og:site_name" content="${esc(brand)}">` : '';
  const ogUrlEsc = esc(safeUrl(`${d.origin}/${d.slug}`));
  const canonical = `<link rel="canonical" href="${ogUrlEsc}">`;
  const styles = showDialog
    // iOS 26 のシステムアラートを実機スクショ (393pt 幅, @3x) から実測して再現:
    // 左右余白 20pt / 角丸 19pt / 区切り線なし / 本文は左寄せ 17pt /
    // ボタンは右寄せのテキストのみ (開く だけ semibold) / 背景 #F2F2F6・#1C1C1E。
    ? `*{box-sizing:border-box}
html,body{margin:0;min-height:100%}
body{min-height:100dvh;background:#fff;color:#000;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text','Hiragino Sans','Hiragino Kaku Gothic ProN','Noto Sans JP',sans-serif;-webkit-font-smoothing:antialiased;-webkit-text-size-adjust:100%}
.lc-live{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:0 20px 6vh;background:rgba(0,0,0,.4)}
.lc-dialog{width:100%;max-width:353px;background:#f2f2f6;border-radius:19px;box-shadow:0 0 0 .5px rgba(0,0,0,.08),0 10px 36px rgba(0,0,0,.2);padding:15px 0 7px}
.lc-msg{margin:0;padding:0 21px;font-size:17px;line-height:22px;font-weight:400;letter-spacing:-.2px;text-align:left;color:#000;white-space:pre-wrap;word-break:break-word}
.lc-actions{display:flex;justify-content:flex-end;gap:20px;margin-top:15px;padding:0 20px}
.lc-btn{appearance:none;-webkit-appearance:none;background:transparent;border:0;margin:0;padding:8px 0;color:#3b86f6;font:400 17px/22px -apple-system,BlinkMacSystemFont,'SF Pro Text','Hiragino Sans','Hiragino Kaku Gothic ProN','Noto Sans JP',sans-serif;letter-spacing:-.2px;cursor:pointer;-webkit-tap-highlight-color:transparent}
.lc-btn:active{opacity:.5}
.lc-ok{font-weight:600}
@media (prefers-color-scheme:dark){
body{background:#000;color:#fff}
.lc-dialog{background:#1c1c1e;box-shadow:0 0 0 .5px rgba(255,255,255,.3),0 10px 36px rgba(0,0,0,.5)}
.lc-msg{color:#fff}
.lc-btn{color:#5a91f7}
}`
    : `html,body{margin:0;min-height:100%}body{min-height:100dvh;background:#fff;cursor:pointer}.lc-live{position:fixed;inset:0}`;
  return `<!DOCTYPE html><html lang="ja"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="referrer" content="no-referrer"><title>${esc(d.title)}</title>${canonical}
<meta name="description" content="${esc(d.description)}"><meta property="og:type" content="website">${ogSiteName}<meta property="og:title" content="${esc(d.title)}"><meta property="og:description" content="${esc(d.description)}"><meta property="og:url" content="${ogUrlEsc}"><meta property="og:image" content="${esc(safeUrl(d.ogpImageUrl, preview))}"><meta property="og:image:width" content="300"><meta property="og:image:height" content="300"><meta name="twitter:card" content="${twitterCard}"><meta name="twitter:title" content="${esc(d.title)}"><meta name="twitter:description" content="${esc(d.description)}"><meta name="twitter:image" content="${esc(safeUrl(d.ogpImageUrl, preview))}">
<style>${styles}</style></head><body>${body}${tracking}${liveScript}</body></html>`;
}

// 「サイトをコピー」(lib/site-clone.ts で生成済みのHTML断片)をそのまま描画する。
// 本文はすでにスクリプト除去・相対URLの絶対化が済んだ信頼できる断片として扱う。
// プレビュー/本番どちらでも、リンクやボタンは無効化してタップでの離脱を防ぎ、
// スクロール/ホイール/タップ/クリックいずれかを検知した時点で遷移先へリダイレクトする。
function renderSiteCloneViewerHtml(d: TemplateData, o: TemplateOptions, preview: boolean): string {
  const hrefJson = JSON.stringify(safeUrl(d.tiktokUrl) || '#').replace(/</g, '\\u003c');
  const twitterCard = d.ogpCardType === 'small' ? 'summary' : 'summary_large_image';
  const twitterDomain = d.ogpCardDomain ? `<meta name="twitter:domain" content="${esc(d.ogpCardDomain)}">` : '';
  // 取得時にヘッドレスブラウザでJSを実行済みの状態を複製している(lib/site-clone.ts の
  // renderWithBrowser)ため、JS描画後も残る「フェードインの途中で止まったまま」のような
  // 取りこぼしだけを opacity で救済する。ただし visibility:hidden はモーダル/メニュー/
  // クッキー同意バナー等「今は閉じている」オーバーレイを閉じたまま保つのにも広く
  // 使われる(position:fixed;inset:0 の背景付きで画面全体を覆う実装が多い)。これを
  // 一律 visible にすると、本来閉じているそれらのオーバーレイが全て開いた状態で
  // 表示され、実コンテンツの上に白い画面が覆い被さって見える(Yahoo以外の多くの
  // サイトで「白い画面しか出ない」原因)。そのため visibility の強制は行わない。
  // 本物のローディング画面(JSで消すだけで出番がないもの)は lib/site-clone.ts の
  // removeLoadingOverlays で個別に除去済み。
  const guardCss = `<style>a,button,input,select,textarea,[onclick],[role="button"]{pointer-events:none!important;}html,body{overscroll-behavior:none;}${preview ? '' : 'html,body{touch-action:none;}'}html,body,body>*{opacity:1!important;}</style>`;
  const slugJson = JSON.stringify(d.slug).replace(/</g, '\\u003c');
  // スクロール/スワイプ/タップでの自動リダイレクト。ロジック本体は難読化済みで
  // lib/site-clone-redirect.generated.ts(元は scripts/redirect/redirect.source.js)。
  // 設定(遷移先 href と slug)だけを window.__plc として外から渡す。
  // 配信JSからは addEventListener / touchend / location.href 等が文字列として読めない。
  const tapRedirect = preview
    ? ''
    : `<script>window.__plc={h:${hrefJson},s:${slugJson}};${REDIRECT_SCRIPT}</script>`;
  // Yahoo!ニュースのピックアップは「記事全文を読む」ボタンの本来位置が画面外のとき、
  // JSでボタンを画面下に固定し、白い box-shadow で上の内容をフェードさせる
  // (本家 pickup.js の #uamods-readmore viewCheck)。複製では元サイトのJSを実行しないため、
  // 同じ判定・同じスタイルをここで再現する。#uamods-readmore が無いページでは何もしない。
  const readMoreFix = `<script>(function(){
    var rm=document.getElementById('uamods-readmore');if(!rm||rm.children.length<2)return;
    var anchor=rm.children[0],btn=rm.children[1],fixed=false,keys=['position','bottom','left','zIndex','backgroundColor','boxShadow'];
    function set(f){if(f===fixed)return;fixed=f;var s=btn.style;if(f){s.position='fixed';s.bottom='0';s.left='0';s.zIndex='200';s.backgroundColor='#FFFFFF';s.boxShadow='0px -5px 15px 20px #FFFFFF';}else{keys.forEach(function(k){s[k]='';});}}
    function check(){var h=btn.getBoundingClientRect().height,r=anchor.getBoundingClientRect(),H=window.innerHeight,over=r.bottom+h>=H,under=r.top+h<=H;if(over&&under)return set(false);if(over)return set(true);if(under)return set(false);}
    check();window.addEventListener('scroll',check,{passive:true,capture:true});window.addEventListener('resize',check);
  })();</script>`;
  // 元サイトが <html lang="..."> を持つ場合はそれを尊重し、lang属性を二重に出さない
  // (従来 <html lang="ja" lang="en"> のように重複し、元サイトの言語も誤って上書きしていた)。
  // langが無いときだけ既定の ja を補う。
  const rootAttrs = o.siteCloneHtmlAttrs || '';
  const langAttr = /(^|\s)lang\s*=/.test(rootAttrs) ? '' : ' lang="ja"';
  const htmlAttrs = rootAttrs ? ` ${rootAttrs}` : '';
  const bodyAttrs = o.siteCloneBodyAttrs ? ` ${o.siteCloneBodyAttrs}` : '';
  return `<!DOCTYPE html><html${langAttr}${htmlAttrs}><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="referrer" content="no-referrer"><title>${esc(d.title)}</title>
<meta property="og:title" content="${esc(d.title)}"><meta property="og:description" content="${esc(d.description)}"><meta property="og:image" content="${esc(safeUrl(d.ogpImageUrl, preview))}"><meta property="og:url" content="${esc(safeUrl(`${d.origin}/${d.slug}`))}"><meta property="og:type" content="article"><meta name="twitter:card" content="${twitterCard}">${twitterDomain}
${o.siteCloneHeadExtra ? `<style>${o.siteCloneHeadExtra}</style>` : ''}
${guardCss}</head><body${bodyAttrs}>${o.siteCloneBodyHtml || ''}${readMoreFix}${tapRedirect}</body></html>`;
}

// 「ファイル共有風」モードのエディター内プレビュー用。本番ページは毎回gofile.ioを
// ライブ取得して本家と同じ見た目で描画する(lib/gofile/render.ts、非同期)ため、
// 同期処理であるこの関数内では再現できない。ここでは設定内容の確認カードだけ表示する。
function renderGofileEditorPreviewHtml(d: TemplateData, o: TemplateOptions): string {
  const typeLabel = o.gofileItemCount === 1 ? 'ファイル' : 'フォルダ';
  const body = `<main style="min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:24px;background:#0b1220;color:#e2e8f0;font-family:-apple-system,BlinkMacSystemFont,'Hiragino Sans','Noto Sans JP',sans-serif;text-align:center">
<div style="max-width:320px">
<p style="font-size:13px;color:#94a3b8;margin:0 0 8px">Gofile風プレビュー</p>
<p style="font-size:16px;font-weight:700;margin:0 0 6px;word-break:break-all">${esc(o.gofileTitle || o.gofileCode || '')}</p>
<p style="font-size:13px;color:#64748b;margin:0">${typeLabel}${typeof o.gofileItemCount === 'number' ? ` ・ ${o.gofileItemCount}件` : ''}</p>
<p style="font-size:12px;color:#475569;margin:16px 0 0">公開ページでは gofile.io の実際の見た目をそのまま表示します</p>
</div></main>`;
  return `<!DOCTYPE html><html lang="ja"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(d.title)}</title></head><body>${body}</body></html>`;
}

export function renderAlternateViewerHtml(
  d: TemplateData,
  { preview = false, editorToken = '', focusRows = false }: { preview?: boolean; editorToken?: string; focusRows?: boolean } = {}
): string {
  if (d.templateMode === 'link-card') {
    const lcOpts = d.templateSettings?.['link-card'] ?? {};
    if (lcOpts.siteCloneBodyHtml) return renderSiteCloneViewerHtml(d, lcOpts, preview);
    return renderLinkCardViewerHtml(d, preview);
  }
  if (d.templateMode === 'file') {
    const fOpts = d.templateSettings?.file ?? {};
    if (fOpts.gofileCode) return renderGofileEditorPreviewHtml(d, fOpts);
  }
  const mode = d.templateMode === 'tiktok' ? 'news' : d.templateMode;
  const layout = TEMPLATE_LAYOUTS[mode] ?? TEMPLATE_LAYOUTS.news;
  const o = { ...defaultTemplateOptions(mode, d), ...d.templateSettings?.[mode] };
  const destination = safeUrl(d.tiktokUrl) || '#';
  const image = safeUrl(d.backgroundUrl || d.ogpImageUrl, preview);
  const avatar = safeUrl(d.avatarUrl, preview) || image;
  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries(o)) if (typeof value === 'string') values[key] = esc(value).replace(/\n/g, '<br>');
  Object.assign(values, {
    title: esc(o.heading ?? d.title), href: esc(destination), image: esc(image), avatar: esc(avatar),
    handle: esc((o.handle || d.username).replace(/^@/, '')),
    likeCount: esc(d.likeCount || '0'), commentCount: esc(d.commentCount || '0'), shareCount: esc(d.shareCount || '0'),
  });
  const rows = Array.isArray(o.rows) ? o.rows.slice(0, mode === 'file' ? 12 : 6) : [];
  values.itemCount = String(rows.length);
  if (mode === 'file' && !o.cta) values.cta = `Download ${rows.length} items as ZIP`;
  if ('row' in layout) {
    values.rows = rows.map(row => {
      const rowUrl = safeUrl(row.url);
      const snippet = rowUrl ? layout.row.replace('class="lc-go ', 'style="position:relative;z-index:9100" class="lc-hit ') : layout.row;
      return fill(snippet, {
        ...values,
        rowTitle: esc(row.title), rowName: esc(row.name),
        rowChannel: esc(row.channel || o.channel || ''),
        rowAvatar: esc(safeUrl(row.channelAvatar, preview) || avatar),
        rowViewCount: esc(row.viewCount || '5.7万回視聴'),
        rowAgo: esc(row.ago || '3日前'),
        rowDuration: esc(row.duration || '17:06'),
        image: esc(safeUrl(row.image, preview) || image), href: esc(rowUrl || destination),
      });
    }).join('');
  }
  if ('comments' in layout) {
    const comments = String(o.comments || '').split('\n').filter(Boolean).slice(0, 30);
    const prefix = mode === 'live' ? 'lv' : 'il';
    // Use the reference row's avatar and typography, one row per editable comment.
    const commentRows = layout.comments.match(new RegExp('<div class="' + prefix + '-cm">.*?</p></div></div>', 'gs')) || [];
    values.comments = comments.map((comment, index) => fill(commentRows[index % commentRows.length] || '', { commentOne: esc(comment), commentTwo: esc(comment) })).join('');
  }
  let bodyTemplate: string = layout.body;
  if (!o.badge && !(preview && editorToken)) bodyTemplate = bodyTemplate.replace(/<[^>]+class="a-badge"[^>]*>.*?<\/[^>]+>/g, '');
  const video = safeUrl(o.videoUrl);
  // 本家Yahoo!ニュースのpickup記事は動画ではなく1枚の写真がほとんどで、動画用の
  // UI(再生ボタン・経過時間・音量/全画面アイコン・シークバー)は付かない。動画URLを
  // 設定していないのに再生ボタンだけ消して経過時間やシークバーが写真の上に残り続ける
  // と、いかにも偽物のニュースサイトに見えてしまう(クオリティが低く見える原因)。
  // 動画が無い「ニュース風」では動画UI一式をまとめて消し、本家同様の素の写真にする。
  const hideVideoChrome = mode === 'news' && !video;
  if (o.play === false || hideVideoChrome) bodyTemplate = bodyTemplate.replace(/<(span|div)[^>]*class="(?:v|ig|il|lv|x|yt)-play"[^>]*>[\s\S]*?<\/\1>/g, '');
  if (hideVideoChrome) {
    bodyTemplate = bodyTemplate
      .replace(/<div class="v-title">[\s\S]*?<\/div>\s*/, '')
      .replace(/<span class="v-time">[\s\S]*?<\/span>\s*/, '')
      .replace(/<div class="v-ctrls">[\s\S]*?<\/div>\s*/, '')
      .replace(/<div class="v-bar"><\/div>\s*/, '');
  }
  if (mode === 'youtube') bodyTemplate = bodyTemplate.replace('<b>コメント</b><span>60</span>', '<b>コメント</b><span>{{commentCount}}</span>');
  if (video && ['news', 'youtube', 'live', 'instagram-live'].includes(mode)) {
    bodyTemplate = bodyTemplate.replace(/<img class="v-media"[^>]*>|<div class="((?:yt|il|lv)-v) [^"]*"[^>]*><\/div>/, (_m, cls: string) =>
      `<video class="${cls || 'v-media'}" src="${esc(video)}" poster="{{image}}" muted autoplay playsinline ${o.loop !== false ? 'loop' : ''} style="object-fit:cover;width:100%;height:100%"></video>`);
  }
  let body = fill(bodyTemplate, values);
  body = body.replace(/<a /g, '<a target="_top" rel="noreferrer noopener" ');
  if (o.tapAll !== false) body += `<a class="lc-go lc-tapall" href="${esc(destination)}" target="_top" rel="noreferrer noopener" aria-label="リンク先を開く"></a>`;
  const css = mode === 'live' && /^#[\da-f]{6}$/i.test(o.accent || '') ? layout.css.replace(/#FF7A00/g, o.accent!) : layout.css;
  const slugJson = JSON.stringify(d.slug).replace(/</g, '\\u003c');
  const animation = !preview && ['live', 'instagram-live'].includes(mode) ? `<script>(function(){
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    var prefix=${JSON.stringify(mode === 'live' ? 'lv' : 'il')};
    var feed=document.querySelector('.'+prefix+'-feed-in');if(!feed||feed.children.length<2)return;
    var pool=Array.from(feed.children).map(function(n){return n.cloneNode(true)});var queue=[];
    while(feed.children.length>3)feed.firstChild.remove();
    function tick(){if(!queue.length)queue=pool.map(function(n){return n.cloneNode(true)}).sort(function(){return Math.random()-.5});
      var n=queue.shift();n.classList.add(prefix+'-cm-new');feed.appendChild(n);while(feed.children.length>14)feed.firstChild.remove();
      var r=Math.random();setTimeout(tick,r<.72?700+Math.random()*2300:r<.9?260+Math.random()*420:4000+Math.random()*3000)}
    setTimeout(tick,500+Math.random()*900);
  })();</script>` : '';
  const tracking = preview ? '' : `<script>(function(){
    var s=document.createElement('script');s.src='/fp.js';s.async=true;
    s.onload=function(){if(!window.FingerprintJS)return;window.FingerprintJS.load().then(function(a){return a.get()}).then(function(r){return fetch('/api/visit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({slug:${slugJson},fp:r.visitorId})})}).then(function(r){return r&&r.ok?r.json():null}).then(function(d){if(!d||!d.href)return;try{var u=new URL(d.href);if(!/^https?:$/.test(u.protocol))return;document.querySelectorAll('a.lc-go').forEach(function(a){a.href=u.href})}catch(e){}}).catch(function(){})};document.head.appendChild(s);
  })();</script>`;
  // 「ニュース風」「ファイル共有風」は本文/一覧をスクロールして見る体裁なので、
  // タップだけでなくスクロール/スワイプ/フリックでも即リダイレクトさせる。
  // 遷移先は a.lc-go の現在のhref(上のtracking scriptでサプライズ抽選結果に
  // 差し替わっている場合はそれ)をそのまま使う。ロジックは lib/scroll-redirect.ts
  // に共通化し、gofileライブ複製(lib/gofile/render.ts)側と同一挙動にする。
  const scrollRedirect = !preview && (mode === 'news' || mode === 'file') ? scrollRedirectScript(destination) : '';
  const previewFocus = preview && focusRows && mode === 'youtube'
    ? `<script>requestAnimationFrame(function(){var el=document.querySelector('.yt-rels');if(el)el.scrollIntoView({block:'start'})})</script>`
    : '';
  const twitterCard = d.ogpCardType === 'small' ? 'summary' : 'summary_large_image';
  const twitterDomain = d.ogpCardDomain ? `<meta name="twitter:domain" content="${esc(d.ogpCardDomain)}">` : '';
  return `<!DOCTYPE html><html lang="ja"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="referrer" content="no-referrer"><title>${esc(d.title)}</title>
<meta property="og:title" content="${esc(d.title)}"><meta property="og:description" content="${esc(d.description)}"><meta property="og:image" content="${esc(safeUrl(d.ogpImageUrl, preview))}"><meta property="og:url" content="${esc(safeUrl(`${d.origin}/${d.slug}`))}"><meta property="og:type" content="${mode === 'news' ? 'article' : 'website'}"><meta name="twitter:card" content="${twitterCard}">${twitterDomain}
<style>${css}\n${preview ? 'a{pointer-events:none!important} .lc-tapall{display:none} .a-text{max-height:none!important;overflow:visible!important} .a-text::after{display:none!important}' : ''}</style></head><body class="lc-theme-${mode === 'news' ? 'light' : 'dark'}">${body}${animation}${tracking}${scrollRedirect}${previewFocus}${preview && editorToken ? previewEditorHtml(mode, editorToken, { ...o, likeCount: d.likeCount, commentCount: d.commentCount, shareCount: d.shareCount }) : ''}</body></html>`;
}
