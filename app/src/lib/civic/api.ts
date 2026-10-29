import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

// Inputs come off the network: parse them here so the *Impl functions can trust their types.
const str = (max: number) => z.string().max(max);
const count = z.number().int().min(0).max(100_000);
const coord = z.number().finite().min(-180).max(180);
const Id = z.object({ id: str(120) });
const Cycle = z.object({ candidateId: str(20), cycle: z.number().int().min(1976).max(2100) });

export const resolvePlace = createServerFn({ method: "POST" })
  .validator(z.object({ oneline: str(300), street: str(200), city: str(100), state: str(40), zip: str(10), lat: coord.nullable(), lng: coord.nullable() }))
  .handler(async ({ data }) => {
    const { resolvePlaceImpl } = await import("./resolve.server");
    return resolvePlaceImpl(data);
  });

export const federalRoster = createServerFn({ method: "POST" })
  .validator(z.object({ state: str(40).nullable(), district: str(10).nullable(), fresh: z.boolean().optional() }))
  .handler(async ({ data }) => {
    const { federalRosterImpl } = await import("./upstream.server");
    return federalRosterImpl(data);
  });

export const memberList = createServerFn({ method: "POST" })
  .validator(z.object({ q: str(200).optional(), chamber: str(20).optional(), party: str(10).optional(), state: str(40).optional(), sort: str(20).optional(), offset: count.optional(), fresh: z.boolean().optional() }))
  .handler(async ({ data }) => {
    const { memberListImpl } = await import("./upstream.server");
    return memberListImpl(data);
  });

export const memberProfile = createServerFn({ method: "POST" })
  .validator(Id)
  .handler(async ({ data }) => {
    const { memberProfileImpl } = await import("./upstream.server");
    return memberProfileImpl(data.id);
  });

export const memberBills = createServerFn({ method: "POST" })
  .validator(z.object({ id: str(40), role: str(20).optional(), offset: count.optional() }))
  .handler(async ({ data }) => {
    const { memberBillsImpl } = await import("./upstream.server");
    return memberBillsImpl({ bioguideId: data.id, role: data.role, offset: data.offset });
  });

export const memberVotes = createServerFn({ method: "POST" })
  .validator(Id)
  .handler(async ({ data }) => {
    const { memberVotesImpl } = await import("./upstream.server");
    return memberVotesImpl(data.id);
  });

export const memberMoney = createServerFn({ method: "POST" })
  .validator(z.object({ name: str(120), state: str(40).nullable(), chamber: str(80).nullable(), candidateId: str(20).nullable().optional() }))
  .handler(async ({ data }) => {
    const { memberMoneyImpl } = await import("./upstream.server");
    return memberMoneyImpl(data);
  });

export const billList = createServerFn({ method: "POST" })
  .validator(z.object({ q: str(200).optional(), chamber: str(20).optional(), status: str(30).optional(), party: str(10).optional(), offset: count.optional(), fresh: z.boolean().optional() }))
  .handler(async ({ data }) => {
    const { billListImpl } = await import("./upstream.server");
    return billListImpl(data);
  });

export const billDetail = createServerFn({ method: "POST" })
  .validator(z.object({ congress: z.number().int().min(1).max(500).optional(), type: str(10).optional(), number: str(10).optional() }))
  .handler(async ({ data }) => {
    const { billDetailImpl } = await import("./upstream.server");
    return billDetailImpl(data);
  });

export const moneySearch = createServerFn({ method: "POST" })
  .validator(z.object({ q: str(200).optional(), page: count.optional() }))
  .handler(async ({ data }) => {
    const { moneySearchImpl } = await import("./upstream.server");
    return moneySearchImpl(data);
  });

export const stateMoney = createServerFn({ method: "POST" })
  .validator(z.object({ cycle: z.number().int().min(1976).max(2100).optional() }))
  .handler(async ({ data }) => {
    const { stateMoneyImpl } = await import("./upstream.server");
    return stateMoneyImpl(data);
  });

export const moneyHistory = createServerFn({ method: "POST" })
  // The id lands in the openFEC URL path, so only FEC candidate-id shapes get through.
  .validator(z.object({ candidateId: z.string().regex(/^[HSP][0-9A-Z]{8}$/) }))
  .handler(async ({ data }) => {
    const { moneyHistoryImpl } = await import("./upstream.server");
    return moneyHistoryImpl(data);
  });

export const pacGifts = createServerFn({ method: "POST" })
  .validator(Cycle)
  .handler(async ({ data }) => {
    const { pacGiftsImpl } = await import("./upstream.server");
    return pacGiftsImpl(data);
  });

export const pacProfile = createServerFn({ method: "POST" })
  .validator(z.object({ committeeId: str(20) }))
  .handler(async ({ data }) => {
    const { pacProfileImpl } = await import("./upstream.server");
    return pacProfileImpl(data);
  });

export const outsideSpending = createServerFn({ method: "POST" })
  .validator(Cycle)
  .handler(async ({ data }) => {
    const { outsideSpendingImpl } = await import("./upstream.server");
    return outsideSpendingImpl(data);
  });

export const stateAtPoint = createServerFn({ method: "POST" })
  .validator(z.object({ lat: coord.nullable(), lng: coord.nullable(), state: str(40).nullable(), legislators: z.boolean().optional() }))
  .handler(async ({ data }) => {
    const { stateAtPointImpl } = await import("./upstream.server");
    return stateAtPointImpl(data);
  });

export const statePeople = createServerFn({ method: "POST" })
  .validator(z.object({ state: str(40), q: str(200).optional(), chamber: str(20).optional(), party: str(30).optional(), district: str(20).optional(), page: count.optional() }))
  .handler(async ({ data }) => {
    const { statePeopleImpl } = await import("./upstream.server");
    return statePeopleImpl(data);
  });

export const statePerson = createServerFn({ method: "POST" })
  .validator(Id)
  .handler(async ({ data }) => {
    const { statePersonImpl } = await import("./upstream.server");
    return statePersonImpl(data.id);
  });

export const stateBills = createServerFn({ method: "POST" })
  .validator(z.object({ state: str(40), q: str(200).optional(), chamber: str(20).optional(), session: str(40).optional(), sponsor: str(120).optional(), page: count.optional() }))
  .handler(async ({ data }) => {
    const { stateBillsImpl } = await import("./upstream.server");
    return stateBillsImpl(data);
  });

export const stateBill = createServerFn({ method: "POST" })
  .validator(Id)
  .handler(async ({ data }) => {
    const { stateBillImpl } = await import("./upstream.server");
    return stateBillImpl(data.id);
  });

export const stateVotes = createServerFn({ method: "POST" })
  .validator(z.object({ id: str(120), state: str(40).nullable() }))
  .handler(async ({ data }) => {
    const { stateVotesImpl } = await import("./upstream.server");
    return stateVotesImpl(data.id, data.state);
  });

export const localPeople = createServerFn({ method: "POST" })
  .validator(z.object({ lat: coord, lng: coord }))
  .handler(async ({ data }) => {
    const { localPeopleImpl } = await import("./upstream.server");
    return localPeopleImpl(data);
  });

export const searchFederal = createServerFn({ method: "POST" })
  .validator(z.object({ q: str(200) }))
  .handler(async ({ data }) => {
    const { searchFederalImpl } = await import("./upstream.server");
    return searchFederalImpl(data.q);
  });

export const searchState = createServerFn({ method: "POST" })
  .validator(z.object({ q: str(200), state: str(40).nullable() }))
  .handler(async ({ data }) => {
    const { searchStateImpl } = await import("./upstream.server");
    return searchStateImpl({ query: data.q, state: data.state });
  });
