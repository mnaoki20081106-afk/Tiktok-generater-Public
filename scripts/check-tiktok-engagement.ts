import assert from 'node:assert/strict';
import {
  createXEngagementCounts,
  createTikTokEngagementCounts,
  formatTikTokCount,
  likeCountToSlider,
  parseTikTokCount,
  sliderToLikeCount,
} from '../lib/tiktok-engagement.ts';

assert.equal(sliderToLikeCount(0), 0);
assert.equal(sliderToLikeCount(100), 1_000);
assert.equal(sliderToLikeCount(500), 125_000);
assert.equal(sliderToLikeCount(1_000), 1_000_000);
assert.equal(sliderToLikeCount(likeCountToSlider(125_000)), 125_000);

// 現在の比率範囲: comments 4-25%, saves 40-80%, shares 3-15%(#134)。
// capBelowLikes で likes-1 を超えない(#135)。
const minimums = createTikTokEngagementCounts(100_000, () => 0);
assert.deepEqual(minimums, { likes: 100_000, comments: 4_000, saves: 40_000, shares: 3_000 });
const maximums = createTikTokEngagementCounts(100_000, () => 1);
assert.deepEqual(maximums, { likes: 100_000, comments: 25_000, saves: 80_000, shares: 15_000 });

const xMinimums = createXEngagementCounts(100_000, () => 0);
assert.deepEqual(xMinimums, { likes: 100_000, comments: 6_500, reposts: 15_000 });
const xMaximums = createXEngagementCounts(100_000, () => 1);
assert.deepEqual(xMaximums, { likes: 100_000, comments: 8_500, reposts: 25_000 });

assert.equal(formatTikTokCount(3_100), '3.1k');
assert.equal(formatTikTokCount(1_000_000), '1M');
assert.equal(parseTikTokCount('3.1k'), 3_100);
assert.equal(parseTikTokCount('12.5万'), 125_000);

console.log('TikTok/X engagement curve, random multiplier thresholds, and count formatting passed');
