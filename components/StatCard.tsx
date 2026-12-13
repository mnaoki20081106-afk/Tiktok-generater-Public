import { ArrowDown, ArrowUp } from 'lucide-react';

/** 数値タイル。何の数字か(説明)と、比べた相手の実数を併記して読み違えを防ぐ */
export function StatCard({
  label,
  description,
  value,
  unit = '',
  changePercent,
  previousValue,
  previousLabel,
  accent,
  note,
}: {
  label: string;
  /** その数字が何を数えたものかの一言説明 */
  description?: string;
  value: number | string;
  unit?: string;
  changePercent?: number | null;
  /** 比較相手の期間の実数。未指定なら比較行を出さない */
  previousValue?: number;
  /** 例: 「その前の7日間」 */
  previousLabel?: string;
  accent?: string;
  note?: string;
}) {
  const hasCompare = previousValue !== undefined && previousLabel;
  return (
    <div className="analytics-stat rounded-2xl border border-cyan-300/15 bg-[#0c1b2d] p-4">
      <p className="flex items-center gap-2 text-xs font-medium text-slate-300">
        {accent && <span className="h-2 w-2 rounded-full" style={{ background: accent }} />}
        {label}
      </p>
      {description && <p className="mt-0.5 text-[11px] leading-snug text-slate-400">{description}</p>}
      <div className="mt-2 flex flex-wrap items-baseline gap-2">
        <p className="text-3xl font-semibold tabular-nums text-slate-100">
          {typeof value === 'number' ? value.toLocaleString() : value}
          {unit && <span className="ml-0.5 text-base font-medium text-slate-300">{unit}</span>}
        </p>
        {changePercent != null && (
          <span
            className="flex items-center gap-0.5 text-xs font-medium"
            style={{ color: changePercent >= 0 ? '#5eead4' : '#fda4af' }}
          >
            {changePercent >= 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
            {Math.abs(changePercent)}%
          </span>
        )}
      </div>
      {hasCompare && (
        <p className="mt-1 text-[11px] text-slate-400">
          {previousLabel}は {previousValue.toLocaleString()}{unit}
          {changePercent == null && previousValue === 0 ? '(0件のため増減率なし)' : ''}
        </p>
      )}
      {note && <p className="mt-1 text-[11px] text-amber-200/80">{note}</p>}
    </div>
  );
}
