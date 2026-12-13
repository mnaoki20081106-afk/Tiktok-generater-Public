// gofile.io のシェル(サイドバー/ヘッダー/フッター/<head>)の移植。
// mnaoki20081106-afk/tiktoklite-gofile の src/layout.js からの移植。
// 本家と同じマークアップを保つことで /api/gofile-mirror 経由の本家CSSがそのまま効く。
// サイドバーのナビゲーションや各種ボタンは実際には機能させず、タップは全て
// 遷移先URL(TikTok側)へ飛ばす(呼び出し元が body に lc-tapall オーバーレイを重ねる)。

import { escapeHtml, icon, xIcon } from './util.ts';

const NAV_ITEMS = [
  { label: 'Home', icon: 'house' },
  { label: 'File Manager', icon: 'folder-open' },
  { label: 'Premium', icon: 'crown' },
  { label: 'API', icon: 'braces' },
  { label: 'FAQ', icon: 'circle-help' },
  { label: 'Contact', icon: 'mail' },
];

function navLink({ label, icon: iconName }: { label: string; icon: string }, index: number, destHtml: string): string {
  const isActive = index === 1; // 「File Manager」をアクティブ扱いにする(シェアページ相当)
  const activeCls = isActive ? 'bg-brand-500/10 text-brand-300 shadow-[inset_0_0_0_1px_rgb(59_130_246/0.25)]' : 'text-slate-400';
  return `
    <a ${destHtml} class="lc-go group/link relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors duration-150 hover:bg-white/5 hover:text-white ${activeCls} lg:group-data-[collapsed=true]/sidebar:justify-center"
       ${isActive ? 'aria-current="page"' : ''}>
      ${icon(iconName, 'size-5 shrink-0')}
      <span class="truncate lg:group-data-[collapsed=true]/sidebar:hidden">${label}</span>
    </a>`;
}

function sidebarTemplate(destHtml: string): string {
  return `
    <div class="flex h-full flex-col gap-5 overflow-y-auto overscroll-y-contain p-4">
      <div class="flex items-center gap-2.5 px-1 pt-1 lg:group-data-[collapsed=true]/sidebar:justify-center lg:group-data-[collapsed=true]/sidebar:px-0">
        <a ${destHtml} class="lc-go flex min-w-0 items-center gap-2.5" aria-label="Gofile home">
          <img src="/api/gofile-mirror/assets/img/logo-small-70.png" alt="" width="70" height="48"
               class="h-9 w-auto shrink-0 lg:group-data-[collapsed=true]/sidebar:h-6" />
          <span class="truncate text-xl font-bold text-white lg:group-data-[collapsed=true]/sidebar:hidden">Gofile</span>
        </a>
        <button id="sidebar-close" class="icon-btn ml-auto lg:hidden" aria-label="Close sidebar">
          ${icon('x', 'size-5')}
        </button>
      </div>
      <div>
        <div class="flex max-h-60 flex-col gap-1 overflow-y-auto overscroll-y-contain">
          <button type="button" class="flex items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-white/5 lg:group-data-[collapsed=true]/sidebar:justify-center lg:group-data-[collapsed=true]/sidebar:px-2">
            <span class="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-500/10 text-brand-300 ring-1 ring-brand-500/25">
              ${icon('user', 'size-4')}
            </span>
            <span class="min-w-0 flex-1 lg:group-data-[collapsed=true]/sidebar:hidden">
              <span class="block truncate text-sm font-semibold text-white">Guest</span>
              <span class="block truncate text-xs text-slate-400">Free</span>
            </span>
          </button>
        </div>
      </div>
      <nav class="flex flex-col gap-1" aria-label="Main">
        ${NAV_ITEMS.map((item, i) => navLink(item, i, destHtml)).join('')}
      </nav>
      <div class="mt-auto flex flex-col gap-1 border-t border-white/10 pt-3">
        <a ${destHtml} target="_blank" rel="noopener noreferrer" aria-label="Gofile on X"
           class="lc-go group/link relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-400 transition-colors duration-150 hover:bg-white/5 hover:text-white lg:group-data-[collapsed=true]/sidebar:justify-center">
          ${xIcon('size-5 shrink-0')}
          <span class="truncate lg:group-data-[collapsed=true]/sidebar:hidden">@gofile_io</span>
        </a>
      </div>
    </div>`;
}

function headerTemplate(title: string): string {
  return `
    <div class="flex h-16 items-center gap-3 px-4 sm:px-6 lg:pl-4 lg:pr-10">
      <button id="sidebar-toggle" class="icon-btn" aria-label="Toggle sidebar" aria-expanded="false" aria-controls="sidebar">
        ${icon('menu', 'size-5')}
      </button>
      <div class="min-w-0 truncate text-base font-semibold text-white sm:text-lg">${escapeHtml(title)}</div>
    </div>`;
}

function footerTemplate(destHtml: string): string {
  const year = new Date().getFullYear();
  const links = ['Home', 'Terms of Service', 'Privacy Policy', 'Abuse Policy', 'Contact'];
  return `
    <div class="mx-auto flex w-full max-w-6xl flex-col items-center gap-4 text-center">
      <nav class="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm" aria-label="Footer">
        ${links.map((label) => `<a ${destHtml} class="lc-go text-slate-400 transition-colors hover:text-brand-400">${label}</a>`).join('')}
      </nav>
      <p class="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 text-xs text-slate-400">
        <span>WOJTEK SAS © ${year}</span>
        <span class="text-slate-700">·</span>
        <span class="inline-flex items-center gap-1">Made with ${icon('heart', 'size-3.5 fill-red-500 text-red-500')} by Gofile Team</span>
      </p>
    </div>`;
}

export function pageHtml({ title, description = 'Secure, fast and free cloud storage solution. Upload and share files instantly.', body, destHtml }: { title: string; description?: string; body: string; destHtml: string }): string {
  return `
<div id="app" class="h-full">
  <div class="relative flex min-h-dvh">
    <div id="sidebar-overlay" class="pointer-events-none fixed inset-0 z-40 bg-surface-base/70 opacity-0 lg:hidden"></div>
    <aside id="sidebar" data-collapsed="false"
           class="group/sidebar fixed inset-y-0 left-0 z-50 flex w-72 -translate-x-full flex-col border-r border-white/10 bg-surface-raised lg:sticky lg:top-0 lg:z-auto lg:h-dvh lg:translate-x-0 lg:data-[collapsed=true]:w-[4.5rem]">
      ${sidebarTemplate(destHtml)}
    </aside>
    <div class="flex min-h-dvh min-w-0 flex-1 flex-col">
      <header id="app-header" class="sticky top-0 z-30 border-b border-white/10 bg-surface-base">
        ${headerTemplate(title)}
      </header>
      <main id="page" class="w-full flex-1 px-4 py-6 focus:outline-none sm:px-6 lg:px-10 lg:py-8" tabindex="-1">
        ${body}
      </main>
      <footer id="app-footer" class="border-t border-white/10 px-4 py-6 sm:px-6 lg:px-10">
        ${footerTemplate(destHtml)}
      </footer>
    </div>
  </div>
</div>
<script>
  (function(){
    var tog = document.getElementById('sidebar-toggle');
    var bar = document.getElementById('sidebar');
    var ov  = document.getElementById('sidebar-overlay');
    var cl  = document.getElementById('sidebar-close');
    function open(){ bar.classList.remove('-translate-x-full'); ov.classList.remove('opacity-0','pointer-events-none'); tog.setAttribute('aria-expanded','true'); }
    function close(){ bar.classList.add('-translate-x-full'); ov.classList.add('opacity-0','pointer-events-none'); tog.setAttribute('aria-expanded','false'); }
    function isMobile(){ return window.matchMedia('(max-width: 1023.5px)').matches; }
    tog && tog.addEventListener('click', function(e){ e.stopPropagation(); if(isMobile()) open(); else bar.dataset.collapsed = (bar.dataset.collapsed!=='true')?'true':'false'; });
    cl  && cl.addEventListener('click', function(e){ e.stopPropagation(); close(); });
    ov  && ov.addEventListener('click', function(e){ e.stopPropagation(); close(); });
    function refresh(){ if (window.lucide && window.lucide.createIcons) window.lucide.createIcons({ attrs: { 'stroke-width': 2 } }); }
    if (document.readyState === 'complete' || document.readyState === 'interactive') setTimeout(refresh, 0);
    else document.addEventListener('DOMContentLoaded', refresh);
    window.addEventListener('load', refresh);
  })();
</script>`;
}

export const GOFILE_HEAD_ASSETS = `
  <meta name="color-scheme" content="dark">
  <link rel="icon" type="image/png" sizes="16x16" href="/api/gofile-mirror/assets/img/favicon16.png">
  <link rel="icon" type="image/png" sizes="32x32" href="/api/gofile-mirror/assets/img/favicon32.png">
  <link rel="icon" type="image/png" sizes="96x96" href="/api/gofile-mirror/assets/img/favicon96.png">
  <link rel="preload" href="/api/gofile-mirror/assets/fonts/inter-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/api/gofile-mirror/assets/css/app.css">
  <script src="/api/gofile-mirror/assets/vendor/lucide.min.js" defer></script>`;
