import { createFileRoute, Link } from "@tanstack/react-router";
import { ExternalLink, Share2 } from "lucide-react";
import { useEffect, useState } from "react";
import { BackLink, Message, Skeletons, Updated } from "@/components/civic";
import { Shell } from "@/components/shell";
import { billDetail, stateBill } from "@/lib/civic/api";
import { cached } from "@/lib/civic/cache";
import { currentCongress, formatDate, sponsorLabel, type BillDetail } from "@/lib/civic/model";

export const Route = createFileRoute("/bill")({
  validateSearch: (search: Record<string, unknown>) => ({
    scope: search.scope === "state" ? "state" : ("federal" as const),
    id: typeof search.id === "string" ? search.id : "",
    congress: Number(search.congress) || 0,
    type: typeof search.type === "string" ? search.type : "",
    number:
      typeof search.number === "number"
        ? String(search.number)
        : typeof search.number === "string"
          ? search.number.replace(/"/g, "")
          : "",
  }),
  component: BillPage,
});

function BillPage() {
  return (
    <Shell>
      <BillBody />
    </Shell>
  );
}

function BillBody() {
  const search = Route.useSearch();
  const [bill, setBill] = useState<BillDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      setLoading(true);
      setError(null);
      if (search.scope === "federal") {
        const result = await cached(`bill:v3:${search.congress}:${search.type}:${search.number}`, false, () =>
          billDetail({
            data: {
              congress: search.congress || currentCongress(),
              type: search.type,
              number: search.number,
            },
          }),
        );
        if (cancelled) return;
        if (!result.ok) setError(result.message);
        else {
          setBill(result.data);
          setFetchedAt(result.fetchedAt);
        }
      } else {
        const result = await cached(`os-bill:v3:${search.id}`, false, () => stateBill({ data: { id: search.id } }));
        if (cancelled) return;
        if (!result.ok) setError(result.message);
        else {
          setBill(result.data);
          setFetchedAt(result.fetchedAt);
        }
      }
      setLoading(false);
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [search]);

  async function share() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <>
      <BackLink to="/bills" label="Bills" />
      {loading ? <Skeletons count={4} /> : null}
      {error ? <Message tone="error" title="Bill failed" body={error} /> : null}
      {bill && !loading ? (
        <>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium tabular-nums text-muted">{bill.numberLabel}</p>
              <h1 className="mt-1 text-xl font-semibold leading-snug tracking-tight">{bill.officialTitle}</h1>
            </div>
            <button type="button" onClick={() => void share()} className="flex min-h-11 shrink-0 items-center gap-2 rounded-lg border border-line pr-3 pl-2.5 text-sm">
              <Share2 className="size-4" aria-hidden="true" />
              {copied ? "Copied" : "Share"}
            </button>
          </div>
          <Updated at={fetchedAt} />
          {bill.url ? (
            <a
              href={bill.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 w-fit items-center gap-1.5 text-sm text-fg underline decoration-faint underline-offset-4"
            >
              Official source
              <ExternalLink className="size-4 shrink-0" aria-hidden="true" />
            </a>
          ) : null}
          <section>
            <h2 className="text-xl font-semibold tracking-tight text-fg">Sponsors</h2>
            {bill.sponsors.length ? (
              <ul className="mt-2 flex flex-col text-sm">
                {bill.sponsors.map((sponsor) => (
                  <li key={sponsor.id ?? sponsor.name}>
                    {sponsor.id ? (
                      <Link
                        to="/official"
                        viewTransition
                        search={{ scope: sponsor.scope, id: sponsor.id }}
                        className="inline-flex min-h-11 items-center underline decoration-faint underline-offset-4"
                      >
                        {sponsorLabel(sponsor)}
                      </Link>
                    ) : (
                      sponsorLabel(sponsor)
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted">No sponsors listed.</p>
            )}
          </section>
          <section>
            <h2 className="text-xl font-semibold tracking-tight text-fg">Official summary</h2>
            <p className="mt-2 text-sm leading-relaxed">{bill.summary ?? "No official summary yet."}</p>
          </section>
          <section>
            <h2 className="text-xl font-semibold tracking-tight text-fg">Actions</h2>
            {bill.actions.length ? (
              <ol className="mt-2 flex flex-col gap-3">
                {bill.actions.map((action, index) => (
                  <li key={`${action.date}-${index}`} className="border-l border-line pl-3">
                    <p className="text-xs tabular-nums text-faint">{formatDate(action.date) ?? "Date not listed"}</p>
                    <p className="text-sm leading-relaxed">{action.text}</p>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-2 text-sm text-muted">No actions yet.</p>
            )}
          </section>
        </>
      ) : null}
    </>
  );
}
