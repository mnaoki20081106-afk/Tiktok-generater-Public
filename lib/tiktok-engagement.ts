export const TIKTOK_LIKE_MAX = 1_000_000;
export const TIKTOK_SLIDER_MAX = 1_000;

export type TikTokEngagementCounts = {
  likes: number;
  comments: number;
  saves: number;
  shares: number;
};

export type XEngagementCounts = {
  likes: number;
  comments: number;
  reposts: number;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 左側ほど細かく調整できる三乗カーブで、バーを0〜100万いいねへ変換する。 */
export function sliderToLikeCount(raw: number): number {
  const position = clamp(Number.isFinite(raw) ? raw : 0, 0, TIKTOK_SLIDER_MAX) / TIKTOK_SLIDER_MAX;
  return Math.round(position ** 3 * TIKTOK_LIKE_MAX);
}

export function likeCountToSlider(raw: number): number {
  const likes = clamp(Number.isFinite(raw) ? raw : 0, 0, TIKTOK_LIKE_MAX);
  return Math.round(Math.cbrt(likes / TIKTOK_LIKE_MAX) * TIKTOK_SLIDER_MAX);
}

function randomBetween(min: number, max: number, random: () => number): number {
  return min + clamp(random(), 0, 1) * (max - min);
}

/** Box-Muller 変換で平均 mean / 標準偏差 stdDev の正規分布サンプルを 1 つ取る。
 *  中央値ほど確率が高く、端ほど確率が低い (偏差値のような) 散らばりになる。
 *  ±3σ でクランプして極端な外れ値を避ける。 */
function randomNormal(mean: number, stdDev: number, random: () => number): number {
  const u1 = clamp(random(), 1e-9, 1);
  const u2 = clamp(random(), 0, 1);
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  const sample = mean + clamp(z, -3, 3) * stdDev;
  return Math.max(0, sample);
}

export function createTikTokEngagementCounts(
  likes: number,
  random: () => number = Math.random
): TikTokEngagementCounts {
  const safeLikes = clamp(Math.round(Number.isFinite(likes) ? likes : 0), 0, TIKTOK_LIKE_MAX);
  return {
    likes: safeLikes,
    // いいね基準の派生比率を正規分布で散らす。中央値付近が最も出やすく、端ほど出にくい。
    // 中央値 (平均) と 1σ (全体の約68%がこの範囲に収まる):
    //   comments 平均 10% / 1σ 6%  → 概ね 4-16% で、たまに 0-28% の外れも出る
    //   saves    平均 100% / 1σ 60% → 概ね 40-160% で、たまに 0-280% の外れも出る
    //   shares   平均 6% / 1σ 3%   → 概ね 3-9% で、たまに 0-15% の外れも出る
    // ±3σ でクランプ・下端は 0。
    comments: Math.round(safeLikes * randomNormal(0.10, 0.06, random)),
    saves: Math.round(safeLikes * randomNormal(1.00, 0.60, random)),
    shares: Math.round(safeLikes * randomNormal(0.06, 0.03, random)),
  };
}

export function createXEngagementCounts(
  likes: number,
  random: () => number = Math.random
): XEngagementCounts {
  const safeLikes = clamp(Math.round(Number.isFinite(likes) ? likes : 0), 0, TIKTOK_LIKE_MAX);
  return {
    likes: safeLikes,
    comments: Math.round(safeLikes * randomBetween(0.065, 0.085, random)),
    reposts: Math.round(safeLikes * randomBetween(0.15, 0.25, random)),
  };
}

export function formatTikTokCount(raw: number): string {
  const count = Math.max(0, Math.round(Number.isFinite(raw) ? raw : 0));
  const compact = (value: number, suffix: string) => {
    const rounded = value >= 100 ? Math.round(value) : Math.round(value * 10) / 10;
    return `${String(rounded).replace(/\.0$/, '')}${suffix}`;
  };
  if (count >= 1_000_000) return compact(count / 1_000_000, 'M');
  if (count >= 1_000) return compact(count / 1_000, 'k');
  return String(count);
}

export function parseTikTokCount(raw: unknown): number {
  if (typeof raw !== 'string' && typeof raw !== 'number') return 0;
  const normalized = String(raw).trim().replace(/,/g, '');
  const match = normalized.match(/^(\d+(?:\.\d+)?)\s*([kKmM万]?)$/);
  if (!match) return 0;
  const multiplier = match[2].toLowerCase() === 'm' ? 1_000_000
    : match[2].toLowerCase() === 'k' ? 1_000
      : match[2] === '万' ? 10_000 : 1;
  return Math.max(0, Math.round(Number(match[1]) * multiplier));
}
