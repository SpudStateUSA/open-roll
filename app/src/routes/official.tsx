import { createFileRoute } from "@tanstack/react-router";
import * as Tabs from "@radix-ui/react-tabs";
import { ExternalLink, Share2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Avatar, BackLink, BillCard, Crossfade, FecNotice, Message, PartyChip, Skeletons, Updated } from "@/components/civic";
import { DataTable } from "@/components/data-table";
import { MoneyBlock, MoneyHeadlines, VOTE_COLUMNS } from "@/components/money-views";
import { Shell } from "@/components/shell";
import { memberBills, memberMoney, memberProfile, memberVotes, stateBills, statePerson, stateVotes } from "@/lib/civic/api";
import { cached, readStale } from "@/lib/civic/cache";
import {
  formatDate,
  type BillRow,
  type Official,
  type MoneyTotals,
  type ReceiptRow,
  type SpendRow,
  type StateShare,
  type Scope,
  type VoteRow,
} from "@/lib/civic/model";
import { useLedger } from "@/lib/civic/store";

export const Route = createFileRoute("/official")({
  validateSearch: (search: Record<string, unknown>): { scope: Scope; id: string } => ({
    scope: search.scope === "state" ? "state" : "federal",
    id: typeof search.id === "string" ? search.id : "",
  }),
  component: OfficialPage,
});

function OfficialPage() {
  return (
    <Shell>
      <OfficialBody />
    </Shell>
  );
}

function OfficialBody() {
  const { scope, id } = Route.useSearch();
  const setScope = useLedger((state) => state.setScope);
  const place = useLedger((state) => state.place);
  const picked = useLedger((state) => state.picked);
  const [profile, setProfile] = useState<(Official & { term?: string | null; committees?: string[]; leadership?: string[] }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [bills, setBills] = useState<BillRow[]>([]);
  const [billRole, setBillRole] = useState("sponsor");
  const [billError, setBillError] = useState<string | null>(null);
  const [votes, setVotes] = useState<VoteRow[]>([]);
  const [voteNote, setVoteNote] = useState<string | null>(null);
  const [showVotes, setShowVotes] = useState(scope === "federal");
  const [money, setMoney] = useState<{
    totals: MoneyTotals | null;
    receipts: ReceiptRow[];
    spending: SpendRow[];
    byState: StateShare[];
    note: string | null;
  } | null>(null);
  const [moneyError, setMoneyError] = useState<string | null>(null);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [tab, setTab] = useState("overview");
  const [tabMotion, setTabMotion] = useState(false);
  const [moneyVisits, setMoneyVisits] = useState(0);

  useEffect(() => {
    setScope(scope);
  }, [scope, setScope]);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      setLoading(true);
      setError(null);
      setProfile(null);
      if (scope === "federal") {
        const result = await cached(`profile:v2:${id}`, false, () => memberProfile({ data: { id } }));
        if (cancelled) return;
        if (!result.ok) setError(result.message);
        else {
          setProfile(result.data);
          setFetchedAt(result.fetchedAt);
        }
      } else {
        const result = await cached(`os-person:${id}`, false, () => statePerson({ data: { id } }));
        if (cancelled) return;
        if (!result.ok) setError(result.message);
        else {
          setProfile({ ...result.data, scope });
          setFetchedAt(result.fetchedAt);
        }
      }
      setLoading(false);
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [id, scope]);

  useEffect(() => {
    if (!profile || profile.source === "label" || profile.source === "office") return;
    const current = profile;
    let cancelled = false;
    async function run() {
      if (scope === "federal") {
        const moneyPromise = cached(`money:v15:${id}`, false, () =>
          memberMoney({
            data: { name: current.name, state: current.jurisdiction, chamber: current.office, candidateId: null },
          }),
        );
        const [result, voteResult, moneyResult] = await Promise.all([
          cached(`bills:${id}:${billRole}`, false, () => memberBills({ data: { id, role: billRole, offset: 0 } })),
          cached(`votes:${id}`, false, () => memberVotes({ data: { id } })),
          moneyPromise,
        ]);
        if (cancelled) return;
        if (!result.ok) setBillError(result.message);
        else setBills(result.data.results);
        if (!voteResult.ok) setVoteNote(voteResult.message);
        else {
          setVotes(voteResult.data.votes);
          setVoteNote(voteResult.data.note);
          setShowVotes(true);
        }
        if (!moneyResult.ok) {
          const stale = readStale<{
            totals: MoneyTotals | null;
            receipts: ReceiptRow[];
            spending: SpendRow[];
            byState: StateShare[];
            note: string | null;
          }>(`money:v15:${id}`);
          const recoverable =
            moneyResult.code === "rate_limit" ||
            moneyResult.code === "network" ||
            moneyResult.code === "missing_key" ||
            (moneyResult.code === "api_error" && /\b5\d\d\b/.test(moneyResult.message));
          if (recoverable && stale?.data?.totals && Date.now() - stale.at < 24 * 60 * 60 * 1000) {
            setMoney(stale.data);
            setMoneyError(null);
          } else setMoneyError(moneyResult.message);
        } else setMoney(moneyResult.data);
      } else {
        const sponsored = await stateBills({
          data: { state: current.jurisdiction || picked || place?.stateAbbr || "", sponsor: id, page: 1 },
        });
        if (!cancelled) {
          if (!sponsored.ok) setBillError(sponsored.message);
          else setBills(sponsored.data.results);
        }
        const voteResult = await cached(`os-votes:${id}:${current.jurisdiction}`, false, () =>
          stateVotes({ data: { id, state: current.jurisdiction || picked || place?.stateAbbr || null } }),
        );
        if (cancelled) return;
        if (!voteResult.ok) {
          setShowVotes(false);
          setVoteNote(voteResult.message);
        } else {
          setVotes(voteResult.data.votes);
          setShowVotes(voteResult.data.available);
        }
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [profile, scope, id, billRole, place, picked]);

  async function share() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const tabs =
    scope === "federal" && profile?.source === "congress"
      ? ["overview", "bills", "votes", "money"]
      : scope === "state"
        ? showVotes
          ? ["overview", "bills", "votes"]
          : ["overview", "bills"]
        : ["overview"];

  return (
    <>
      <BackLink to={scope === "federal" ? "/members" : "/"} label="Back" />
      {loading ? <DetailSkeleton federal={scope === "federal"} /> : null}
      {error ? <Message tone="error" title="Profile failed" body={error} /> : null}
      {profile && !loading ? (
        <>
          <header className="flex items-center gap-4 rounded-xl border border-line bg-surface p-4">
            <Avatar
              size="lg"
              name={profile.unnamed ? profile.office : profile.name}
              photo={profile.photo}
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-semibold tracking-tight">{profile.unnamed ? profile.office : profile.name}</h1>
                {profile.party ? <PartyChip size="lg" code={profile.partyCode} raw={profile.party} /> : null}
              </div>
              <p className="mt-1 break-words text-sm text-muted">{detailLine(profile)}</p>
              {profile.badge ? <p className="mt-1 text-xs text-faint">{profile.badge}</p> : null}
            </div>
            <button type="button" onClick={() => void share()} className="flex min-h-11 shrink-0 items-center gap-2 rounded-lg border border-line pr-3 pl-2.5 text-sm">
              <Share2 className="size-4" aria-hidden="true" />
              {copied ? "Copied" : "Share"}
            </button>
          </header>
          {scope === "federal" && profile.source === "congress" ? (
            <>
              <StatCards money={money} error={moneyError} play={tab === "money"} token={moneyVisits} />
              {money?.totals ? <FecNotice /> : null}
            </>
          ) : null}
          <Updated at={fetchedAt} />
          <Tabs.Root
            value={tab}
            onValueChange={(value) => {
              setTabMotion(true);
              setTab(value);
              if (value === "money") setMoneyVisits((visit) => visit + 1);
            }}
          >
            <Tabs.List className="flex gap-1 border-b border-line" aria-label="Profile sections">
              {tabs.map((name) => (
                <Tabs.Trigger key={name} value={name} className="tab-trigger min-h-11 px-3 text-sm capitalize text-muted">
                  {name}
                </Tabs.Trigger>
              ))}
            </Tabs.List>
            <div className={tabMotion ? "tab-panels is-live" : "tab-panels"}>
            <Tabs.Content value="overview" className="tab-crossfade flex flex-col gap-3 pt-4">
              <ContactCard profile={profile} />
              {"committees" in profile && profile.committees?.length ? (
                <div>
                  <h2 className="text-xl font-semibold tracking-tight text-fg">Committees</h2>
                  <ul className="mt-2 flex flex-col gap-1 text-sm">
                    {profile.committees.map((name) => (
                      <li key={name}>{name}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {profile.searchUrl && !profile.url ? (
                <a href={profile.searchUrl} className="inline-flex min-h-11 items-center gap-2 text-sm text-bone" target="_blank" rel="noreferrer">
                  Find official site <ExternalLink className="size-4" aria-hidden="true" />
                </a>
              ) : null}
              {profile.source === "congress" &&
              !profile.url &&
              !profile.phone &&
              !profile.email &&
              !("term" in profile && profile.term) &&
              !("committees" in profile && profile.committees?.length) ? (
                <p className="text-sm text-muted">No committee or contact fields were in the Congress.gov record.</p>
              ) : null}
            </Tabs.Content>
            <Tabs.Content value="bills" className="tab-crossfade flex flex-col gap-3 pt-4">
              {scope === "federal" ? (
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" className={`min-h-11 rounded-lg text-sm ${billRole === "sponsor" ? "bg-bone text-bone-ink" : "border border-line"}`} onClick={() => setBillRole("sponsor")}>
                    Sponsored
                  </button>
                  <button type="button" className={`min-h-11 rounded-lg text-sm ${billRole === "cosponsor" ? "bg-bone text-bone-ink" : "border border-line"}`} onClick={() => setBillRole("cosponsor")}>
                    Cosponsored
                  </button>
                </div>
              ) : null}
              {billError ? <Message tone="error" title="Bills failed" body={billError} /> : null}
              {bills.map((bill) => (
                <BillCard key={bill.id} bill={bill} />
              ))}
              {scope === "federal" && !billError && bills.length === 0 ? (
                <p className="text-sm text-muted">No bills yet.</p>
              ) : null}
              {scope === "state" && !billError && bills.length === 0 ? (
                <p className="text-sm text-muted">No sponsored bills in this OpenStates response.</p>
              ) : null}
            </Tabs.Content>
            <Tabs.Content value="votes" className="tab-crossfade flex flex-col gap-2 pt-4">
              {voteNote ? <p className="text-sm text-muted">{voteNote}</p> : null}
              <DataTable
                rows={votes}
                columns={VOTE_COLUMNS}
                label="Roll-call votes"
                noun="votes"
                rowId={(vote) => vote.id}
                meta={(vote) => [vote.result, vote.billLabel, formatDate(vote.date)].filter(Boolean).join(" · ")}
                initialSort={{ id: "date", desc: true }}
              />
              {!voteNote && votes.length === 0 ? <p className="text-sm text-muted">No recent roll-call votes.</p> : null}
            </Tabs.Content>
            <Tabs.Content value="money" className="tab-crossfade flex flex-col gap-3 pt-4">
              {moneyError ? <Message tone="error" title="FEC failed" body={moneyError} /> : null}
              <Crossfade pending={!money && !moneyError} fallback={<Skeletons count={2} label="Fetching records" />}>
              {money && !money.totals && !moneyError ? (
                <div className="rounded-xl border border-line bg-surface px-4 py-4">
                  <p className="text-sm font-medium">No FEC totals for this cycle</p>
                  <p className="mt-1 text-sm text-muted">{money.note ?? "The FEC record did not include totals."}</p>
                </div>
              ) : null}
              {money?.note ? <p className="text-sm text-muted">{money.note}</p> : null}
              {money?.totals ? (
                <MoneyBlock totals={money.totals} receipts={money.receipts} spending={money.spending ?? []} byState={money.byState ?? []} />
              ) : null}
              </Crossfade>
            </Tabs.Content>
            </div>
          </Tabs.Root>
        </>
      ) : null}
    </>
  );
}

function ContactCard({ profile }: { profile: Official & { term?: string | null } }) {
  const rows = [
    profile.url ? { label: "Website", href: profile.url, text: "Official website", external: true } : null,
    profile.phone ? { label: "Phone", href: `tel:${profile.phone}`, text: profile.phone, external: false } : null,
    profile.email ? { label: "Email", href: `mailto:${profile.email}`, text: profile.email, external: false } : null,
    profile.term ? { label: "Term", href: null, text: profile.term, external: false } : null,
  ].filter((row): row is { label: string; href: string | null; text: string; external: boolean } => Boolean(row));
  if (!rows.length) return null;
  const rowClass = "flex min-h-11 items-center justify-between gap-4 border-b border-line px-4 py-3 last:border-b-0";
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface">
      {rows.map((row) =>
        row.href ? (
          <a
            key={row.label}
            href={row.href}
            className={`${rowClass} row-hover`}
            {...(row.external ? { target: "_blank", rel: "noreferrer" } : {})}
          >
            <span className="shrink-0 text-sm text-muted">{row.label}</span>
            <span className="inline-flex min-w-0 items-center justify-end gap-1 text-right text-sm tabular-nums text-fg">
              {row.text}
              {row.external ? <ExternalLink className="size-4 shrink-0" aria-hidden="true" /> : null}
            </span>
          </a>
        ) : (
          <div key={row.label} className={rowClass}>
            <span className="shrink-0 text-sm text-muted">{row.label}</span>
            <span className="min-w-0 text-right text-sm">{row.text}</span>
          </div>
        ),
      )}
    </div>
  );
}

function detailLine(profile: Official) {
  if (profile.unnamed) return profile.jurisdiction || profile.office;
  const district = profile.district ? `District ${profile.district}` : null;
  const showDistrict = district != null && !profile.office.includes(district);
  return [profile.office, showDistrict ? district : null, profile.jurisdiction].filter(Boolean).join(" · ");
}

function DetailSkeleton({ federal }: { federal: boolean }) {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading">
      <div className="flex items-center gap-4 rounded-xl border border-line bg-surface p-4">
        <div className="size-16 shrink-0 animate-pulse rounded-full bg-surface-2" />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="h-7 w-48 max-w-full animate-pulse rounded-lg bg-surface-2" />
          <div className="h-4 w-64 max-w-full animate-pulse rounded-lg bg-surface-2" />
        </div>
      </div>
      {federal ? <StatLoading /> : null}
    </div>
  );
}

const MONEY_LABELS = ["Raised", "Spent", "Cash"] as const;
const SLOW_MS = 8000;

function StatLoading() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setSlow(true), SLOW_MS);
    return () => window.clearTimeout(id);
  }, []);
  return (
    <>
      <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-line bg-line" aria-busy="true">
        {MONEY_LABELS.map((label) => (
          <div key={label} className="min-w-0 bg-surface px-3 py-3">
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="mt-1 h-6 w-20 max-w-full animate-pulse md:h-7 rounded bg-surface-2" />
          </div>
        ))}
      </dl>
      {slow ? <p className="text-sm text-muted">FEC is slow; still loading</p> : null}
    </>
  );
}

function StatCards({
  money,
  error,
  play,
  token,
}: {
  money: { totals: MoneyTotals | null; note: string | null } | null;
  error: string | null;
  play: boolean;
  token: number;
}) {
  if (error) return <Message tone="error" title="Funding unavailable" body={error} />;
  if (!money) return <StatLoading />;
  if (!money.totals) {
    return (
      <div className="rounded-xl border border-line bg-surface px-4 py-4">
        <p className="text-sm font-medium">No FEC totals for this cycle</p>
        <p className="mt-1 text-sm text-muted">{money.note ?? "The FEC record did not include totals."}</p>
      </div>
    );
  }
  return (
    <MoneyHeadlines
      key={play ? `count-${token}` : "final"}
      play={play}
      token={token}
      raised={money.totals.raised}
      spent={money.totals.spent}
      cash={money.totals.cash}
    />
  );
}

