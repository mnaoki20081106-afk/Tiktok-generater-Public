'use client';

import { useState } from 'react';
import { StatCard } from '@/components/StatCard';
import { TrendChart } from '@/components/TrendChart';
import type { AnalyticsSummary } from '@/lib/analytics';
import { TAP_TRACKING_STARTED_ON } from '@/lib/analytics-constants';

type Period = '24h' | '7d' | '30d';

const PERIOD_LABEL: Record<Period, string> = {
  '24h': '過去24時間',
  '7d': '過去7日間',
  '30d': '過去30日間',
};

const PREVIOUS_LABEL: Record<Period, string> = {
  '24h': 'その前の24時間',
  '7d': 'その前の7日間',
  '30d': 'その前の30日間',
};

function formatDay(ymd: string) {
  const [, m, d] = ymd.split('-');
  return `${Number(m)}月${Number(d)}日`;
}

/** アクセス解析: 期間切り替え + 4つの数字(開かれた/人数/進んだ/進んだ割合) + 推移グラフ */
export function AnalyticsPanel({
  summary24h,
  summary7,
  summary30,
  pvLabel = 'ページが開かれた回数',
  uuLabel = '来た人数',
}: {
  summary24h: AnalyticsSummary;
  summary7: AnalyticsSummary;
  summary30: AnalyticsSummary;
  pvLabel?: string;
  uuLabel?: string;
}) {
  const [period, setPeriod] = useState<Period>('24h');
  const summary = period === '24h' ? summary24h : period === '7d' ? summary7 : summary30;
  const tapRate = summary.pv > 0 ? Math.round((summary.taps / summary.pv) * 1000) / 10 : null;
  const windowStartDay = summary.daily[0]?.date.slice(0, 10) ?? '';
  const tapsPartial = windowStartDay !== '' && windowStartDay < TAP_TRACKING_STARTED_ON;
  const tapNote = tapsPartial ? `${formatDay(TAP_TRACKING_STARTED_ON)}から計測開始のため、それより前は0件です` : undefined;

  return (
    <div className="analytics-console flex flex-col gap-5 rounded-3xl p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">アクセスの動き</h2>
          <p className="mt-1 text-xs text-slate-400">{PERIOD_LABEL[period]}（今の{period === '24h' ? '時間' : '日'}を含む・日本時間）</p>
        </div>
        <div className="inline-flex rounded-lg border border-cyan-300/15 bg-[#0c1b2d] p-0.5">
          {(['24h', '7d', '30d'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              aria-pressed={period === p}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                period === p ? 'bg-gradient-to-r from-cyan-300 to-sky-400 text-slate-950' : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {PERIOD_LABEL[p]}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <StatCard
          label={pvLabel}
          description="リンクからページが表示された回数（PV）"
          value={summary.pv}
          unit="回"
          accent="#67e8f9"
          changePercent={summary.pvChangePercent}
          previousValue={summary.previous.pv}
          previousLabel={PREVIOUS_LABEL[period]}
        />
        <StatCard
          label={uuLabel}
          description="同じスマホ・PCの重複を除いた人数（UU・目安）"
          value={summary.uu}
          unit="人"
          accent="#5eead4"
          changePercent={summary.uuChangePercent}
          previousValue={summary.previous.uu}
          previousLabel={PREVIOUS_LABEL[period]}
        />
        <StatCard
          label="リンク先へ進んだ回数"
          description="ページをタップして、設定したリンク先へ移動した回数"
          value={summary.taps}
          unit="回"
          accent="#fbbf24"
          changePercent={tapsPartial ? null : summary.tapsChangePercent}
          previousValue={tapsPartial ? undefined : summary.previous.taps}
          previousLabel={PREVIOUS_LABEL[period]}
          note={tapNote}
        />
        <StatCard
          label="進んだ割合"
          description="開かれた回数のうち、リンク先へ進んだ割合"
          value={tapRate === null ? '—' : tapRate}
          unit={tapRate === null ? '' : '%'}
          note={tapsPartial ? '計測開始前の期間を含むため、実際より低く出ます' : undefined}
        />
      </div>

      <section className="min-w-0 analytics-surface rounded-2xl border border-cyan-300/15 bg-[#0c1b2d] p-4 sm:p-6" aria-label="アクセス推移">
        <div className="mb-5">
          <h3 className="font-semibold text-slate-100">{period === '24h' ? '1時間ごとの推移' : '1日ごとの推移'}</h3>
          <p className="mt-1 text-xs text-slate-400">{PERIOD_LABEL[period]}・右端は今の{period === '24h' ? '時間' : '日'}（集計途中）</p>
        </div>
        <TrendChart key={period} data={summary.daily.map((d) => ({ date: d.date, value: d.pv, visitors: d.uu, taps: d.taps }))} valueLabel="PV" />
      </section>
      <p className="text-xs leading-relaxed text-slate-400">
        検索エンジンやSNSのリンクプレビュー用ロボットの閲覧は数に含めていません。
        「来た人数」は端末ごとのCookieで数えるため、アプリ内ブラウザの仕様などで同じ人が別人として数えられることがあり、目安の数字です。
        TikTokの招待成立数は、この画面では計測していません。
      </p>
    </div>
  );
}
