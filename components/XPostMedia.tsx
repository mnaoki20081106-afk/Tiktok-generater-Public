'use client';

import { useState } from 'react';
import {
  xMonitorMediaBadge,
  xMonitorMediaSrc,
  type XMonitorMedia,
} from '@/lib/x-monitor-media';

/**
 * Photos / video thumbnails attached to a monitored post. Posts X flags as
 * sensitive start blurred; the first tap reveals them instead of navigating.
 */
export function XPostMedia({
  media,
  sensitive,
  href,
}: {
  media: XMonitorMedia[];
  sensitive: boolean;
  href: string;
}) {
  const [revealed, setRevealed] = useState(!sensitive);
  if (!media.length) return null;
  const size = media.length === 1 ? 'medium' : 'small';

  return (
    <div className={`xmon-media n${media.length}`}>
      {media.map((item, index) => {
        const badge = xMonitorMediaBadge(item);
        return (
          <a
            key={`${item.url}-${index}`}
            className={`xmon-media-item${revealed ? '' : ' is-hidden'}`}
            href={href}
            target="_blank"
            rel="noreferrer"
            onClick={(event) => {
              if (!revealed) {
                event.preventDefault();
                setRevealed(true);
              }
            }}
          >
            {/* Plain <img>: X's CDN already serves sized variants, so skip Vercel image optimization. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={xMonitorMediaSrc(item, size)}
              alt={item.alt || '添付画像'}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
            />
            {badge && <span className="xmon-media-badge">{badge}</span>}
            {!revealed && (
              <span className="xmon-media-veil">
                センシティブな可能性あり
                <br />
                タップで表示
              </span>
            )}
          </a>
        );
      })}
    </div>
  );
}
