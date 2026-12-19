"use client";
import { useId, useMemo, useState } from "react";
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  ReferenceLine,
  ReferenceDot,
} from "recharts";
import {
  amountAt,
  timeline,
  formatTime,
  nextClock,
  HOUR,
  type Caffeine,
  type Profile,
} from "@/lib/model";
export function Curve({
  entries,
  profile,
  now,
  scenario,
  planning = false,
}: {
  entries: Caffeine[];
  profile: Profile;
  now: number;
  scenario?: Caffeine;
  planning?: boolean;
}) {
  const [inspected, setSelected] = useState<number | null>(null);
  const gradientId = useId().replaceAll(":", "");
  const bed = useMemo(
    () => nextClock(now, profile.bedtime, profile.timezone),
    [now, profile.bedtime, profile.timezone],
  );
  // Show recent drinks even just after midnight. Jump ahead for a distant bedtime.
  const recent = Math.floor(now / HOUR) * HOUR - 8 * HOUR;
  const [lookAhead, setLookAhead] = useState(false);
  const start = planning || lookAhead ? now : recent,
    end = start + 24 * HOUR;
  const selected = Math.min(end, Math.max(start, inspected ?? now));
  const actuals = useMemo(
    () => timeline(entries, start, 289, profile.halfLife),
    [entries, start, profile.halfLife],
  );
  const points = useMemo(() => {
    const series = actuals.map((actual, i) => {
      const t = start + i * 300000;
      return {
        t,
        actual,
        scenario: scenario ? actual + amountAt([scenario], t, profile.halfLife) : undefined,
      };
    });
    if (!planning && now > start && now < end && !series.some((x) => x.t === now))
      series.splice(Math.ceil((now - start) / 300000), 0, {
        t: now,
        actual: amountAt(entries, now, profile.halfLife),
        scenario: undefined,
      });
    return series.map((p) => ({
      ...p,
      past: p.t <= now || planning ? p.actual : null,
      future: !planning && p.t >= now ? p.actual : null,
    }));
  }, [actuals, start, scenario, profile.halfLife, entries, now, end, planning]);
  const yMax = useMemo(
    () => Math.max(120, ...points.map((x) => Math.max(x.actual, x.scenario ?? 0))) * 1.15,
    [points],
  );
  const yStep = Math.max(20, Math.ceil(yMax / 4 / 10) * 10),
    yTicks = Array.from({ length: 5 }, (_, i) => i * yStep);
  const selectedPoint = useMemo(
    () => ({
      actual: amountAt(entries, selected, profile.halfLife),
      scenario: scenario ? amountAt([...entries, scenario], selected, profile.halfLife) : undefined,
    }),
    [entries, selected, profile.halfLife, scenario],
  );
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: profile.timezone,
    weekday: "short",
  });
  const ticks = Array.from({ length: 5 }, (_, i) => start + i * 6 * HOUR);
  const sliderMax = Math.round((end - start) / 300000),
    sliderValue = Math.round((Math.min(end, Math.max(start, selected)) - start) / 300000);
  function inspect(event: React.MouseEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const fraction = (event.clientX - box.left - 6) / Math.max(1, box.width - 12);
    const index = Math.max(0, Math.min(288, Math.round(fraction * 288)));
    setSelected(start + index * 300000);
  }
  return (
    <>
      <div className="curve-markers" role="group" aria-label="Inspect your caffeine level">
        <button
          type="button"
          aria-pressed={inspected === null}
          onClick={() => {
            setLookAhead(false);
            setSelected(null);
          }}
        >
          Now
        </button>
        <button
          type="button"
          aria-pressed={inspected === bed}
          onClick={() => {
            setLookAhead(bed > recent + 24 * HOUR);
            setSelected(bed);
          }}
        >
          Bedtime
        </button>
      </div>
      {scenario && (
        <div className="chart-legend">
          <span>
            <i />
            Without drink
          </span>
          {scenario && (
            <span>
              <i className="scenario-dot" />
              With drink
            </span>
          )}
        </div>
      )}
      <div
        className="curve"
        role="img"
        onClick={inspect}
        onPointerMove={(e) => {
          if (e.buttons === 1) inspect(e);
        }}
        aria-label="Estimated active caffeine in milligrams over 24 hours. Tap or drag to inspect a time, or use the keyboard slider."
      >
        <ResponsiveContainer
          width="100%"
          height="100%"
          initialDimension={{ width: 640, height: 260 }}
        >
          <ComposedChart
            data={points}
            margin={{ top: 10, right: 6, bottom: 8, left: 6 }}
            accessibilityLayer={false}
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--chart)" stopOpacity={0.32} />
                <stop offset="100%" stopColor="var(--chart)" stopOpacity={0.015} />
              </linearGradient>
            </defs>
            <XAxis type="number" dataKey="t" domain={[start, end]} ticks={ticks} hide />
            <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 5" />
            <YAxis
              hide
              width={0}
              domain={[0, yStep * 4]}
              ticks={yTicks}
              tickFormatter={(v) => `${Math.round(v)}`}
              tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
              axisLine={false}
              tickLine={false}
            />
            {selected !== now && (
              <ReferenceLine x={now} stroke="var(--chart)" strokeDasharray="4 4" />
            )}
            {bed <= end && selected !== bed && (
              <ReferenceLine x={bed} stroke="var(--gold)" strokeDasharray="3 5" />
            )}
            <ReferenceLine x={selected} stroke="var(--chart)" strokeDasharray="4 4" />
            <Area
              dataKey="past"
              name="Estimated caffeine"
              type="monotone"
              stroke={scenario ? "var(--muted-foreground)" : "var(--chart)"}
              strokeDasharray={scenario ? "5 5" : undefined}
              strokeWidth={scenario ? 2 : 3}
              fill={scenario ? "none" : `url(#${gradientId})`}
              isAnimationActive={false}
            />
            {!planning && (
              <Line
                dataKey="future"
                type="monotone"
                stroke="var(--chart)"
                strokeWidth={2.5}
                strokeDasharray="5 5"
                dot={false}
                isAnimationActive={false}
              />
            )}
            {scenario && (
              <Line
                dataKey="scenario"
                name="With planned drink"
                type="monotone"
                stroke="var(--chart)"
                strokeWidth={3}
                dot={false}
                isAnimationActive={false}
              />
            )}
            <ReferenceDot
              x={selected}
              y={selectedPoint.scenario ?? selectedPoint.actual}
              r={6}
              stroke="var(--background)"
              strokeWidth={2}
              fill="var(--marker)"
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="chart-inspector" aria-live="polite">
        {inspected === null && "Now · "}
        <strong>{formatTime(selected, profile.timezone)}</strong>
        {inspected !== null && (
          <>
            {" "}
            {weekday.format(selected)} <span>{Math.round(selectedPoint.actual)} mg</span>
            {scenario && <span>→ {Math.round(selectedPoint.scenario ?? 0)} mg</span>}
          </>
        )}
      </div>
      <div className="chart-slider-wrap">
        <div className="chart-slider-labels">
          {ticks.map((t) => (
            <span key={t}>{formatTime(t, profile.timezone)}</span>
          ))}
        </div>
        <label className="chart-slider">
          <span className="sr-only">Inspect a time in the chart</span>
          <input
            type="range"
            min="0"
            max={sliderMax}
            step="1"
            value={sliderValue}
            aria-valuetext={`${weekday.format(selected)} ${formatTime(selected, profile.timezone)}, ${Math.round(selectedPoint.actual)} milligrams${scenario ? ", with planned drink " + Math.round(selectedPoint.scenario ?? 0) + " milligrams" : ""}`}
            onChange={(e) => setSelected(start + Number(e.target.value) * 300000)}
          />
        </label>
      </div>
      <details className="chart-details">
        <summary>30-minute estimates</summary>
        <div className="table-scroll">
          <table>
            <caption>
              {profile.activeMin !== null && profile.activeMax !== null
                ? "Preferred range " + profile.activeMin + "–" + profile.activeMax + " mg. "
                : ""}
              Estimates use your current {profile.halfLife}-hour half-life. Times in{" "}
              {profile.timezone}.
            </caption>
            <thead>
              <tr>
                <th>Time</th>
                <th>Estimated caffeine</th>
                {scenario && <th>With planned drink</th>}
              </tr>
            </thead>
            <tbody>
              {points
                .filter((p) => (p.t - start) % 1800000 === 0)
                .map((p) => (
                  <tr key={p.t}>
                    <td>
                      {weekday.format(p.t)} {formatTime(p.t, profile.timezone)}
                    </td>
                    <td>{Math.round(p.actual)} mg</td>
                    {scenario && <td>{Math.round(p.scenario ?? 0)} mg</td>}
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}
