import { useMemo, useState, type CSSProperties } from 'react';
import { addDays, dayKey, daysBetween, parseDay } from '../lib/date';
import { useL, useLang } from '../lib/i18n';
import { citationForecast, forecastPath } from '../store/forecast';
import { fmtTick, niceTicks, smooth, useWidth } from '../ui/charts';
import { Segmented } from '../ui/kit';

const KEY = 'lifeos:cite-forecast-target';
const QUICK = [
  ['3m', 91],
  ['6m', 182],
  ['1y', 365],
  ['2y', 730],
] as const;

/**
 * Research → Citations over time, with the forecast on: your history, the fitted curve over it,
 * and the projection (with an 80% range) up to the day you pick.
 */
export function CiteForecast({ days, log, shown, byYear }: { days: { day: string; total: number }[]; log: { date: string; total: number }[]; shown: { day: string; total: number }[]; byYear?: { year: number; citations: number }[] }) {
  const L = useL();
  const lang = useLang();
  const today = dayKey();
  const [target, setTarget] = useState(() => {
    try {
      const v = localStorage.getItem(KEY);
      if (v && v > today) return v;
    } catch {
      /* ignore */
    }
    return addDays(today, 365);
  });
  const pick = (d: string) => {
    if (!d || d <= today) return;
    setTarget(d);
    try {
      localStorage.setItem(KEY, d);
    } catch {
      /* ignore */
    }
  };
  // fitted on the recorded totals only (the chart's carried-forward days would flatten the pace)
  const f = useMemo(() => citationForecast(log.map((x) => ({ day: x.date, total: x.total })), byYear, today), [log, byYear, today]);
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const fmt = (d: string, y = false) => parseDay(d).toLocaleDateString(lang === 'zh' ? 'zh-CN' : 'en-US', y ? { year: 'numeric', month: 'short', day: 'numeric' } : { year: '2-digit', month: 'numeric', day: 'numeric' });

  if (!f) return <p className="muted small">{L('数据还不够：需要至少两周的每日引用记录，或者 Google Scholar 上至少 3 个完整年份的引用数。', 'Not enough data yet: it needs two weeks of daily totals, or at least 3 full years of citations from Google Scholar.')}</p>;

  const end = f.at(target);
  const ahead = forecastPath(f, target, 48);
  const hist = shown.length ? shown : days.slice(-1);
  const start = hist[0].day;
  const span = Math.max(1, daysBetween(start, target));
  const height = 240;
  const pad = { l: 44, r: 16, t: 16, b: 26 };
  const iw = Math.max(10, w - pad.l - pad.r);
  const ih = height - pad.t - pad.b;
  const lo = Math.min(...hist.map((x) => x.total));
  const hi = Math.max(end.hi, ...hist.map((x) => x.total));
  const base = Math.max(0, Math.floor(lo - (hi - lo) * 0.08));
  const ticks = niceTicks(hi - base).map((t) => t + base);
  const top = ticks.at(-1)!;
  const sx = (d: string) => pad.l + (daysBetween(start, d) / span) * iw;
  const sy = (v: number) => pad.t + ih - ((v - base) / (top - base || 1)) * ih;
  // fitted curve over the past, then the projection ahead
  const fitPts = Array.from({ length: 30 }, (_, i) => addDays(start, Math.round((i / 29) * daysBetween(start, today)))).map((d) => [sx(d), sy(f.at(d).mid)] as [number, number]);
  const histPts = hist.map((x) => [sx(x.day), sy(x.total)] as [number, number]);
  const histLine = smooth(histPts);
  const area = histPts.length ? `${histLine} L${histPts.at(-1)![0]},${pad.t + ih} L${histPts[0][0]},${pad.t + ih} Z` : '';
  const band = `M${ahead.map((p) => `${sx(p.day)},${sy(p.hi)}`).join(' L')} L${[...ahead].reverse().map((p) => `${sx(p.day)},${sy(p.lo)}`).join(' L')} Z`;
  const ahead2 = ahead.map((p) => [sx(p.day), sy(p.mid)] as [number, number]);
  const gain = Math.round(end.mid - f.now);
  const hoverDay = hover != null ? addDays(start, hover) : null;
  const hp = hoverDay ? f.at(hoverDay) : null;
  const actual = hoverDay && hoverDay <= today ? hist.find((x) => x.day === hoverDay)?.total : undefined;

  return (
    <div className="cf">
      <div className="cf-ctrl">
        <span className="muted small">{L('预测到', 'Forecast to')}</span>
        <input className="input input-sm" type="date" min={addDays(today, 1)} value={target} onChange={(e) => pick(e.target.value)} aria-label={L('预测到哪一天', 'Forecast to which day')} />
        <Segmented
          size="sm"
          value={(QUICK.find(([, d]) => addDays(today, d) === target)?.[0] ?? '') as '3m'}
          onChange={(v) => pick(addDays(today, QUICK.find(([k]) => k === v)![1]))}
          options={QUICK.map(([k]) => ({ value: k as '3m', label: { '3m': L('3 个月', '3 mo'), '6m': L('半年', '6 mo'), '1y': L('1 年', '1 yr'), '2y': L('2 年', '2 yr') }[k] }))}
        />
      </div>
      <p className="cf-head">
        {L(`预计到 ${fmt(target, true)}：`, `By ${fmt(target, true)}: `)}
        <b className="num">{Math.round(end.mid).toLocaleString()}</b>
        {L(' 次引用', ' citations')} <span className="muted num">{L(`（80% 可能在 ${Math.round(end.lo).toLocaleString()}–${Math.round(end.hi).toLocaleString()}）`, `(80% range ${Math.round(end.lo).toLocaleString()}–${Math.round(end.hi).toLocaleString()})`)}</span>
        <span className="pos num"> +{gain.toLocaleString()}</span>
      </p>
      <div ref={ref} className="chart cf-chart" style={{ height, '--tone': 'var(--c-spirit)' } as CSSProperties}>
        {w > 0 && (
          <svg
            width={w}
            height={height}
            onPointerMove={(e) => {
              const r = (e.currentTarget as SVGElement).getBoundingClientRect();
              const x = (e.clientX - r.left - pad.l) / iw;
              setHover(Math.max(0, Math.min(span, Math.round(x * span))));
            }}
            onPointerLeave={() => setHover(null)}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line x1={pad.l} x2={w - pad.r} y1={sy(t)} y2={sy(t)} className="grid" />
                <text x={pad.l - 8} y={sy(t)} className="tick" textAnchor="end" dominantBaseline="middle">
                  {fmtTick(Math.round(t))}
                </text>
              </g>
            ))}
            <text x={pad.l} y={height - 6} className="tick" textAnchor="start">
              {fmt(start)}
            </text>
            {sx(today) - pad.l > 60 && w - pad.r - sx(today) > 60 && (
              <text x={sx(today)} y={height - 6} className="tick" textAnchor="middle">
                {L('今天', 'Today')}
              </text>
            )}
            <text x={w - pad.r} y={height - 6} className="tick" textAnchor="end">
              {fmt(target)}
            </text>
            <path d={band} className="cf-band" />
            <path d={area} className="area" />
            <path d={histLine} className="line" />
            <path d={smooth(fitPts)} className="cf-fit" />
            <path d={smooth(ahead2)} className="cf-ahead" />
            <line x1={sx(today)} x2={sx(today)} y1={pad.t} y2={pad.t + ih} className="cf-today" />
            <circle cx={sx(target)} cy={sy(end.mid)} r={5} className="cf-target" />
            {hoverDay && hp && (
              <>
                <line x1={sx(hoverDay)} x2={sx(hoverDay)} y1={pad.t} y2={pad.t + ih} className="cross" />
                <circle cx={sx(hoverDay)} cy={sy(actual ?? hp.mid)} r={4.5} className="dot" />
              </>
            )}
          </svg>
        )}
        {hoverDay && hp && (
          <div className="tip" style={{ left: Math.min(w - 170, Math.max(0, sx(hoverDay) - 85)), top: 4 }}>
            <span className="tip-k">{fmt(hoverDay, true)}</span>
            {actual != null && <span className="tip-v num">{L(`实际 ${actual.toLocaleString()}`, `Actual ${actual.toLocaleString()}`)}</span>}
            <span className={actual != null ? 'tip-k num' : 'tip-v num'}>
              {hoverDay <= today ? L(`拟合 ${Math.round(hp.mid).toLocaleString()}`, `Fitted ${Math.round(hp.mid).toLocaleString()}`) : `${L('预测', 'Forecast')} ${Math.round(hp.mid).toLocaleString()} (${Math.round(hp.lo).toLocaleString()}–${Math.round(hp.hi).toLocaleString()})`}
            </span>
          </div>
        )}
      </div>
      <ul className="cf-legend small">
        <li>
          <i className="cf-k-hist" /> {L('实际', 'Actual')}
        </li>
        <li>
          <i className="cf-k-fit" /> {L('拟合曲线', 'Fitted curve')}
        </li>
        <li>
          <i className="cf-k-band" /> {L('预测（80% 区间）', 'Forecast (80% range)')}
        </li>
      </ul>
      <p className="muted small cf-how">
        {L('依据：', 'Based on: ')}
        {L(`当前增速约每年 +${Math.round(f.pace)}`, `a current pace of ~${Math.round(f.pace)} a year`)}
        {f.basis.recentPace != null && f.basis.yearlyPace != null
          ? L(`（近 ${f.basis.recentDays} 天的走势是每年 +${Math.round(f.basis.recentPace)}，按年份趋势是 +${Math.round(f.basis.yearlyPace)}，按各自的可靠程度加权）`, ` (the last ${f.basis.recentDays} days say +${Math.round(f.basis.recentPace)}, the yearly trend +${Math.round(f.basis.yearlyPace)}; weighted by how reliable each is)`)
          : f.basis.recentPace != null
            ? L(`（近 ${f.basis.recentDays} 天的走势）`, ` (from the last ${f.basis.recentDays} days)`)
            : L('（按年份趋势推算）', ' (from the yearly trend)')}
        {f.basis.years.length >= 3
          ? L(`；${f.basis.years[0]}–${f.basis.years.at(-1)} 年每年引用量的变化：每年${f.growth >= 0 ? '多' : '少'} ${Math.abs(Math.round(f.growth))} 次`, `; ${f.basis.years[0]}–${f.basis.years.at(-1)} yearly counts: ${f.growth >= 0 ? '+' : '−'}${Math.abs(Math.round(f.growth))} a year each year`)
          : L('；还没有足够的年份数据，按当前增速直线外推', '; not enough yearly data yet, so a straight line at the current pace')}
        {f.fit && L(`。拟合度 R² ${f.fit.r2.toFixed(2)}，近期每个点平均偏差 ±${f.fit.mae.toFixed(1)}。`, `. Fit R² ${f.fit.r2.toFixed(2)}, recent points off by ±${f.fit.mae.toFixed(1)} on average.`)}
        {L(' 越远越不确定，仅供参考。', ' The further out, the less certain — a guide, not a promise.')}
      </p>
    </div>
  );
}
