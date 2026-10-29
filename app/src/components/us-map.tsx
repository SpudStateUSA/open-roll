import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { FEC_NOTICE, STATES, type StateMoney } from "@/lib/civic/model";
import { HEAT_BINS, compactMoney, heatBin, heatBreaks, inkFor } from "@/lib/civic/heat";
import { US_PATHS } from "@/components/us-paths";
import { cn } from "@/lib/cn";

const NAMES = new Map(STATES.map((state) => [state.abbr, state.name]));

const SMALL_STATES = ["VT", "NH", "MA", "CT", "RI", "NJ", "DE", "MD", "DC"];
const SMALL = new Set(SMALL_STATES);

type Label = { abbr: string; x: number; y: number; roomy: boolean };

/** Sampled cividis stops (colorblind-safe, perceptually even). Dark mode runs dark→bright, light mode bright→dark, so more money is always more contrast. */
const STOPS = [0.12, 0.32, 0.52, 0.72, 0.92];

type Palette = { dark: string[]; light: string[] };

function paletteVars(palette: Palette): CSSProperties {
  const vars: Record<string, string> = {};
  palette.dark.forEach((fill, index) => {
    vars[`--hd${index + 1}`] = fill;
    vars[`--hdi${index + 1}`] = inkFor(fill);
  });
  palette.light.forEach((fill, index) => {
    vars[`--hl${index + 1}`] = fill;
    vars[`--hli${index + 1}`] = inkFor(fill);
  });
  return vars as CSSProperties;
}

function useHeat(heat: StateMoney | null | undefined) {
  const [palette, setPalette] = useState<Palette | null>(null);
  const ready = Boolean(heat?.states.length);
  useEffect(() => {
    if (!ready || palette) return;
    let cancelled = false;
    // Color library loads only once there is data to shade.
    void import("d3-scale-chromatic").then(({ interpolateCividis }) => {
      if (cancelled) return;
      const toHex = (t: number) => {
        const [r, g, b] = (interpolateCividis(t).match(/\d+/g) ?? []).map(Number);
        return `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
      };
      setPalette({ dark: STOPS.map(toHex), light: [...STOPS].reverse().map(toHex) });
    });
    return () => {
      cancelled = true;
    };
  }, [ready, palette]);
  return useMemo(() => {
    if (!heat?.states.length || !palette) return null;
    const byState = new Map(heat.states.map((row) => [row.state, row.raised]));
    const breaks = heatBreaks(heat.states.map((row) => row.raised));
    if (!breaks.length) return null;
    const bin = (abbr: string) => heatBin(byState.get(abbr), breaks);
    const missing = Object.keys(US_PATHS).some((id) => !byState.has(id.toUpperCase()));
    return { byState, breaks, bin, missing, palette, cycle: heat.cycle };
  }, [heat, palette]);
}

function labelPoint(path: SVGPathElement, box: DOMRect): { x: number; y: number } {
  const point = path.ownerSVGElement!.createSVGPoint();
  point.x = box.x + box.width / 2;
  point.y = box.y + box.height / 2;
  if (path.isPointInFill(point)) return { x: point.x, y: point.y };
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (let py = box.y + 2; py < box.y + box.height; py += 3) {
    for (let px = box.x + 2; px < box.x + box.width; px += 3) {
      point.x = px;
      point.y = py;
      if (!path.isPointInFill(point)) continue;
      sx += px;
      sy += py;
      n += 1;
    }
  }
  return n ? { x: sx / n, y: sy / n } : { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

export function UsMap({
  selected,
  onSelect,
  heat: heatData,
}: {
  selected: string | null;
  onSelect: (abbr: string | null) => void;
  heat?: StateMoney | null;
}) {
  const heat = useHeat(heatData);
  const [labels, setLabels] = useState<Label[]>([]);
  const svgRef = useRef<SVGSVGElement>(null);
  const selectRef = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const found: Label[] = [];
    for (const path of svg.querySelectorAll("path")) {
      const abbr = path.getAttribute("data-abbr") ?? "";
      const box = path.getBBox();
      if (!abbr || SMALL.has(abbr) || box.width < 42 || box.height < 30) continue;
      found.push({ abbr, ...labelPoint(path, box), roomy: box.width >= 75 && box.height >= 45 });
    }
    setLabels(found);
  }, []);

  useEffect(() => {
    const close = () => selectRef.current?.blur();
    window.addEventListener("scroll", close, true);
    return () => window.removeEventListener("scroll", close, true);
  }, []);

  const toggle = (abbr: string) => onSelect(selected === abbr ? null : abbr);
  const binAttr = (abbr: string) => {
    const bin = heat?.bin(abbr) ?? 0;
    return bin ? { "data-bin": bin } : {};
  };
  const raisedLabel = (abbr: string) => {
    const raised = heat?.byState.get(abbr);
    return raised != null ? `, ${compactMoney(raised)} raised` : "";
  };
  // Selected state paints last so its outline sits on top of its neighbors.
  const paths = Object.entries(US_PATHS).sort(([a], [b]) => Number(a.toUpperCase() === selected) - Number(b.toUpperCase() === selected));

  return (
    <div className={cn("map-card mb-2 rounded-xl border border-line bg-inset p-4 pb-3", heat && "heat-on")} style={heat ? paletteVars(heat.palette) : undefined}>
      <h2 className="text-xl font-semibold tracking-tight text-fg">Choose a state</h2>
      <p className="mt-1 break-words text-sm text-muted">Tap a state, or search by address below.</p>
      <div className="mt-3 flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-4">
        <svg
          ref={svgRef}
          viewBox="0 0 940 600"
          className="us-map block w-full min-w-0 lg:flex-1"
          role="group"
          aria-label="United States, select a state"
        >
          {paths.map(([id, d]) => {
            const abbr = id.toUpperCase();
            return (
              <path
                key={id}
                d={d}
                data-abbr={abbr}
                {...binAttr(abbr)}
                role="button"
                tabIndex={-1}
                aria-label={`${NAMES.get(abbr) ?? abbr}${raisedLabel(abbr)}`}
                aria-pressed={selected === abbr}
                onClick={() => toggle(abbr)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    toggle(abbr);
                  }
                }}
              />
            );
          })}
          {labels.map((label) => (
            <text
              key={label.abbr}
              x={label.x}
              y={label.y}
              className={cn("state-label", label.roomy && "roomy")}
              textAnchor="middle"
              dominantBaseline="central"
              aria-hidden="true"
              {...binAttr(label.abbr)}
              fill={
                selected === label.abbr
                  ? "var(--color-map-selected-ink)"
                  : heat?.bin(label.abbr)
                    ? "var(--heat-ink)"
                    : "var(--color-fg)"
              }
            >
              {label.abbr}
            </text>
          ))}
        </svg>
        <div className="grid grid-cols-3 gap-1.5 lg:w-44 lg:shrink-0" role="group" aria-label="Smaller states">
          {SMALL_STATES.map((abbr) => (
            <button
              key={abbr}
              type="button"
              aria-pressed={selected === abbr}
              {...binAttr(abbr)}
              aria-label={`${NAMES.get(abbr) ?? abbr} (${abbr})${raisedLabel(abbr)}`}
              onClick={() => toggle(abbr)}
              className="state-chip min-h-11 rounded-lg text-sm font-semibold"
            >
              {abbr}
            </button>
          ))}
        </div>
      </div>
      {heat ? <HeatKey heat={heat} selected={selected} /> : null}
      <label className="relative z-0 mt-3 flex flex-col gap-1 text-sm text-muted">
        Or pick from the list
        <select
          ref={selectRef}
          value={selected ?? ""}
          onChange={(event) => onSelect(event.target.value)}
          className="relative z-0 min-h-11 rounded-lg border border-line bg-bg px-2 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bone"
        >
          <option value="">Choose</option>
          {STATES.map((state) => (
            <option key={state.abbr} value={state.abbr}>
              {state.name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function HeatKey({
  heat,
  selected,
}: {
  heat: NonNullable<ReturnType<typeof useHeat>>;
  selected: string | null;
}) {
  const { breaks, cycle, missing, byState } = heat;
  // Each swatch is labeled with its floor; the next swatch's label is its ceiling.
  const labels = Array.from({ length: HEAT_BINS }, (_, index) => (index === 0 ? `< ${compactMoney(breaks[0])}` : `${compactMoney(breaks[index - 1])}+`));
  const picked = selected ? byState.get(selected) : undefined;
  return (
    <figure className="mt-3 flex flex-col gap-2" aria-label="Map color key">
      <figcaption className="text-sm text-fg">
        Money raised by House and Senate candidates, {cycle - 1}–{String(cycle).slice(2)} cycle
        {selected && picked != null ? (
          <span className="text-muted">
            {" · "}
            {NAMES.get(selected) ?? selected}: <span className="tabular-nums text-fg">{compactMoney(picked)}</span>
          </span>
        ) : null}
      </figcaption>
      <ul className="grid grid-cols-5 gap-1" role="list">
        {labels.map((label, index) => (
          <li key={label} className="flex min-w-0 flex-col gap-1">
            <span className="heat-swatch h-3 rounded-sm" data-bin={index + 1} aria-hidden="true" />
            <span className="truncate text-[11px] tabular-nums text-muted sm:text-xs">{label}</span>
          </li>
        ))}
      </ul>
      {missing ? (
        <p className="flex items-center gap-1.5 text-xs text-muted">
          <span className="inline-block size-3 rounded-sm bg-map" aria-hidden="true" /> No FEC totals for this cycle
        </p>
      ) : null}
      <p className="text-xs leading-relaxed text-faint">Source: FEC openFEC candidate totals. {FEC_NOTICE}</p>
    </figure>
  );
}
