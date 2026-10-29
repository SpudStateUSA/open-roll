import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  FEC_NOTICE,
  formatDate,
  initials,
  partyLetter,
  partyName,
  type BillRow,
  type Official,
  type PartyCode,
  type ResolvedPlace,
} from "@/lib/civic/model";
import { cn } from "@/lib/cn";

const RISE_MS = 250;
const STAGGER_MS = 35;
const STAGGER_CAP_MS = 1000;

export function listStaggerDelay(index: number, count: number): number {
  if (index <= 0 || count <= 1) return 0;
  const last = count - 1;
  const room = STAGGER_CAP_MS - RISE_MS;
  const natural = last * STAGGER_MS;
  if (natural <= room) return index * STAGGER_MS;
  return Math.round((index / last) * room);
}

export function riseStyle(index: number, count: number): CSSProperties {
  const delay = listStaggerDelay(index, count);
  return {
    animationName: "list-rise",
    animationDuration: `${RISE_MS}ms`,
    animationTimingFunction: "ease-out",
    animationDelay: `${delay}ms`,
    animationFillMode: "both",
  };
}

export function PartyChip({ code, raw, size = "md" }: { code: PartyCode; raw: string; size?: "md" | "lg" }) {
  if (!raw && code === "O") return null;
  const tone = code === "D" ? "party-d" : code === "R" ? "party-r" : "party-i";
  if (size === "lg") {
    return (
      <span className={cn("inline-flex h-6 items-center rounded-full px-2.5 text-[13px] font-semibold", tone)}>
        {partyName(code, raw) || "Party"}
      </span>
    );
  }
  return (
    <span className={cn("inline-flex h-5 min-w-5 items-center justify-center rounded px-1 text-xs font-semibold", tone)}>
      <span className="sr-only">{raw || "Party"} </span>
      {partyLetter(code, raw)}
    </span>
  );
}

export function Avatar({ name, photo, size = "md" }: { name: string; photo: string | null; size?: "md" | "lg" }) {
  const [broken, setBroken] = useState(false);
  const box = size === "lg" ? "size-16 text-base" : "size-11 text-xs";
  if (photo && !broken) {
    return (
      <img
        src={photo}
        alt=""
        className={cn("photo-edge shrink-0 rounded-full object-cover", box)}
        onError={() => setBroken(true)}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={cn("flex shrink-0 items-center justify-center rounded-full bg-surface-2 font-medium text-muted", box)}
    >
      {initials(name)}
    </span>
  );
}

export function PersonCard({
  person,
  index = 0,
  count,
}: {
  person: Official;
  index?: number;
  count?: number;
}) {
  return (
    <Link
      to="/official"
      viewTransition
      search={{ scope: person.scope, id: person.id }}
      data-stagger={count != null ? listStaggerDelay(index, count) : undefined}
      className={cn(
        "row-hover flex min-h-16 items-center gap-3 rounded-xl border border-line bg-surface px-3 py-3",
        count != null && "list-rise",
      )}
      style={count != null ? riseStyle(index, count) : undefined}
    >
      <Avatar name={person.unnamed ? person.office : person.name} photo={person.photo} />
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="break-words text-sm font-semibold">{person.unnamed ? person.office : person.name}</span>
          {person.party ? <PartyChip code={person.partyCode} raw={person.party} /> : null}
        </span>
        <span className="mt-0.5 block break-words text-sm text-muted">
          {person.unnamed ? person.jurisdiction : person.office}
          {person.jurisdiction && !person.unnamed ? ` · ${person.jurisdiction}` : ""}
        </span>
        {person.badge ? <span className="mt-1 block text-xs text-faint">{person.badge}</span> : null}
      </span>
      <ChevronRight className="size-4 shrink-0 text-faint" aria-hidden="true" />
    </Link>
  );
}

export function billSearch(bill: BillRow) {
  if (bill.scope === "federal") {
    return {
      scope: "federal" as const,
      id: "",
      congress: bill.congress ?? 0,
      type: bill.billType ?? "",
      number: bill.billNumber ?? "",
    };
  }
  return { scope: "state" as const, id: bill.id, congress: 0, type: "", number: "" };
}

export function BillCard({ bill, index = 0, count }: { bill: BillRow; index?: number; count?: number }) {
  const when = formatDate(bill.latestActionDate);
  return (
    <Link
      to="/bill"
      viewTransition
      search={billSearch(bill)}
      data-stagger={count != null ? listStaggerDelay(index, count) : undefined}
      className={cn(
        "row-hover flex min-h-16 flex-col justify-center rounded-xl border border-line bg-surface px-3 py-3",
        count != null && "list-rise",
      )}
      style={count != null ? riseStyle(index, count) : undefined}
    >
      <span className="text-xs font-medium tabular-nums text-muted">{bill.numberLabel}</span>
      <span className="mt-1 break-words text-lg font-semibold leading-snug text-balance md:text-xl">{bill.title}</span>
      {bill.summary ? (
        <span className="mt-1 line-clamp-2 break-words text-sm leading-snug text-muted">{bill.summary}</span>
      ) : null}
      <span className="mt-1.5 break-words text-sm font-normal leading-relaxed text-muted">
        {when ? `${when} · ` : ""}
        {bill.latestAction || "No actions yet."}
      </span>
    </Link>
  );
}

export function Message({ title, body, tone = "info" }: { title: string; body: string; tone?: "info" | "error" }) {
  if (tone === "error") {
    return (
      <div role="alert" className="flex gap-3 rounded-xl border border-[#f0a3a3] bg-[#3a1616] px-4 py-4 text-[#f8d4d4]">
        <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm font-semibold">{title}</p>
          <p className="mt-1 break-words text-sm leading-relaxed">{body}</p>
        </div>
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-line bg-surface px-4 py-5">
      <p className="text-sm font-medium">{title}</p>
      <p className="mt-1 break-words text-sm leading-relaxed text-muted">{body}</p>
    </div>
  );
}

export function Skeletons({ count = 3, label = "Loading" }: { count?: number; label?: string }) {
  return (
    <div
      className="flex flex-col gap-2"
      style={{ minHeight: `${count * 4 + Math.max(0, count - 1) * 0.5}rem` }}
      aria-busy="true"
      aria-label={label}
    >
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="h-16 shrink-0 animate-pulse rounded-xl border border-line bg-surface" />
      ))}
    </div>
  );
}

const SWAP_MS = 180;

export function Crossfade({
  pending,
  fallback,
  children,
}: {
  pending: boolean;
  fallback: ReactNode;
  children: ReactNode;
}) {
  const [showFallback, setShowFallback] = useState(pending);
  if (pending && !showFallback) setShowFallback(true);

  useEffect(() => {
    if (pending) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShowFallback(false);
      return;
    }
    const id = window.setTimeout(() => setShowFallback(false), SWAP_MS);
    return () => window.clearTimeout(id);
  }, [pending]);

  const reduced =
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const cover = showFallback && (pending || !reduced);
  const fading = cover && !pending && !reduced;

  return (
    <div className={cover ? "skel-swap" : undefined}>
      <div className={fading ? "skel-swap-in" : undefined} hidden={pending ? true : undefined}>
        {children}
      </div>
      {cover ? (
        <div className={fading ? "skel-swap-out" : undefined} aria-hidden={fading ? true : undefined}>
          {fallback}
        </div>
      ) : null}
    </div>
  );
}

export function FecNotice() {
  return <p className="break-words text-sm leading-relaxed text-muted">{FEC_NOTICE}</p>;
}

export function BackLink({ to, label }: { to: "/" | "/members" | "/bills"; label: string }) {
  return (
    <Link
      to={to}
      viewTransition
      className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-lg border border-line bg-surface pr-4 pl-3 text-sm font-semibold text-fg"
    >
      <ChevronLeft className="size-4" aria-hidden="true" />
      {label}
    </Link>
  );
}

export function Updated({ at }: { at: number | null }) {
  if (!at) return null;
  const date = new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  return <p className="text-sm text-muted">Data current as of {date}</p>;
}

export function Geography({ place }: { place: ResolvedPlace }) {
  const facts = [
    ["Place", place.placeName ?? "—"],
    ["County", place.county ?? "—"],
    ["State", place.stateName ?? place.stateAbbr ?? "—"],
    ["119th district", place.cdCrosses ? "ZIP crosses districts" : place.cdName ?? (place.cd ? `District ${place.cd}` : "—")],
    ["State senate", place.slduCrosses ? "ZIP crosses districts" : place.slduName ?? (place.sldu ? `District ${place.sldu}` : "—")],
    ["State house", place.sldlCrosses ? "ZIP crosses districts" : place.sldlName ?? (place.sldl ? `District ${place.sldl}` : "—")],
  ];
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line">
      {facts.map(([label, value]) => (
        <div key={label} className="min-w-0 bg-surface px-3 py-2">
          <dt className="text-xs text-muted">{label}</dt>
          <dd className="break-words text-sm">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Field({
  label,
  value,
  onChange,
  placeholder,
  inputMode,
  autoComplete,
  optional = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  inputMode?: "text" | "numeric";
  autoComplete?: string;
  optional?: boolean;
}) {
  const shown = optional ? `${label} (optional)` : label;
  return (
    <label className="flex flex-col gap-1 text-sm text-muted">
      {shown}
      <input
        value={value}
        placeholder={placeholder}
        inputMode={inputMode}
        autoComplete={autoComplete}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-11 rounded-lg border border-line bg-bg px-3 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bone"
      />
    </label>
  );
}

export function SelectField({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-muted">
      {label}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-11 rounded-lg border border-line bg-bg px-2 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bone"
      >
        {children}
      </select>
    </label>
  );
}

export function usePullToRefresh(refresh: () => void) {
  const [hint, setHint] = useState<string | null>(null);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useEffect(() => {
    let start = 0;
    let armed = false;
    const onStart = (event: TouchEvent) => {
      if (window.scrollY > 8) return;
      start = event.touches[0]?.clientY ?? 0;
      armed = true;
    };
    const onMove = (event: TouchEvent) => {
      if (!armed) return;
      const delta = (event.touches[0]?.clientY ?? 0) - start;
      if (delta > 72) setHint("Release to refresh");
      else if (delta > 28) setHint("Pull to refresh");
      else setHint(null);
    };
    const onEnd = (event: TouchEvent) => {
      if (!armed) return;
      const delta = (event.changedTouches[0]?.clientY ?? 0) - start;
      armed = false;
      setHint(null);
      if (delta > 72 && window.scrollY <= 8) refreshRef.current();
    };
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
    };
  }, []);
  return hint;
}
