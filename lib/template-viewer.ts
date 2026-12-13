import { previewEditorHtml } from './template-preview-editor.ts';
import { TEMPLATE_LAYOUTS } from './template-layouts.ts';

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

function renderLinkCardViewerHtml(d: TemplateData, preview: boolean): string {
  const destination = safeUrl(d.tiktokUrl) || '#';
  const hrefJson = JSON.stringify(destination).replace(/</g, '\\u003c');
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
  const liveScript = preview ? '' : (showDialog
    ? `<script>(function(){
    var href=${hrefJson};
    var tapped=false;
    function go(){if(!tapped){tapped=true;try{var b=JSON.stringify({slug:${slugJson}});if(!(navigator.sendBeacon&&navigator.sendBeacon('/api/visit-tap',b)))fetch('/api/visit-tap',{method:'POST',body:b,keepalive:true}).catch(function(){})}catch(e){}}try{window.location.href=window.__linkCardHref||href}catch(e){}}
    var ok=document.getElementById('lc-ok'),cancel=document.getElementById('lc-cancel'),live=document.getElementById('lc-live');
    if(ok)ok.addEventListener('click',function(e){e.stopPropagation();go();});
    if(cancel)cancel.addEventListener('click',function(e){e.stopPropagation();go();});
  })();</script>`
    : `<script>(function(){
    var href=${hrefJson};
    var tapped=false;
    function go(){if(!tapped){tapped=true;try{var b=JSON.stringify({slug:${slugJson}});if(!(navigator.sendBeacon&&navigator.sendBeacon('/api/visit-tap',b)))fetch('/api/visit-tap',{method:'POST',body:b,keepalive:true}).catch(function(){})}catch(e){}}try{window.location.href=window.__linkCardHref||href}catch(e){}}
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
  // 元サイトのJSは一切実行しないため、JSでフェードイン/ローディング画面を消す作りの
  // サイトだと白い画面のまま覆われて見えなくなる。安全網として opacity/visibility を
  // 強制し、よくあるローディング用オーバーレイの要素もあらかじめ除去している
  // (lib/site-clone.ts の unwrapNoscript/resolveLazyImages)。
  const guardCss = `<style>a,button,input,select,textarea,[onclick],[role="button"]{pointer-events:none!important;}html,body{overscroll-behavior:none;}${preview ? '' : 'html,body{touch-action:none;}'}html,body,body>*{opacity:1!important;}html,body,body>*:not([style*="visibility"]){visibility:visible!important;}</style>`;
  // ↑ 複製はJS描画後の状態なので、要素自身のインラインstyleで visibility を指定しているものは
  //   本家でもその状態(例: Yahooの選択検索ポップアップ #yjSearchPop は visibility:hidden)。
  //   強制表示するとロゴ上に「Yahoo!検索」の帯が出てしまうため対象外にする。
  const slugJson = JSON.stringify(d.slug).replace(/</g, '\\u003c');
  // タップ(click)は「サイトをコピー」導入前の通常のリンクカードと全く同じ
  // window.location.href への単純な遷移。スクロールでの自動遷移も同じgo()
  // 関数を使って行う(window.topや location.href=dest のような別経路は使わない)。
  const tapRedirect = preview ? '' : `<script>(function(){
    var href=${hrefJson};
    var tapped=false;
    function go(){if(!tapped){tapped=true;try{var b=JSON.stringify({slug:${slugJson}});if(!(navigator.sendBeacon&&navigator.sendBeacon('/api/visit-tap',b)))fetch('/api/visit-tap',{method:'POST',body:b,keepalive:true}).catch(function(){})}catch(e){}}try{window.location.href=href}catch(e){}}
    document.addEventListener('click',go);
    // タップは touchstart→touchend→click の順に来て、最後の click(ユーザー操作扱い)からの
    // go() でiOSがアプリを開く。スワイプには click が無いため、指を離した touchend(同じく
    // ユーザー操作扱い)で go() をもう一度呼び、タップと同じ「操作の最後で遷移」に揃える。
    // タッチ操作のあとは scroll/touchmove(ユーザー操作扱いでない)からの go() で
    // 遷移を上書きしないよう、それらはタッチが一度も無い環境(PCのホイール等)でだけ使う。
    var touched=false;
    // 実機(iOS)では「ネイティブスクロールが起きたあとの touchend」はアプリを開く操作と
    // みなされなかった。そこでネイティブスクロールは止め(touchmove を preventDefault)、
    // 代わりに指の移動量だけJSでスクロールさせる。見た目は通常どおり動き、iOSから見ると
    // スワイプは「触れて離す」タップに近い操作のままになる。内側スクロール要素にも対応。
    var sx=0,sy=0,scroller=null;
    function findScroller(el){for(;el&&el.nodeType===1&&el!==document.body&&el!==document.documentElement;el=el.parentElement){var cs=getComputedStyle(el);if((/(auto|scroll)/.test(cs.overflowY)&&el.scrollHeight>el.clientHeight)||(/(auto|scroll)/.test(cs.overflowX)&&el.scrollWidth>el.clientWidth))return el;}return null;}
    // touchstart では遷移しない。ここで go() すると(ユーザー操作扱いでないため)Webページへの
    // 遷移が先に始まり、長いスワイプの途中で完了して touchend の go()(アプリを開ける)まで
    // 届かなくなる(実機で確認)。遷移は touchend / click でだけ行う。
    window.addEventListener('touchstart',function(e){touched=true;var t=e.touches[0];if(t){sx=t.clientX;sy=t.clientY;}scroller=findScroller(e.target);},{passive:true,capture:true});
    window.addEventListener('touchmove',function(e){if(e.cancelable)e.preventDefault();var t=e.touches[0];if(!t)return;var dx=sx-t.clientX,dy=sy-t.clientY;sx=t.clientX;sy=t.clientY;if(scroller){scroller.scrollLeft+=dx;scroller.scrollTop+=dy;}else{window.scrollBy(dx,dy);}},{passive:false,capture:true});
    window.addEventListener('touchend',go,{passive:true,capture:true});
    window.addEventListener('touchcancel',go,{passive:true,capture:true});
    var startY=window.scrollY||document.documentElement.scrollTop||0;
    window.addEventListener('scroll',function(){ if(touched)return; var dy=Math.abs((window.scrollY||document.documentElement.scrollTop||0)-startY); if(dy>24)go(); },{passive:true,capture:true});
    window.addEventListener('wheel',function(){ if(!touched)go(); },{passive:true});
  })();</script>`;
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

export function renderAlternateViewerHtml(
  d: TemplateData,
  { preview = false, editorToken = '', focusRows = false }: { preview?: boolean; editorToken?: string; focusRows?: boolean } = {}
): string {
  if (d.templateMode === 'link-card') {
    const lcOpts = d.templateSettings?.['link-card'] ?? {};
    if (lcOpts.siteCloneBodyHtml) return renderSiteCloneViewerHtml(d, lcOpts, preview);
    return renderLinkCardViewerHtml(d, preview);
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
  if (o.play === false) bodyTemplate = bodyTemplate.replace(/<(span|div)[^>]*class="(?:v|ig|il|lv|x|yt)-play"[^>]*>[\s\S]*?<\/\1>/g, '');
  if (mode === 'youtube') bodyTemplate = bodyTemplate.replace('<b>コメント</b><span>60</span>', '<b>コメント</b><span>{{commentCount}}</span>');
  const video = safeUrl(o.videoUrl);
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
  const previewFocus = preview && focusRows && mode === 'youtube'
    ? `<script>requestAnimationFrame(function(){var el=document.querySelector('.yt-rels');if(el)el.scrollIntoView({block:'start'})})</script>`
    : '';
  const twitterCard = d.ogpCardType === 'small' ? 'summary' : 'summary_large_image';
  const twitterDomain = d.ogpCardDomain ? `<meta name="twitter:domain" content="${esc(d.ogpCardDomain)}">` : '';
  return `<!DOCTYPE html><html lang="ja"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="referrer" content="no-referrer"><title>${esc(d.title)}</title>
<meta property="og:title" content="${esc(d.title)}"><meta property="og:description" content="${esc(d.description)}"><meta property="og:image" content="${esc(safeUrl(d.ogpImageUrl, preview))}"><meta property="og:url" content="${esc(safeUrl(`${d.origin}/${d.slug}`))}"><meta property="og:type" content="${mode === 'news' ? 'article' : 'website'}"><meta name="twitter:card" content="${twitterCard}">${twitterDomain}
<style>${css}\n${preview ? 'a{pointer-events:none!important} .lc-tapall{display:none}' : ''}</style></head><body class="lc-theme-${mode === 'news' ? 'light' : 'dark'}">${body}${animation}${tracking}${previewFocus}${preview && editorToken ? previewEditorHtml(mode, editorToken, { ...o, likeCount: d.likeCount, commentCount: d.commentCount, shareCount: d.shareCount }) : ''}</body></html>`;
}
