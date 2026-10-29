import { createFileRoute } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Crossfade, FecNotice, Message, PartyChip, Skeletons, Updated, usePullToRefresh } from "@/components/civic";
import { MoneyBlock, MoneyHeadlines } from "@/components/money-views";
import { Shell } from "@/components/shell";
import { memberMoney, moneySearch } from "@/lib/civic/api";
import { cached } from "@/lib/civic/cache";
import { formatMoney, partyCode, type MoneyTotals, type ReceiptRow, type SpendRow, type StateShare } from "@/lib/civic/model";
import { useLedger } from "@/lib/civic/store";

export const Route = createFileRoute("/money")({ component: MoneyPage });

function MoneyPage() {
  return (
    <Shell>
      <MoneyBody />
    </Shell>
  );
}

function MoneyBody() {
  const scope = useLedger((state) => state.scope);
  const setScope = useLedger((state) => state.setScope);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [results, setResults] = useState<MoneyTotals[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{
    totals: MoneyTotals | null;
    receipts: ReceiptRow[];
    spending: SpendRow[];
    byState: StateShare[];
    note: string | null;
  } | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setQuery(q.trim());
      setPage(1);
      setOpenId(null);
    }, 250);
    return () => window.clearTimeout(id);
  }, [q]);

  useEffect(() => {
    if (scope !== "federal" || !query) {
      setResults([]);
      setHasMore(false);
      setLoading(false);
      setError(null);
      return;
    }
    let cancelled = false;
    async function run() {
      setLoading(true);
      setError(null);
      const fresh = tick > 0;
      const result = await cached(`fec:v4:${query}:${page}`, fresh, () => moneySearch({ data: { q: query, page } }));
      if (cancelled) return;
      setLoading(false);
      if (!result.ok) setError(result.message);
      else {
        setResults(result.data.results);
        setHasMore(result.data.hasMore);
        setFetchedAt(result.fetchedAt);
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [scope, query, page, tick]);

  useEffect(() => {
    if (!openId) return;
    const row = results.find((item) => item.candidateId === openId);
    if (!row) return;
    let cancelled = false;
    void cached(`fec-detail:v16:${openId}`, tick > 0, () =>
      memberMoney({ data: { name: row.name, state: row.state, chamber: row.office, candidateId: row.candidateId } }),
    ).then((result) => {
      if (cancelled) return;
      if (!result.ok) setDetailError(result.message);
      else setDetail(result.data);
    });
    return () => {
      cancelled = true;
    };
  }, [openId, results, tick]);

  const hint = usePullToRefresh(() => setTick((value) => value + 1));

  if (scope !== "federal") {
    return (
      <>
        <h1 className="text-xl font-semibold tracking-tight">Money</h1>
        <Message title="Federal filings only" body="Campaign finance here is FEC federal data. Switch to Federal." />
        <button type="button" className="min-h-11 rounded-lg bg-bone px-4 text-sm font-semibold text-bone-ink" onClick={() => setScope("federal")}>
          Switch to Federal
        </button>
      </>
    );
  }

  return (
    <>
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Money</h1>
        <p className="mt-1 text-sm text-muted">OpenFEC candidate totals for the current two-year cycle.</p>
      </div>
      {hint ? <p className="text-center text-xs text-muted">{hint}</p> : null}
      <label className="flex flex-col gap-1 text-xs text-muted">
        Search
        <input
          value={q}
          onChange={(event) => setQ(event.target.value)}
          placeholder="Candidate name"
          className="min-h-11 rounded-lg border border-line bg-surface px-3 text-sm text-fg"
        />
      </label>
      {query && results.length > 0 ? <FecNotice /> : null}
      <Updated at={fetchedAt} />
      {loading ? null : error ? (
        <div className="flex flex-col items-start gap-2">
          <Message tone="error" title="FEC failed" body={error} />
          <button type="button" onClick={() => setTick((value) => value + 1)} className="min-h-11 rounded-lg border border-line px-4 text-sm">
            Retry
          </button>
        </div>
      ) : null}
      {!loading && query && !error && results.length === 0 ? (
        <Message title="No candidates" body="OpenFEC returned no totals for that search." />
      ) : null}
      {query ? (
        <Crossfade pending={loading} fallback={<Skeletons label="Fetching records" />}>
          <div className="flex flex-col gap-2">
            {results.map((row) => (
              <button
                key={row.candidateId}
                type="button"
                onClick={() => {
                  setDetail(null);
                  setDetailError(null);
                  setOpenId(row.candidateId === openId ? null : row.candidateId);
                }}
                className="row-hover flex min-h-16 items-center gap-3 rounded-xl border border-line bg-surface px-3 py-3 text-left"
              >
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="text-sm font-semibold">{row.name}</span>
                    <PartyChip code={partyCode(row.party)} raw={row.party} />
                  </span>
                  <span className="mt-0.5 block text-sm text-muted">
                    {row.office}
                    {row.state ? ` · ${row.state}` : ""}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-xs text-muted">Raised</span>
                  <span className="block text-sm font-semibold tabular-nums text-fg">{formatMoney(row.raised == null ? null : Math.round(row.raised))}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-faint" aria-hidden="true" />
              </button>
            ))}
          </div>
        </Crossfade>
      ) : null}
      {query ? (
        <div className="flex items-center justify-between">
          <button type="button" className="min-h-11 rounded-lg border border-line px-4 text-sm disabled:opacity-40" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Previous
          </button>
          <span className="text-xs tabular-nums text-muted">Page {page}</span>
          <button type="button" className="min-h-11 rounded-lg border border-line px-4 text-sm disabled:opacity-40" disabled={!hasMore} onClick={() => setPage(page + 1)}>
            Next
          </button>
        </div>
      ) : null}
      <Crossfade
        pending={Boolean(openId) && !detail && !detailError}
        fallback={<Skeletons count={4} label="Fetching records" />}
      >
        {detailError ? <Message title="Filing failed" body={detailError} /> : null}
        {detail?.totals ? (
          <>
          <MoneyHeadlines play raised={detail.totals.raised} spent={detail.totals.spent} cash={detail.totals.cash} />
          <MoneyBlock totals={detail.totals} receipts={detail.receipts} spending={detail.spending ?? []} byState={detail.byState ?? []} />
          </>
        ) : null}
        {detail?.note ? <p className="text-sm text-muted">{detail.note}</p> : null}
      </Crossfade>
    </>
  );
}
