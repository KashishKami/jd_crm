import {
  AgentMonthIncentive,
  IncentiveOrderInput,
  LedgerMonth,
  MonthPayoutRecords,
  PayoutKind,
  addMonths,
  buildPayoutLedger,
  calculateAgentMonth,
  daysInMonth,
  getPayoutDates,
  monthKeyOf,
  paidOnWhenMarked,
  parseMonthKey,
} from '../lib/incentive/engine';
import * as incentiveRepository from '../repository/incentive.repository';
import { settledBeforeTracking } from '../lib/incentive/rules';
import { hasPermission } from './permission.service';
import {
  IncentiveAgentDetailResponse,
  IncentiveAgentSummary,
  IncentiveAnnualResponse,
  IncentiveOverviewResponse,
  IncentiveOverviewRow,
  IncentiveYearRow,
} from '../types/incentive';

export const INCENTIVES_VIEW_ALL = 'incentives:view-all';

/** Managers, admins and super admins see everyone's incentives. */
export function canViewAllIncentives(
  permissions: string | string[] | null | undefined,
  roleId?: number | null,
): boolean {
  return roleId === 1 || hasPermission(permissions, INCENTIVES_VIEW_ALL);
}

/** Validates a 'YYYY-MM' month and clamps it to the current month. */
export function resolveMonthKey(year: number | undefined, month: number | undefined, today: string): string {
  const current = today.slice(0, 7);
  if (!year || !month || month < 1 || month > 12 || year < 2000 || year > 2100) return current;
  const key = monthKeyOf(year, month);
  return key > current ? current : key;
}

interface AgentHistory {
  months: AgentMonthIncentive[];
  ledger: LedgerMonth[];
}

type PaidIndex = Map<string, MonthPayoutRecords>;

const paidKey = (agentId: number, monthKey: string) => `${agentId}:${monthKey}`;

function indexPaid(paid: incentiveRepository.StoredPayout[]): PaidIndex {
  const index: PaidIndex = new Map();
  for (const p of paid) {
    const key = paidKey(p.agentId, p.monthKey);
    const entry = index.get(key) ?? {};
    if (p.kind === 'daily-weekly') entry.dailyWeekly = p;
    else entry.monthly = p;
    index.set(key, entry);
  }
  return index;
}

/**
 * Runs the engine for each agent from their first sale month up to `upTo`
 * (inclusive), with no gaps, so clawbacks can be recovered from later payouts.
 */
function buildHistories(
  orders: IncentiveOrderInput[],
  paid: PaidIndex,
  upTo: string,
  asOf: string,
): Map<number, AgentHistory> {
  const byAgent = new Map<number, IncentiveOrderInput[]>();
  for (const o of orders) {
    if (!byAgent.has(o.agentId)) byAgent.set(o.agentId, []);
    byAgent.get(o.agentId)!.push(o);
  }

  const histories = new Map<number, AgentHistory>();
  for (const [agentId, agentOrders] of byAgent) {
    const first = agentOrders.reduce((min, o) => (o.saleDate < min ? o.saleDate : min), '9999-12-31').slice(0, 7);
    if (first > upTo) continue;
    const months: AgentMonthIncentive[] = [];
    let { year, month } = parseMonthKey(first);
    for (let key = first; key <= upTo; ) {
      months.push(calculateAgentMonth(agentId, key, agentOrders, asOf, paid.get(paidKey(agentId, key))));
      ({ year, month } = addMonths(year, month, 1));
      key = monthKeyOf(year, month);
    }
    histories.set(agentId, { months, ledger: buildPayoutLedger(months) });
  }
  return histories;
}

function monthEndDate(monthKey: string): Date {
  const { year, month } = parseMonthKey(monthKey);
  return new Date(Date.UTC(year, month - 1, daysInMonth(year, month)));
}

/** Orders are loaded up to here: a month's last week can run up to 6 days into the next month. */
function loadUntil(monthKey: string): Date {
  const { year, month } = parseMonthKey(monthKey);
  return new Date(Date.UTC(year, month - 1, daysInMonth(year, month) + 6));
}

function toSummary(info: incentiveRepository.IncentiveAgentInfo | undefined, uid: number): IncentiveAgentSummary {
  return {
    uid,
    displayName: info?.displayName ?? `Agent #${uid}`,
    teamName: info?.teamName ?? null,
    active: (info?.status ?? 1) === 1,
  };
}

function overviewRow(agent: IncentiveAgentSummary, m: AgentMonthIncentive, l: LedgerMonth): IncentiveOverviewRow {
  return {
    agent,
    grossUsd: m.grossUsd,
    deductedUsd: m.deductedUsd,
    adjustedUsd: m.adjustedUsd,
    eligible: m.eligible,
    shortfallUsd: m.shortfallUsd,
    ratePerUsd: m.ratePerUsd,
    dailyInr: m.dailyInr,
    weeklyInr: m.weeklyInr,
    monthlyInr: m.monthlyInr,
    dailyWeeklyPayableInr: m.dailyWeeklyPayableInr,
    recoveredInr: l.recoveredInr,
    dailyWeeklyNetInr: l.dailyWeeklyNetInr,
    monthlyPayableInr: m.monthlyPayableInr,
    totalNetInr: l.totalNetInr,
    carryForwardInr: l.carryForwardInr,
    clawbackInr: m.clawback?.amountInr ?? 0,
    dailyWeeklyPaidOn: m.dailyWeeklyPaid?.paidOn ?? null,
    monthlyPaidOn: m.monthlyPaid?.paidOn ?? null,
    canMarkDailyWeekly: canMark(m, l, 'daily-weekly'),
    canMarkMonthly: canMark(m, l, 'monthly'),
    dailyWeeklySettledOutside: settledBeforeTracking(m.payoutDates.dailyWeekly),
    monthlySettledOutside: settledBeforeTracking(m.payoutDates.monthly),
    dailyWeeklyChanged: !!m.dailyWeeklyPaid && m.dailyWeeklyCalculatedInr !== m.dailyWeeklyPayableInr,
    monthlyChanged: !!m.monthlyPaid && m.monthlyCalculatedInr !== m.monthlyPayableInr,
    orderCount: m.orders.filter((o) => o.treatment === 'counted').length,
    deductionCount: m.deductions.filter((d) => d.treatment === 'deducted').length,
    skippedDeductionCount: m.deductions.filter((d) => d.treatment === 'no-date').length,
  };
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Whether a payout can be marked paid now.
 * Daily + weekly: once the month and its last week are over. Monthly: once its payout date has
 * arrived, because refunds before that date can still change it.
 * Only payouts with something to settle can be marked.
 */
export function canMark(m: AgentMonthIncentive, l: LedgerMonth, kind: PayoutKind): boolean {
  if (settledBeforeTracking(kind === 'daily-weekly' ? m.payoutDates.dailyWeekly : m.payoutDates.monthly)) return false;
  if (kind === 'daily-weekly') {
    if (m.dailyWeeklyPaid || m.asOf <= m.periodEnd) return false;
    return m.dailyWeeklyPayableInr > 0 || l.recoveredInr > 0;
  }
  if (m.monthlyPaid || m.asOf < m.payoutDates.monthly) return false;
  return m.monthlyPayableInr > 0;
}

export interface IncentiveMonthEntry {
  agent: IncentiveAgentSummary;
  month: AgentMonthIncentive;
  ledger: LedgerMonth;
}

/** Every agent with sales in the month, or a clawback being recovered in it, in full detail. */
export async function getIncentiveMonthEntries(monthKey: string, asOf: string): Promise<IncentiveMonthEntry[]> {
  const [orders, paid] = await Promise.all([
    incentiveRepository.getIncentiveOrders({ to: loadUntil(monthKey) }),
    incentiveRepository.getPaidPayouts(),
  ]);
  const histories = buildHistories(orders, indexPaid(paid), monthKey, asOf);

  const entries: { uid: number; m: AgentMonthIncentive; l: LedgerMonth }[] = [];
  for (const [uid, h] of histories) {
    const idx = h.months.findIndex((m) => m.monthKey === monthKey);
    if (idx < 0) continue;
    const m = h.months[idx];
    const l = h.ledger[idx];
    if (m.orders.length > 0 || l.recoveredInr > 0 || l.carryForwardInr > 0) entries.push({ uid, m, l });
  }

  const infos = await incentiveRepository.getAgentsByIds(entries.map((e) => e.uid));
  const infoById = new Map(infos.map((i) => [i.uid, i]));
  return entries
    .map((e) => ({ agent: toSummary(infoById.get(e.uid), e.uid), month: e.m, ledger: e.l }))
    .sort((a, b) => b.month.adjustedUsd - a.month.adjustedUsd || a.agent.displayName.localeCompare(b.agent.displayName));
}

/** Month overview for managers: one summary row per agent. */
export async function getIncentiveOverview(monthKey: string, asOf: string): Promise<IncentiveOverviewResponse> {
  const entries = await getIncentiveMonthEntries(monthKey, asOf);
  const rows = entries.map((e) => overviewRow(e.agent, e.month, e.ledger));

  const sum = (f: (r: IncentiveOverviewRow) => number) => r2(rows.reduce((s, r) => s + f(r), 0));
  const sample = calculateAgentMonth(0, monthKey, [], asOf);

  return {
    monthKey,
    asOf,
    phase: sample.phase,
    payoutDates: getPayoutDates(monthKey),
    rows,
    totals: {
      agents: rows.length,
      eligibleAgents: rows.filter((r) => r.eligible).length,
      grossUsd: sum((r) => r.grossUsd),
      adjustedUsd: sum((r) => r.adjustedUsd),
      dailyInr: sum((r) => (r.dailyWeeklyPayableInr > 0 ? r.dailyInr : 0)),
      weeklyInr: sum((r) => (r.dailyWeeklyPayableInr > 0 ? r.weeklyInr : 0)),
      owedInr: sum((r) => r.carryForwardInr),
      monthlyPayableInr: sum((r) => r.monthlyPayableInr),
      dailyWeeklyNetInr: sum((r) => r.dailyWeeklyNetInr),
      recoveredInr: sum((r) => r.recoveredInr),
      clawbackInr: sum((r) => r.clawbackInr),
      totalNetInr: sum((r) => r.totalNetInr),
    },
  };
}

/** One agent's month in full detail, plus their year at a glance. */
export async function getAgentIncentiveDetail(
  agentId: number,
  monthKey: string,
  asOf: string,
): Promise<IncentiveAgentDetailResponse> {
  const { year } = parseMonthKey(monthKey);
  const current = asOf.slice(0, 7);
  const yearEnd = monthKeyOf(year, 12) > current ? current : monthKeyOf(year, 12);
  const upTo = yearEnd > monthKey ? yearEnd : monthKey;

  const [orders, paid] = await Promise.all([
    incentiveRepository.getIncentiveOrders({ to: loadUntil(upTo), agentId }),
    incentiveRepository.getPaidPayouts({ agentId }),
  ]);
  const history = buildHistories(orders, indexPaid(paid), upTo, asOf).get(agentId);
  const [info] = await incentiveRepository.getAgentsByIds([agentId]);
  const agent = toSummary(info, agentId);

  const idx = history ? history.months.findIndex((m) => m.monthKey === monthKey) : -1;
  const month = idx >= 0 ? history!.months[idx] : calculateAgentMonth(agentId, monthKey, [], asOf);
  const ledger = idx >= 0 ? history!.ledger[idx] : buildPayoutLedger([month])[0];

  const yearRows: IncentiveYearRow[] = [];
  if (history) {
    history.months.forEach((m, i) => {
      if (!m.monthKey.startsWith(`${year}-`)) return;
      const l = history.ledger[i];
      yearRows.push({
        monthKey: m.monthKey,
        adjustedUsd: m.adjustedUsd,
        eligible: m.eligible,
        dailyWeeklyNetInr: l.dailyWeeklyNetInr,
        recoveredInr: l.recoveredInr,
        monthlyPayableInr: m.monthlyPayableInr,
        totalNetInr: l.totalNetInr,
        clawbackInr: m.clawback?.amountInr ?? 0,
        dailyWeeklyPaidOn: l.dailyWeeklyPaidOn,
        monthlyPaidOn: l.monthlyPaidOn,
      });
    });
  }

  return {
    agent,
    month,
    ledger,
    year: yearRows,
    canMarkDailyWeekly: canMark(month, ledger, 'daily-weekly'),
    canMarkMonthly: canMark(month, ledger, 'monthly'),
    dailyWeeklySettledOutside: settledBeforeTracking(month.payoutDates.dailyWeekly),
    monthlySettledOutside: settledBeforeTracking(month.payoutDates.monthly),
    stillOwedInr: history ? history.ledger[history.ledger.length - 1].carryForwardInr : 0,
  };
}

/** Net incentive per agent per month for a calendar year. */
export async function getIncentiveAnnualSummary(year: number, asOf: string): Promise<IncentiveAnnualResponse> {
  const current = asOf.slice(0, 7);
  const last = monthKeyOf(year, 12) > current ? current : monthKeyOf(year, 12);
  const monthKeys: string[] = [];
  for (let m = 1; m <= 12; m++) {
    const key = monthKeyOf(year, m);
    if (key <= last) monthKeys.push(key);
  }

  const [orders, paid] = monthKeys.length
    ? await Promise.all([
        incentiveRepository.getIncentiveOrders({ to: loadUntil(last) }),
        incentiveRepository.getPaidPayouts(),
      ])
    : [[], []];
  const histories = buildHistories(orders, indexPaid(paid), last, asOf);
  const ids = [...histories.keys()].filter((uid) =>
    histories.get(uid)!.months.some((m, i) => m.monthKey.startsWith(`${year}-`) && (m.orders.length > 0 || histories.get(uid)!.ledger[i].recoveredInr > 0)),
  );
  const infos = await incentiveRepository.getAgentsByIds(ids);
  const infoById = new Map(infos.map((i) => [i.uid, i]));

  const monthTotals: Record<string, number> = Object.fromEntries(monthKeys.map((k) => [k, 0]));
  const rows = ids.map((uid) => {
    const h = histories.get(uid)!;
    const months: IncentiveAnnualResponse['rows'][number]['months'] = {};
    let total = 0;
    for (const key of monthKeys) {
      const i = h.months.findIndex((m) => m.monthKey === key);
      if (i < 0 || (h.months[i].orders.length === 0 && h.ledger[i].recoveredInr === 0)) {
        months[key] = null;
        continue;
      }
      const l = h.ledger[i];
      months[key] = {
        dailyWeeklyNetInr: l.dailyWeeklyNetInr,
        monthlyPayableInr: l.monthlyPayableInr,
        totalNetInr: l.totalNetInr,
        eligible: h.months[i].eligible,
      };
      total += l.totalNetInr;
      monthTotals[key] = r2(monthTotals[key] + l.totalNetInr);
    }
    return { agent: toSummary(infoById.get(uid), uid), months, totalNetInr: r2(total) };
  });
  rows.sort((a, b) => b.totalNetInr - a.totalNetInr || a.agent.displayName.localeCompare(b.agent.displayName));

  return {
    year,
    monthKeys,
    rows,
    monthTotals,
    totalNetInr: r2(rows.reduce((s, r) => s + r.totalNetInr, 0)),
  };
}

// ─── Marking payouts paid ────────────────────────────────────────────────────

export class IncentivePayoutError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export interface MarkPaidResult {
  marked: number;
  amountInr: number;
}

/**
 * Marks a month's daily + weekly or monthly payout as paid, for the given agents
 * (or every agent with something due when `agentIds` is omitted). The amounts are
 * calculated here, never taken from the request. When `expectedInr` is given for
 * a single agent and the amount has changed since the page was loaded, nothing is
 * marked, so nobody freezes a figure they did not see.
 */
export async function markPayoutsPaid(params: {
  monthKey: string;
  kind: PayoutKind;
  agentIds?: number[];
  expectedInr?: number;
  asOf: string;
  markedById: number;
  markedByName: string | null;
}): Promise<MarkPaidResult> {
  const entries = await getIncentiveMonthEntries(params.monthKey, params.asOf);
  const wanted = params.agentIds ? new Set(params.agentIds) : null;
  const selected = wanted ? entries.filter((e) => wanted.has(e.agent.uid)) : entries;

  if (wanted && params.agentIds!.length === 1) {
    const e = selected[0];
    if (!e) throw new IncentivePayoutError('This agent has no incentive for that month.', 404);
    const already = params.kind === 'daily-weekly' ? e.month.dailyWeeklyPaid : e.month.monthlyPaid;
    if (already) throw new IncentivePayoutError(`Already marked paid on ${already.paidOn}.`, 409);
    if (!canMark(e.month, e.ledger, params.kind)) {
      throw new IncentivePayoutError(
        params.kind === 'daily-weekly'
          ? 'Daily + weekly can be marked paid once the month is over and something is due.'
          : `The monthly incentive can be marked paid from ${e.month.payoutDates.monthly}, when the refund window closes.`,
      );
    }
    const amount = params.kind === 'daily-weekly' ? e.ledger.dailyWeeklyNetInr : e.month.monthlyPayableInr;
    if (params.expectedInr !== undefined && Math.abs(amount - params.expectedInr) > 0.005) {
      throw new IncentivePayoutError(
        `The amount has changed to Rs.${amount} since the page was loaded. Refresh and check it before marking paid.`,
        409,
      );
    }
  }

  const due = selected.filter((e) => canMark(e.month, e.ledger, params.kind));
  const payouts: incentiveRepository.NewPayout[] = due.map((e) => {
    const dw = params.kind === 'daily-weekly';
    return {
      agentId: e.agent.uid,
      monthKey: params.monthKey,
      kind: params.kind,
      grossInr: dw ? e.month.dailyWeeklyPayableInr : e.month.monthlyPayableInr,
      recoveredInr: dw ? e.ledger.recoveredInr : 0,
      amountInr: dw ? e.ledger.dailyWeeklyNetInr : e.month.monthlyPayableInr,
      adjustedUsd: e.month.adjustedUsd,
      paidOn: paidOnWhenMarked(dw ? e.month.payoutDates.dailyWeekly : e.month.payoutDates.monthly, params.asOf),
      markedById: params.markedById,
      markedByName: params.markedByName,
    };
  });
  const marked = await incentiveRepository.createPaidPayouts(payouts);
  return { marked, amountInr: r2(payouts.reduce((s, p) => s + p.amountInr, 0)) };
}

/** Undoes "mark paid" (for mistakes). */
export async function unmarkPayoutPaid(agentId: number, monthKey: string, kind: PayoutKind): Promise<void> {
  const removed = await incentiveRepository.deletePaidPayout(agentId, monthKey, kind);
  if (!removed) throw new IncentivePayoutError('That payout is not marked paid.', 404);
}

// ─── Payout report ───────────────────────────────────────────────────────────

export interface PayoutReportRow {
  paidOn: string;
  agent: IncentiveAgentSummary;
  monthKey: string;
  kind: PayoutKind;
  grossInr: number;
  recoveredInr: number;
  amountInr: number;
  adjustedUsd: number;
  markedByName: string | null;
}

/** Every payout marked paid with a paid-on date in the given year, oldest first. */
export async function getPayoutReport(year: number): Promise<PayoutReportRow[]> {
  const paid = (await incentiveRepository.getPaidPayouts()).filter((p) => p.paidOn.startsWith(`${year}-`));
  const infos = await incentiveRepository.getAgentsByIds([...new Set(paid.map((p) => p.agentId))]);
  const infoById = new Map(infos.map((i) => [i.uid, i]));
  return paid
    .map((p) => ({
      paidOn: p.paidOn,
      agent: toSummary(infoById.get(p.agentId), p.agentId),
      monthKey: p.monthKey,
      kind: p.kind,
      grossInr: p.grossInr,
      recoveredInr: p.recoveredInr,
      amountInr: p.amountInr,
      adjustedUsd: p.adjustedUsd,
      markedByName: p.markedByName,
    }))
    .sort(
      (a, b) =>
        a.paidOn.localeCompare(b.paidOn) ||
        a.monthKey.localeCompare(b.monthKey) ||
        a.kind.localeCompare(b.kind) ||
        a.agent.displayName.localeCompare(b.agent.displayName),
    );
}
