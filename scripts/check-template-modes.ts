import { Script } from 'node:vm';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { renderAlternateViewerHtml, type TemplateMode, type TemplateData } from '../lib/template-viewer.ts';
import { TEMPLATE_LAYOUTS } from '../lib/template-layouts.ts';

const fixtures = JSON.parse(readFileSync(new URL('./fixtures/link-card-layouts.json', import.meta.url), 'utf8'));
const modes: TemplateMode[] = ['news', 'instagram', 'instagram-live', 'live', 'x', 'youtube', 'file'];
const base: TemplateData = {
  templateMode: 'news', title: '<テスト>', tiktokUrl: 'https://lite.tiktok.com/t/test/?invite=a&code=b',
  slug: 'test', username: 'sample-user', description: '説明 & 本文', likeCount: '10', commentCount: '2', shareCount: '1',
  avatarUrl: 'https://example.com/avatar.jpg', backgroundUrl: 'https://example.com/background.jpg', ogpImageUrl: 'https://example.com/ogp.jpg', origin: 'https://example.test',
};
function bodyTags(html: string) {
  const body = html.match(/<body[^>]*>([\s\S]*?)<\/body>/)![1].replace(/<script[^>]*>[\s\S]*?<\/script>|<!--[\s\S]*?-->/g, '');
  return (body.match(/<[^>]+>/g) || []).map(tag => {
    const name = tag.match(/<\/?([\w-]+)/)![1];
    const cls = tag.match(/class="([^"]*)"/);
    return (tag.startsWith('</') ? '/' : '') + name + (cls ? '.' + cls[1] : '');
  });
}
for (const templateMode of modes) {
  const html = renderAlternateViewerHtml({ ...base, templateMode, templateSettings: { [templateMode]: {
    play: true, tapAll: false, badge: '速報', comments: 'コメントA\nコメントB', rows: [{ name: '画像.jpg', title: '関連動画' }],
  } } });
  assert.deepEqual(bodyTags(html), fixtures[templateMode].bodyTags, `${templateMode}: reference DOM structure`);
  const css = TEMPLATE_LAYOUTS[templateMode as keyof typeof TEMPLATE_LAYOUTS].css;
  assert.equal(createHash('sha256').update(css).digest('hex'), fixtures[templateMode].cssSha256, `${templateMode}: reference CSS`);
  assert.ok(html.includes('invite=a&amp;code=b'), 'invite query preserved');
  assert.ok(!html.includes('<テスト>') && !html.includes('説明 & 本文'), 'HTML escaped');
  assert.ok(!html.includes('{{') && !html.includes('LCREF_'), 'all placeholders filled');
  assert.ok(!html.includes('track.php') && !html.includes('example.com/preview') && !html.includes('link-card.online'), 'no reference service dependencies');
  const preview = renderAlternateViewerHtml({ ...base, templateMode }, { preview: true });
  assert.ok(!preview.includes('/api/visit') && !preview.includes('/fp.js'), 'preview does not record visits');
  assert.ok(preview.includes('pointer-events:none!important'), 'preview cannot navigate');
  const published = renderAlternateViewerHtml({ ...base, templateMode });
  assert.ok(published.includes('lc-go lc-tapall') && !published.includes('pointer-events:none!important'), 'public links enabled');
}
const custom = renderAlternateViewerHtml({ ...base, templateMode: 'file', templateSettings: { file: { rows: [
  { name: 'one.jpg', url: 'https://example.com/one?x=1&y=2' }, { name: 'two.jpg', url: 'javascript:alert(1)' },
], tapAll: false } } });
assert.equal((custom.match(/class="gf-row"/g) || []).length, 2);
assert.ok(custom.includes('Download 2 items as ZIP') && custom.includes('2 selected'));
assert.ok(custom.includes('https://example.com/one?x=1&amp;y=2') && !custom.includes('javascript:'));
const attacks = renderAlternateViewerHtml({ ...base, backgroundUrl: "https://example.com/a');color:red;/*", templateSettings: { news: { body: '</div><script>alert(1)</script>{{href}}' } } });
assert.ok(!attacks.includes('<script>alert(1)</script>') && !attacks.includes("a');color"));
assert.ok(attacks.includes('{{href}}'), 'user-authored placeholder text is not recursively expanded');
const live = renderAlternateViewerHtml({ ...base, templateMode: 'live', templateSettings: { live: { comments: '一件目\n二件目\n三件目', play: false, accent: '#00aaff' } } });
assert.equal((live.match(/class="lv-cm"/g) || []).length, 3);
assert.ok(live.includes('三件目') && !live.includes('<span class="lv-play"'));
assert.ok(live.includes('border:2px solid #00aaff'));
const video = renderAlternateViewerHtml({ ...base, templateMode: 'youtube', templateSettings: { youtube: { videoUrl: 'https://example.com/movie.mp4', loop: false, rows: [] } } });
assert.ok(video.includes('<video class="yt-v"') && !video.includes(' playsinline loop'));
const youtubeAutoPreview = renderAlternateViewerHtml({ ...base, templateMode: 'youtube', templateSettings: { youtube: { rows: [{
  title: '取得した人気動画', image: 'https://i.ytimg.com/vi/abcDEF_1234/hqdefault.jpg', channel: '人気チャンネル',
  channelAvatar: 'https://yt3.ggpht.com/channel-icon',
  viewCount: '98.8万回視聴', ago: '2日前', duration: '12:05',
}] } } }, { preview: true, focusRows: true });
assert.ok(youtubeAutoPreview.includes('取得した人気動画') && youtubeAutoPreview.includes('人気チャンネル・98.8万回視聴・2日前'));
assert.ok(youtubeAutoPreview.includes('hqdefault.jpg') && youtubeAutoPreview.includes('12:05'));
assert.ok(youtubeAutoPreview.includes('https://yt3.ggpht.com/channel-icon'), 'related video uses its channel icon');
assert.ok(youtubeAutoPreview.includes("document.querySelector('.yt-rels')"), 'auto fill preview focuses the reflected related videos');
assert.ok(!renderAlternateViewerHtml({ ...base, templateMode: 'youtube' }).includes("document.querySelector('.yt-rels')"), 'published page never auto-scrolls');

// 「ニュース風」: 動画を設定していない記事は本家Yahoo!ニュースのpickup記事同様、
// 素の写真のみにする(経過時間・シークバー等の偽の動画UIを残さない)。
const newsPhoto = renderAlternateViewerHtml({ ...base, templateMode: 'news', templateSettings: { news: { play: true } } });
assert.ok(newsPhoto.includes('class="v-media"') && !newsPhoto.includes('class="v-title"') && !newsPhoto.includes('class="v-time"') && !newsPhoto.includes('class="v-ctrls"') && !newsPhoto.includes('class="v-bar"') && !newsPhoto.includes('class="v-play"'), 'news without a video shows a plain photo, no fake video chrome, even if play=true');
const newsVideo = renderAlternateViewerHtml({ ...base, templateMode: 'news', templateSettings: { news: { videoUrl: 'https://example.com/movie.mp4' } } });
assert.ok(newsVideo.includes('<video class="v-media"') && newsVideo.includes('class="v-time"') && newsVideo.includes('class="v-ctrls"') && newsVideo.includes('class="v-bar"'), 'news with a real video keeps the full video chrome');
// 「ニュース風」: リンクカードの「サイトをコピー」と同様、タップだけでなく
// スクロール/ホイールでもリダイレクトする。
assert.ok(newsPhoto.includes("addEventListener('scroll'") && newsPhoto.includes("addEventListener('wheel'") && newsPhoto.includes("addEventListener('touchend'") && newsPhoto.includes("addEventListener('touchmove'") && newsPhoto.includes("addEventListener('touchstart'"), 'news mode redirects on scroll/wheel/swipe/touchmove, not just tap');
// 指の移動量(clientY)で判定する。パッと弾く短い高速フリックはページがほとんど
// 動かないので、スクロール量ではなく指の動きで拾う必要がある。以前の
// 「タッチ中はscrollを無視しtouchendだけで判定」する作りに戻っていないことも固定する。
assert.ok(newsPhoto.includes('clientY') && !newsPhoto.includes('if(touched)return'), 'flick is detected from finger movement (clientY), not only from how far the page actually scrolled');
assert.doesNotThrow(() => new Script([...newsPhoto.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)![1]), 'scroll-redirect script parses');
assert.ok(!renderAlternateViewerHtml({ ...base, templateMode: 'news' }, { preview: true }).includes("addEventListener('scroll'"), 'editor preview never auto-redirects on scroll');
assert.ok(renderAlternateViewerHtml({ ...base, templateMode: 'file' }).includes("addEventListener('touchmove'") && renderAlternateViewerHtml({ ...base, templateMode: 'file' }).includes('clientY'), 'file (ファイル共有風) mode also redirects on scroll/swipe/flick, same as news');
assert.ok(!renderAlternateViewerHtml({ ...base, templateMode: 'instagram' }).includes("addEventListener('scroll'"), 'scroll-redirect is only for the readable/scrollable modes (news/file); other modes are unaffected');
// 本家(news.yahoo.co.jp/pickup)に合わせたレイアウト: 出典は写真の右下にカメラアイコン付きで
// 重ねて表示し、見出し横にも薄く出す。バッジ(解説など)は独立した枠ではなくコメント数の
// 右隣に「＋解説」として並べる。写真下の独立した出典行(.a-src)は廃止。
const newsLayout = renderAlternateViewerHtml({ ...base, templateMode: 'news', templateSettings: { news: { publisher: 'スポーツ報知', badge: '解説' } } });
assert.ok(newsLayout.includes('class="v-credit"') && newsLayout.includes('スポーツ報知'), 'publisher is overlaid on the photo (v-credit), like the real pickup page');
assert.ok(!newsLayout.includes('class="a-src"'), 'the old standalone source line below the photo is gone');
assert.ok(/class="a-cmt"[\s\S]*?class="a-badge"[\s\S]*?class="a-faces"/.test(newsLayout), 'badge sits inline in the meta row right after the comment count, not as a pill above the headline');
const newsNoBadge = renderAlternateViewerHtml({ ...base, templateMode: 'news', templateSettings: { news: { publisher: 'スポーツ報知' } } });
assert.ok(!newsNoBadge.includes('class="a-badge"'), 'the inline badge disappears entirely when no badge is set');
// 本家のように、本文は一定量で白くフェードアウトし、その直下に「記事全文を読む」が来る。
assert.ok(newsLayout.includes('.a-text::after{') && /\.a-text\{[^}]*max-height/.test(TEMPLATE_LAYOUTS.news.css), 'the lead body is clamped and fades to white (max-height + white gradient)');
assert.ok(/class="a-text"[\s\S]*?class="a-cta"[\s\S]*?class="a-point"/.test(newsLayout), 'the 記事全文を読む button sits right after the faded lead, before ここがポイント');
const newsEdit = renderAlternateViewerHtml({ ...base, templateMode: 'news' }, { preview: true, editorToken: 'x' });
assert.ok(newsEdit.includes('.a-text{max-height:none!important'), 'the editor preview unclamps the body so the full text is editable');
console.log('7 reference layouts: CSS/DOM parity, editable content, invite links, preview isolation, and escaping passed');

const linkCard = renderAlternateViewerHtml({ ...base, templateMode: 'link-card' });
assert.ok(linkCard.includes('invite=a&code=b'), 'link card preserves the invitation URL in the JavaScript destination');
assert.ok(linkCard.includes('background:#fff') && !linkCard.includes('background.jpg'), 'link card is a plain white page without a display image');
assert.ok(linkCard.includes('/api/visit') && linkCard.includes('window.location.href=window.__linkCardHref'), 'published link card keeps owner/draw destination updates');
assert.ok(linkCard.includes("document.addEventListener('click',go)"), 'default link card: tap anywhere on the white page navigates');
assert.ok(!linkCard.includes('lc-dialog'), 'default link card has no dialog');
const linkCardDialog = renderAlternateViewerHtml({ ...base, templateMode: 'link-card', templateSettings: { 'link-card': { showDialog: true, dialogText: '</script>公式アプリで開きますか？' } } });
assert.ok(linkCardDialog.includes('class="lc-dialog"') && linkCardDialog.includes('id="lc-ok"') && linkCardDialog.includes('id="lc-cancel"'), 'dialog opt-in renders the HTML modal with OK/cancel');
assert.ok(linkCardDialog.includes('公式アプリで開きますか？') && !linkCardDialog.includes('</script>公式'), 'custom dialog text is escaped, not injected');
assert.doesNotThrow(() => new Script([...linkCardDialog.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)![1]), 'dialog script still parses');
assert.ok(!linkCardDialog.includes("document.addEventListener('click',go)"), 'dialog mode does not navigate on background tap — only the OK button');
assert.ok(!linkCard.includes('window.confirm') && !linkCardDialog.includes('window.confirm'), 'neither link card mode relies on window.confirm');
for (const page of [linkCard, linkCardDialog]) {
  // タップ計測はサーバーリレー /t/<slug> 経由に移行。Universal Link が発火する
  // OneLink に navigator.sendBeacon の POST が負けるため(iOS Safari のアプリ handoff
  // より先に flush できない)。リレー側で DB書き→302 を返すので取りこぼさない。
  assert.ok(
    page.includes("/t/'+encodeURIComponent(slug)+'?h='+encodeURIComponent(window.__linkCardHref||href)"),
    'link card counts the tap via server relay /t/<slug>?h=<encoded>, not navigator.sendBeacon',
  );
  assert.ok(!page.includes('sendBeacon'), 'sendBeacon is removed — relay is deterministic');
  assert.ok(!page.includes('/api/visit-tap'), 'visit-tap beacon endpoint is no longer called from the viewer');
  assert.doesNotThrow(() => new Script([...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)![1]), 'tap-tracking script parses');
}
assert.ok(!renderAlternateViewerHtml({ ...base, templateMode: 'link-card' }, { preview: true }).includes('/t/'), 'editor preview never records taps');
const linkCardBrand = renderAlternateViewerHtml({ ...base, templateMode: 'link-card', ogpCardDomain: 'Instagram' });
assert.ok(linkCardBrand.includes('<meta property="og:site_name" content="Instagram">'), 'ogpCardDomain is emitted as og:site_name (gofile.pl-style brand label)');
assert.ok(!linkCardBrand.includes('twitter:domain'), 'twitter:domain is no longer emitted — X cross-checks it and refuses the card');
assert.ok(linkCardBrand.includes(`<meta property="og:url" content="${base.origin}/${base.slug}">`), 'og:url stays on our own domain so X does not detect cross-origin spoofing');
const linkCardPreview = renderAlternateViewerHtml({ ...base, templateMode: 'link-card' }, { preview: true, editorToken: 'link-card-preview' });
assert.ok(!linkCardPreview.includes('/api/visit'), 'preview page never calls /api/visit');
assert.ok(!linkCardPreview.includes("document.addEventListener('click',go)"), 'preview page never navigates on tap');
assert.doesNotThrow(() => new Script([...linkCard.matchAll(/<script>([\s\S]*?)<\/script>/g)][0][1]));

for (const templateMode of modes) {
  const data = { ...base, templateMode, templateSettings: { [templateMode]: { heading: '', body: '</script><script>alert(1)</script>' } } };
  const editing = renderAlternateViewerHtml(data, { preview: true, editorToken: 'test-session' });
  const scripts = [...editing.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 1, `${templateMode}: isolated editor runtime only`);
  assert.doesNotThrow(() => new Script(scripts[0][1]), `${templateMode}: generated script parses`);
  assert.ok(editing.includes('test-session') && editing.includes('data-edit-text'));
  assert.ok(!editing.includes('/api/visit') && !editing.includes('function tick()'));
  const published = renderAlternateViewerHtml(data);
  assert.ok(!published.includes('template-editor') && !published.includes('data-edit-text'), 'editor never leaks to published pages');
}
// エディターのタップ入力欄は全部「タップして入力（任意）」で見分けがつかず、
// 「見出しを入力（任意）」のような案内文に変えてもまだ分かりにくいという指摘を受けた。
// 代わりに本物の記事のような例文がキーごとに薄く入っているか確認する。
const newsEditing = renderAlternateViewerHtml({ ...base, templateMode: 'news' }, { preview: true, editorToken: 'placeholder-check' });
assert.ok(newsEditing.includes('"publisher":"スポーツ報知"') && newsEditing.includes('"commentCount":"98"') && newsEditing.includes('"badge":"解説"'), 'news editor ships realistic field-specific sample text (publisher/commentCount/badge), not one generic string for all of them');
assert.ok(newsEditing.includes('span.dataset.placeholder=c.samples[key]||key'), 'placeholder is the sample text itself, not an instructional label with a suffix');
assert.ok(!newsEditing.includes("+'を入力（任意）'") && !newsEditing.includes("'タップして入力（任意）'"), 'the old instructional-label/suffix placeholder approach is gone');
assert.ok(newsEditing.includes('color:inherit;opacity:.4'), 'empty placeholder text inherits the real element font/size, just faded, instead of a separately-styled annotation');

const localImage = 'data:image/png;base64,iVBORw0KGgo=';
const localPreview = renderAlternateViewerHtml({ ...base, templateMode: 'instagram', backgroundUrl: localImage }, { preview: true, editorToken: 'local-image' });
assert.ok(localPreview.includes(localImage), 'sandboxed preview accepts a local image data URL');
assert.ok(!renderAlternateViewerHtml({ ...base, templateMode: 'instagram', backgroundUrl: localImage }).includes(localImage), 'published pages reject embedded data URLs');
console.log('Preview editor scripts: all modes parse, escaped input and public isolation passed');
