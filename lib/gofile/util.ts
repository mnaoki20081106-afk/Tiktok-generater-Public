// gofile.io core/dom.js + files/icons.js からの移植。Intlは固定en-USで整形する。
// 「ファイル共有風」モードが本家gofile.ioのマークアップ/CSSをそのまま使って
// 見た目を再現するための共通ユーティリティ(lib/gofile/templates.ts, layout.ts で使用)。

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

export function icon(name: string, className = 'size-5'): string {
  return `<i data-lucide="${name}" class="${className}" aria-hidden="true"></i>`;
}

export function xIcon(className = 'size-5'): string {
  return `<svg viewBox="0 0 24 24" class="${className}" fill="currentColor" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const i = Math.min(Math.floor(Math.log10(bytes) / 3), units.length - 1);
  const value = bytes / 1000 ** i;
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[i]}`;
}

const countFormatter = new Intl.NumberFormat('en-US');
export function formatCount(value: unknown): string {
  const n = Number(value);
  return Number.isFinite(n) ? countFormatter.format(n) : '0';
}

const dateTimeFormatter = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export function formatDateTime(epochSeconds: number): string {
  if (!Number.isFinite(epochSeconds) || epochSeconds <= 0) return '';
  return dateTimeFormatter.format(new Date(epochSeconds * 1000));
}

const MIME_RULES: Array<{ match: (m: string) => boolean; icon: string; classes: string }> = [
  { match: (m) => m.startsWith('image/'), icon: 'file-image', classes: 'text-violet-400' },
  { match: (m) => m.startsWith('video/'), icon: 'file-video', classes: 'text-rose-400' },
  { match: (m) => m.startsWith('audio/'), icon: 'file-audio', classes: 'text-emerald-400' },
  { match: (m) => m === 'application/pdf', icon: 'file-text', classes: 'text-red-400' },
  { match: (m) => m.startsWith('text/'), icon: 'file-text', classes: 'text-sky-400' },
  { match: (m) => /zip|x-7z|x-rar|x-tar|gzip|x-bzip|x-xz|compressed/.test(m), icon: 'file-archive', classes: 'text-amber-400' },
  { match: (m) => /json|javascript|xml|x-sh|x-python|x-httpd-php/.test(m), icon: 'file-code', classes: 'text-teal-400' },
  { match: (m) => /spreadsheet|excel|csv/.test(m), icon: 'file-spreadsheet', classes: 'text-green-400' },
  { match: (m) => /presentation|powerpoint/.test(m), icon: 'presentation', classes: 'text-orange-400' },
  { match: (m) => /wordprocessingml|msword|opendocument/.test(m), icon: 'file-text', classes: 'text-blue-400' },
];
const DEFAULT_FILE = { icon: 'file', classes: 'text-slate-400' };

export function iconForMimetype(mimetype = ''): { icon: string; classes: string } {
  const mime = String(mimetype).toLowerCase();
  for (const rule of MIME_RULES) if (rule.match(mime)) return rule;
  return DEFAULT_FILE;
}

export interface GofileItem {
  id: string;
  type: 'file' | 'folder';
  name: string;
  size?: number;
  mimetype?: string;
  createTime?: number;
  childrenCount?: number;
  thumbnail?: string;
  canAccess?: boolean;
  isFrozen?: boolean;
  isRecycle?: boolean;
}

export function isPreviewable(item: GofileItem): boolean {
  if (!item || item.type !== 'file') return false;
  const m = String(item.mimetype ?? '');
  return m.startsWith('image/') || m.startsWith('video/') || m.startsWith('audio/') || m === 'application/pdf' || m.startsWith('text/');
}
