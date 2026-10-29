import { useEffect, useRef, useState } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { compactMoney } from "@/lib/civic/heat";
import { formatMoney, type MoneyHistory } from "@/lib/civic/model";

type Theme = { fg: string; muted: string; line: string; gold: string };

function readTheme(): Theme {
  const css = getComputedStyle(document.documentElement);
  const light = document.documentElement.dataset.theme === "light";
  return {
    fg: css.getPropertyValue("--color-fg").trim() || "#f3f0e8",
    muted: css.getPropertyValue("--color-muted").trim() || "#8b95a4",
    line: css.getPropertyValue("--color-line").trim() || "#262c36",
    gold: light ? "#8a6233" : "#d4b483",
  };
}

/** Re-reads palette when the app's light/dark toggle flips data-theme. */
function useTheme(): Theme | null {
  const [theme, setTheme] = useState<Theme | null>(null);
  useEffect(() => {
    setTheme(readTheme());
    const observer = new MutationObserver(() => setTheme(readTheme()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);
  return theme;
}

const SERIES = [
  { key: "raised", label: "Raised", dash: undefined, color: (t: Theme) => t.fg },
  { key: "spent", label: "Spent", dash: [6, 4], color: (t: Theme) => t.gold },
  { key: "cash", label: "Cash on hand", dash: [2, 3], color: (t: Theme) => t.muted },
] as const;

export default function MoneyChart({ history }: { history: MoneyHistory }) {
  const box = useRef<HTMLDivElement>(null);
  const theme = useTheme();
  const cycles = history.cycles;

  useEffect(() => {
    const node = box.current;
    if (!node || !theme) return;
    const data: uPlot.AlignedData = [
      cycles.map((row) => row.cycle),
      ...SERIES.map((series) => cycles.map((row) => row[series.key])),
    ];
    const axis = { stroke: theme.muted, grid: { stroke: theme.line, width: 1 }, ticks: { stroke: theme.line, width: 1 }, font: "12px 'Public Sans Variable', system-ui, sans-serif" };
    const opts: uPlot.Options = {
      width: node.clientWidth,
      height: node.clientWidth < 500 ? 200 : 240,
      padding: [12, 20, 0, 0],
      cursor: { drag: { x: false, y: false }, points: { size: 8 } },
      legend: { show: true, live: true },
      scales: { x: { time: false } },
      axes: [
        { ...axis, values: (_u, ticks) => ticks.map((tick) => (Number.isInteger(tick) ? String(tick) : "")), incrs: [2, 4, 6, 8, 10] },
        { ...axis, size: 56, values: (_u, ticks) => ticks.map((tick) => compactMoney(tick)) },
      ],
      series: [
        { label: "Cycle", value: (_u, value) => (value == null ? "—" : String(value)) },
        ...SERIES.map((series) => ({
          label: series.label,
          stroke: series.color(theme),
          width: 2,
          dash: series.dash ? [...series.dash] : undefined,
          points: { show: true, size: 6, fill: series.color(theme) },
          value: (_u: uPlot, value: number | null) => (value == null ? "—" : formatMoney(Math.round(value))),
        })),
      ],
    };
    const plot = new uPlot(opts, data, node);
    const resize = new ResizeObserver(() => plot.setSize({ width: node.clientWidth, height: node.clientWidth < 500 ? 200 : 240 }));
    resize.observe(node);
    return () => {
      resize.disconnect();
      plot.destroy();
    };
  }, [cycles, theme]);

  const first = cycles[0]?.cycle;
  const last = cycles[cycles.length - 1]?.cycle;
  return (
    <figure className="money-chart rounded-xl border border-line bg-surface px-3 pt-3 pb-2">
      <figcaption className="text-sm font-semibold">
        Money by cycle, {first}–{last}
      </figcaption>
      <div ref={box} className="mt-2 min-h-[200px] w-full" role="img" aria-label={`Line chart of money raised, spent, and cash on hand per two-year cycle from ${first} to ${last}. Numbers are in the table below.`} />
      <table className="sr-only">
        <caption>Money by cycle</caption>
        <thead>
          <tr>
            <th scope="col">Cycle</th>
            <th scope="col">Raised</th>
            <th scope="col">Spent</th>
            <th scope="col">Cash on hand</th>
          </tr>
        </thead>
        <tbody>
          {cycles.map((row) => (
            <tr key={row.cycle}>
              <th scope="row">{row.cycle}</th>
              <td>{formatMoney(row.raised == null ? null : Math.round(row.raised))}</td>
              <td>{formatMoney(row.spent == null ? null : Math.round(row.spent))}</td>
              <td>{formatMoney(row.cash == null ? null : Math.round(row.cash))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 text-xs leading-relaxed text-faint">Source: FEC openFEC candidate totals, one point per two-year cycle. Cash on hand is at the end of each cycle&apos;s last report.</p>
    </figure>
  );
}
