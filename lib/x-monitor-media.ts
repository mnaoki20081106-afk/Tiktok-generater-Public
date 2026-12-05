// Pure helpers for the media attached to monitored X posts. No server imports:
// this module is used by both the server-side normalizer and client components.

export type XMonitorMediaType = 'photo' | 'video' | 'animated_gif';

export interface XMonitorMedia {
  type: XMonitorMediaType;
  /** Always an https://pbs.twimg.com URL without query. Videos/GIFs are the still thumbnail. */
  url: string;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  alt: string;
}

export const MAX_MEDIA = 4;
const MEDIA_TYPES: readonly string[] = ['photo', 'video', 'animated_gif'];
const PHOTO_RE = /^https:\/\/pbs\.twimg\.com\/media\/([\w-]+)\.(jpg|jpeg|png|webp)$/;
const THUMB_RE = /^https:\/\/pbs\.twimg\.com\/[\w/.-]+$/;

function positiveInt(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number.NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/**
 * Validate the engine's `media` array. The data crosses a trust boundary (it is
 * scraped from X and stored), so anything that is not X's own https image CDN is
 * dropped here and never reaches an <img src>.
 */
export function normalizeXMonitorMedia(value: unknown): XMonitorMedia[] {
  if (!Array.isArray(value)) return [];
  const out: XMonitorMedia[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const m = raw as Record<string, unknown>;
    const type = typeof m.type === 'string' ? m.type : '';
    const url = typeof m.url === 'string' ? m.url : '';
    if (!MEDIA_TYPES.includes(type)) continue;
    if (!PHOTO_RE.test(url) && !THUMB_RE.test(url)) continue;
    out.push({
      type: type as XMonitorMediaType,
      url,
      width: positiveInt(m.w),
      height: positiveInt(m.h),
      durationMs: type === 'photo' ? null : positiveInt(m.duration_ms),
      alt: typeof m.alt === 'string' ? m.alt.trim().slice(0, 200) : '',
    });
    if (out.length >= MAX_MEDIA) break;
  }
  return out;
}

/** Thumbnail URL with a size hint, so a feed never downloads full-resolution originals. */
export function xMonitorMediaSrc(media: Pick<XMonitorMedia, 'url'>, size: 'small' | 'medium'): string {
  const photo = PHOTO_RE.exec(media.url);
  if (photo) return `https://pbs.twimg.com/media/${photo[1]}?format=${photo[2]}&name=${size}`;
  return media.url;
}

export function xMonitorMediaBadge(media: Pick<XMonitorMedia, 'type' | 'durationMs'>): string | null {
  if (media.type === 'animated_gif') return 'GIF';
  if (media.type !== 'video') return null;
  if (!media.durationMs) return '動画';
  const seconds = Math.round(media.durationMs / 1000);
  return `動画 ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
