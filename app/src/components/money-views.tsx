import { ExternalLink } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Crossfade, Message, Skeletons } from "@/components/civic";
import { DataTable, type Col } from "@/components/data-table";
import { moneyHistory, pacGifts, pacProfile } from "@/lib/civic/api";
import { cached, readStale } from "@/lib/civic/cache";
import {
  formatDate,
  formatMoney,
  type MoneyHistory,
  type MoneyTotals,
  type PacGift,
  type PacProfile,
  type ReceiptRow,
  type SpendRow,
  type StateShare,
  type VoteRow,
} from "@/lib/civic/model";

// Money views shared by /official and /money. Kept out of route files so the
// route splitter can keep tables and charts off the home-page bundle.

const MONEY_LABELS = ["Raised", "Spent", "Cash"] as const;

// uPlot only loads when a Money view has two or more cycles to draw.
const MoneyChart = lazy(() => import("@/components/money-chart"));

const COUNT_MS = 800;
const COUNT_EASING = "easeOutCubic";

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(prefersReducedMotion);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReduced(media.matches);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);
  return reduced;
}

function easeOutCubic(t: number) {
  return 1 - (1 - t) ** 3;
}

function shownMoney(value: number | null, progress: number) {
  if (value == null || Number.isNaN(value)) return formatMoney(value);
  return formatMoney(Math.round(value * Math.min(1, progress)));
}

function MoneyHeadlines({
  raised,
  spent,
  cash,
  play,
  token = 0,
}: {
  raised: number | null;
  spent: number | null;
  cash: number | null;
  play: boolean;
  token?: number;
}) {
  const reduced = usePrefersReducedMotion();
  const animate = play && !reduced;
  const [progress, setProgress] = useState(() => (animate ? 0 : 1));

  useEffect(() => {
    if (!animate) {
      setProgress(1);
      return;
    }
    setProgress(0);
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / COUNT_MS);
      setProgress(easeOutCubic(t));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [animate, token]);

  const values = { Raised: raised, Spent: spent, Cash: cash };
  return (
    <dl
      className="money-count grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-line bg-line"
      data-count-up={animate ? COUNT_EASING : "instant"}
      data-count-ms={COUNT_MS}
    >
      {MONEY_LABELS.map((label) => {
        const value = values[label];
        return (
        <div key={label} className="min-w-0 bg-surface px-3 py-3">
          <dt className="text-xs text-muted">{label}</dt>
          <dd
            className="money-count mt-1 text-[15px] font-semibold tracking-tight tabular-nums min-[420px]:text-base md:text-xl"
            data-count-up={animate ? COUNT_EASING : "instant"}
            data-count-ms={COUNT_MS}
            data-count-to={value ?? ""}
            aria-label={shownMoney(value, 1)}
          >
            {shownMoney(value, animate ? progress : 1)}
          </dd>
        </div>
        );
      })}
    </dl>
  );
}

const geoPlayed = new Set<string>();

function geoWidth(total: number, top: number) {
  return `${Math.max(4, Math.round((total / top) * 100))}%`;
}

function GeoBars({ rows, mark }: { rows: StateShare[]; mark: string }) {
  const reduced = usePrefersReducedMotion();
  const [grown, setGrown] = useState(() => prefersReducedMotion() || geoPlayed.has(mark));
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (reduced || geoPlayed.has(mark)) {
      setGrown(true);
      return;
    }
    const node = ref.current;
    if (!node) return;
    let cancel = false;
    const observer = new IntersectionObserver(
      (entries) => {
        if (cancel || !entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        requestAnimationFrame(() => {
          if (cancel) return;
          geoPlayed.add(mark);
          setGrown(true);
        });
      },
      { threshold: 0 },
    );
    observer.observe(node);
    return () => {
      cancel = true;
      observer.disconnect();
    };
  }, [reduced, mark]);

  const top = rows[0]?.total ?? 0;
  return (
    <div ref={ref} className="rounded-xl border border-line bg-surface px-3 py-3">
      <p className="text-sm font-semibold">Where the money comes from</p>
      <ul className="mt-2 flex flex-col gap-1.5">
        {rows.map((row, index) => (
          <li key={row.state} className="grid grid-cols-[1.75rem_1fr_auto] items-center gap-2">
            <span className="text-xs font-semibold">{row.state}</span>
            <span className="h-1.5 overflow-hidden rounded-full bg-line" aria-hidden="true">
              <span
                className="geo-bar block h-full rounded-full bg-bone"
                style={{
                  width: grown && top > 0 ? geoWidth(row.total, top) : "0%",
                  transitionDelay: reduced ? "0ms" : `${index * 60}ms`,
                }}
              />
            </span>
            <span className="text-xs tabular-nums text-muted">
              {row.share < 1 ? "<1%" : `${row.share}%`} · {formatMoney(row.total)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const time = (value: string | null) => {
  const at = value ? Date.parse(value) : NaN;
  return Number.isNaN(at) ? undefined : at;
};
const money = (value: number | null) => (value == null ? undefined : value);
const AMOUNT_SORT: [string, string] = ["smallest first", "largest first"];
const NAME_SORT: [string, string] = ["A–Z", "Z–A"];
const DATE_SORT: [string, string] = ["oldest first", "newest first"];

const VOTE_COLUMNS: Col<VoteRow>[] = [
  { id: "question", header: "Question", value: (vote) => vote.question, cell: (vote) => <span className="font-medium text-fg">{vote.question}</span>, sortLabels: NAME_SORT },
  { id: "position", header: "Vote", value: (vote) => vote.position, cell: (vote) => <span className="font-semibold text-fg">{vote.position}</span>, facet: true, sortLabels: NAME_SORT },
  { id: "result", header: "Result", value: (vote) => vote.result ?? undefined, wide: true },
  { id: "bill", header: "Bill", value: (vote) => vote.billLabel ?? undefined, wide: true },
  { id: "date", header: "Date", kind: "date", value: (vote) => time(vote.date), cell: (vote) => formatDate(vote.date), wide: true, sortLabels: DATE_SORT },
];

const RECEIPT_COLUMNS: Col<ReceiptRow>[] = [
  { id: "name", header: "Contributor", value: (row) => row.name, cell: (row) => <span className="break-words font-medium text-fg">{row.name}</span>, sortLabels: NAME_SORT },
  { id: "employer", header: "Employer", value: (row) => row.employer ?? undefined, wide: true },
  { id: "occupation", header: "Occupation", value: (row) => row.occupation ?? undefined, wide: true },
  { id: "date", header: "Date", kind: "date", value: (row) => time(row.date), cell: (row) => formatDate(row.date), wide: true, sortLabels: DATE_SORT },
  { id: "amount", header: "Amount", kind: "number", value: (row) => money(row.amount), cell: (row) => formatMoney(row.amount), sortLabels: AMOUNT_SORT },
];

const SPEND_COLUMNS: Col<SpendRow>[] = [
  { id: "name", header: "Paid to", value: (row) => row.name.trim() || "Name not reported", cell: (row) => <span className="break-words font-medium text-fg">{row.name.trim() || "Name not reported"}</span>, sortLabels: NAME_SORT },
  { id: "purpose", header: "Purpose", value: (row) => row.purpose ?? undefined, wide: true },
  { id: "count", header: "Payments", kind: "number", value: (row) => row.count, wide: true, sortLabels: ["fewest first", "most first"] },
  { id: "amount", header: "Amount", kind: "number", value: (row) => money(row.amount), cell: (row) => formatMoney(row.amount), sortLabels: AMOUNT_SORT },
];

function pacColumns(open: string | null, setOpen: (id: string | null) => void): Col<PacGift>[] {
  return [
    {
      id: "name",
      header: "PAC",
      value: (pac) => pac.name,
      sortLabels: NAME_SORT,
      cell: (pac) => (
        <button
          type="button"
          className="flex min-h-11 w-full items-center gap-2 text-left font-medium text-fg underline decoration-line underline-offset-4"
          aria-expanded={open === pac.committeeId}
          onClick={() => setOpen(open === pac.committeeId ? null : pac.committeeId)}
        >
          <span className="min-w-0 break-words">{pac.name}</span>
        </button>
      ),
    },
    { id: "gifts", header: "Gifts", kind: "number", value: (pac) => pac.gifts, wide: true, sortLabels: ["fewest first", "most first"] },
    { id: "total", header: "Total", kind: "number", value: (pac) => pac.total, cell: (pac) => formatMoney(pac.total), sortLabels: AMOUNT_SORT },
  ];
}

function MoneyBlock({
  totals,
  receipts,
  spending,
  byState,
}: {
  totals: MoneyTotals;
  receipts: ReceiptRow[];
  spending: SpendRow[];
  byState: StateShare[];
}) {
  const [pacs, setPacs] = useState<PacGift[] | null>(null);
  const [pacNote, setPacNote] = useState<string | null>(null);
  const [pacError, setPacError] = useState<string | null>(null);
  const [pacHold, setPacHold] = useState<string | null>(null);
  const [openPac, setOpenPac] = useState<string | null>(null);
  const pacCols = useMemo(() => pacColumns(openPac, setOpenPac), [openPac]);
  const [history, setHistory] = useState<MoneyHistory | null>(null);

  useEffect(() => {
    let cancelled = false;
    setHistory(null);
    void cached(`money-history:v1:${totals.candidateId}`, false, () => moneyHistory({ data: { candidateId: totals.candidateId } })).then((result) => {
      // The chart is extra: on failure the rest of the Money view stands on its own.
      if (!cancelled && result.ok) setHistory(result.data);
    });
    return () => {
      cancelled = true;
    };
  }, [totals.candidateId]);

  useEffect(() => {
    let cancelled = false;
    const cacheKey = `pacs:v5:${totals.candidateId}:${totals.cycle}`;
    setPacs(null);
    setPacError(null);
    setPacNote(null);
    setPacHold(null);
    void cached(cacheKey, false, () => pacGifts({ data: { candidateId: totals.candidateId, cycle: totals.cycle } })).then((result) => {
      if (cancelled) return;
      if (result.ok) {
        setPacs(result.data.pacs);
        setPacNote(result.data.note);
        return;
      }
      const transient = result.code === "rate_limit" || result.code === "network" || (result.code === "api_error" && /\b5\d\d\b/.test(result.message));
      if (transient) {
        const stale = readStale<{ pacs: PacGift[]; note: string | null }>(cacheKey);
        if (stale && Array.isArray(stale.data.pacs)) {
          setPacs(stale.data.pacs);
          setPacNote(stale.data.note);
          return;
        }
        setPacHold("PAC list is temporarily unavailable.");
        return;
      }
      setPacError(result.message);
    });
    return () => {
      cancelled = true;
    };
  }, [totals.candidateId, totals.cycle]);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <p className="break-words text-sm text-muted">
          {totals.cycle} cycle{totals.coverageEnd ? ` · coverage through ${formatDate(totals.coverageEnd)}` : ""}.
        </p>
        <a
          href={`https://www.fec.gov/data/candidate/${totals.candidateId}/?cycle=${totals.cycle}`}
          className="inline-flex min-h-11 items-center gap-1.5 text-sm text-fg underline decoration-faint underline-offset-4"
          target="_blank"
          rel="noreferrer"
        >
          FEC filings <ExternalLink className="size-4 shrink-0" aria-hidden="true" />
        </a>
      </div>
      {history && history.cycles.length > 1 ? (
        <Suspense fallback={<div className="h-[260px] animate-pulse rounded-xl border border-line bg-surface" aria-hidden="true" />}>
          <MoneyChart history={history} />
        </Suspense>
      ) : null}
      {byState.length > 0 ? <GeoBars rows={byState} mark={totals.candidateId} /> : null}
      <section className="flex flex-col gap-2">
        <h2 className="text-xl font-semibold tracking-tight text-fg">PACs, largest first</h2>
          {pacError ? <Message tone="error" title="PAC list failed" body={pacError} /> : null}
          {pacHold ? <p className="text-sm text-muted">{pacHold}</p> : null}
          <Crossfade
            pending={!pacs && !pacError && !pacHold}
            fallback={<Skeletons count={3} label="Fetching records" />}
          >
            {pacNote ? <p className="text-sm text-muted">{pacNote}</p> : null}
            {pacs && pacs.length === 0 ? <p className="text-sm text-muted">No PAC contributions reported.</p> : null}
            {pacs && pacs.length > 0 ? (
              <DataTable
                rows={pacs}
                columns={pacCols}
                label="PAC contributions"
                noun="PACs"
                rowId={(pac) => pac.committeeId}
                meta={(pac) => (pac.gifts > 0 ? `×${pac.gifts}` : null)}
                initialSort={{ id: "total", desc: true }}
                expanded={{ open: openPac, render: (pac) => <PacDetail committeeId={pac.committeeId} gifts={pac.gifts} /> }}
              />
            ) : null}
          </Crossfade>
        </section>
      <h2 className="text-xl font-semibold tracking-tight text-fg">Top itemized receipts</h2>
      {receipts.length === 0 ? <p className="text-sm text-muted">No itemized receipts reported.</p> : null}
      <DataTable
        rows={receipts}
        columns={RECEIPT_COLUMNS}
        label="Top itemized receipts"
        noun="receipts"
        rowId={(row, index) => `${row.name}-${index}`}
        meta={(row) => [formatDate(row.date), row.employer, row.occupation].filter(Boolean).join(" · ") || null}
        initialSort={{ id: "amount", desc: true }}
      />
      {spending.length > 0 ? (
        <>
          <h2 className="text-xl font-semibold tracking-tight text-fg">Top spending</h2>
          <DataTable
            rows={spending}
            columns={SPEND_COLUMNS}
            label="Top spending"
            noun="payees"
            rowId={(row, index) => `${row.name}-${index}`}
            meta={(row) => [`×${row.count}`, row.purpose].filter(Boolean).join(" · ") || null}
            initialSort={{ id: "amount", desc: true }}
          />
        </>
      ) : null}
    </>
  );
}

function PacDetail({ committeeId, gifts }: { committeeId: string; gifts: number }) {
  const [profile, setProfile] = useState<PacProfile | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void cached(`pac:v2:${committeeId}`, false, () => pacProfile({ data: { committeeId } })).then((result) => {
      if (cancelled) return;
      if (!result.ok) setError(result.message);
      else setProfile(result.data);
    });
    return () => {
      cancelled = true;
    };
  }, [committeeId]);

  if (error) return <p className="px-3 pb-3 text-sm text-muted">{error}</p>;
  return (
    <Crossfade pending={!profile} fallback={<div className="px-3 pb-3"><Skeletons count={1} label="Fetching records" /></div>}>
      {profile ? <PacProfileBody profile={profile} gifts={gifts} /> : null}
    </Crossfade>
  );
}

function PacProfileBody({ profile, gifts }: { profile: PacProfile; gifts: number }) {
  const place = [profile.city, profile.state].filter(Boolean).join(", ");
  return (
    <div className="flex flex-col gap-2 border-t border-line px-3 py-3">
      <p className="text-sm">
        <span className="text-muted">Treasurer · </span>
        {profile.treasurer ?? "Not listed on the FEC record"}
      </p>
      {profile.agent ? (
        <p className="text-sm">
          <span className="text-muted">Designated agent · </span>
          {profile.agent}
        </p>
      ) : null}
      <p className="text-xs text-faint">
        {[profile.committeeType, profile.designation, place, gifts > 1 ? `${gifts} itemized gifts` : null]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {profile.website ? (
        <a href={profile.website} className="inline-flex min-h-11 items-center gap-2 text-sm text-bone" target="_blank" rel="noreferrer">
          Committee website <ExternalLink className="size-4" aria-hidden="true" />
        </a>
      ) : (
        <p className="text-sm text-muted">No website on the FEC record.</p>
      )}
      <a href={profile.fecUrl} className="inline-flex min-h-11 items-center gap-2 text-sm text-bone" target="_blank" rel="noreferrer">
        FEC committee page <ExternalLink className="size-4" aria-hidden="true" />
      </a>
    </div>
  );
}

export { MoneyBlock, MoneyHeadlines, VOTE_COLUMNS };
