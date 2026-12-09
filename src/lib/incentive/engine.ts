/**
 * Sales incentive calculation engine.
 *
 * Pure functions only (no database access) so every rule is unit-testable.
 * All dates are plain 'YYYY-MM-DD' strings in the business calendar.
 *
 * How it works, per agent per sales month:
 * - A sale's value is its profit in USD (the order's amount charged).
 * - Daily incentive: total profit of each day, matched to the daily tiers.
 * - Weekly incentive: Monday–Sunday weeks, matched to the weekly tiers. A week that
 *   spans two months belongs to the month holding 4 or more of its 7 days, and its
 *   sales on the other month's days count toward it too.
 * - Adjusted score: gross profit minus refunds / chargebacks that happened on or
 *   before the monthly payout date. Refunds without a recorded date are skipped.
 * - Below the qualifying score the agent is disqualified and gets nothing.
 * - Monthly incentive: the whole adjusted score times the rate of its slab.
 * - Daily + weekly are paid on the 20th of the next month, using the score as it
 *   stood on that day. If a later refund (still inside the window) disqualifies
 *   the agent, what was paid is clawed back from their next daily + weekly payout.
 */

import { getRuleSet, IncentiveRuleSet, FlatTier } from './rules';

// ─── Types ───────────────────────────────────────────────────────────────────

export type SaleStatusCode = string | null;

export interface IncentiveOrderInput {
  orderId: number;
  agentId: number;
  /** Sale date, 'YYYY-MM-DD'. */
  saleDate: string;
  /** Profit of the whole deal in USD (amount charged across all parts). */
  profitUsd: number;
  /** CRM sale status: 1 Sold, 2 Refunded, 3 Chargebacked, 4 Partial Refund, 5 Void, 6 Cancelled. */
  saleStatus: SaleStatusCode;
  /** Refund amount recorded on the deal in USD (used for partial refunds). */
  refundUsd: number;
  /** Date the order moved to its current refund / chargeback status, 'YYYY-MM-DD'. */
  refundDate: string | null;
}

export type DeductionType = 'Refund' | 'Chargeback' | 'Partial Refund';

export type DeductionTreatment =
  /** Counted against the adjusted score. */
  | 'deducted'
  /** Happened after the monthly payout date: the agent is safe. */
  | 'after-window'
  /** No refund date recorded in the CRM: skipped. */
  | 'no-date'
  /** Dated in the future relative to the calculation date. */
  | 'not-yet';

export interface IncentiveDeduction {
  orderId: number;
  saleDate: string;
  type: DeductionType;
  amountUsd: number;
  date: string | null;
  treatment: DeductionTreatment;
  /** True when it happened on or before the daily + weekly payout date. */
  beforeDailyWeeklyPayout: boolean;
}

export type OrderTreatment = 'counted' | 'void' | 'cancelled' | 'not-charged';

export interface IncentiveOrderLine extends IncentiveOrderInput {
  treatment: OrderTreatment;
  deduction: IncentiveDeduction | null;
}

export interface IncentiveDay {
  date: string;
  salesUsd: number;
  incentiveInr: number;
}

export interface IncentiveWeek {
  label: string;
  start: string;
  end: string;
  salesUsd: number;
  /** Part of salesUsd made on days of the neighbouring month. */
  otherMonthUsd: number;
  incentiveInr: number;
}

export type IncentivePhase =
  /** The sales month is still running. */
  | 'in-progress'
  /** Month over, daily + weekly not paid yet. */
  | 'awaiting-daily-weekly-payout'
  /** Daily + weekly paid, refunds can still change the monthly incentive. */
  | 'refund-window-open'
  /** Monthly payout date has passed: final. */
  | 'closed';

export interface IncentiveClawback {
  amountInr: number;
  /** Date of the refund / chargeback that disqualified the agent. */
  triggeredOn: string;
  /** Daily + weekly payout date the amount is recovered from. */
  recoverOn: string;
}

export type PayoutKind = 'daily-weekly' | 'monthly';

/** A payout a manager has marked as paid. Its amounts are frozen from then on. */
export interface PayoutRecord {
  monthKey: string;
  kind: PayoutKind;
  /** Daily + weekly: amount earned before clawback recovery. Monthly: the monthly incentive. */
  grossInr: number;
  /** Earlier clawbacks taken from this payout (daily + weekly only). */
  recoveredInr: number;
  /** Amount actually paid. */
  amountInr: number;
  paidOn: string;
  markedByName: string | null;
}

export interface MonthPayoutRecords {
  dailyWeekly?: PayoutRecord | null;
  monthly?: PayoutRecord | null;
}

export interface NextSlabHint {
  /** Score (USD) needed to reach the next rate. */
  targetUsd: number;
  ratePerUsd: number;
  remainingUsd: number;
}

export interface AgentMonthIncentive {
  agentId: number;
  monthKey: string;
  asOf: string;
  phase: IncentivePhase;
  /** Last day whose sales count toward this month: the month end, or the end of its last week. */
  periodEnd: string;
  payoutDates: { dailyWeekly: string; monthly: string };
  qualifyingScoreUsd: number;

  days: IncentiveDay[];
  weeks: IncentiveWeek[];
  orders: IncentiveOrderLine[];
  deductions: IncentiveDeduction[];

  grossUsd: number;
  deductedUsd: number;
  adjustedUsd: number;
  eligible: boolean;
  /** USD still needed to qualify (0 when eligible). */
  shortfallUsd: number;
  ratePerUsd: number;
  nextSlab: NextSlabHint | null;

  dailyInr: number;
  weeklyInr: number;
  monthlyInr: number;

  /** Score as it stood on the daily + weekly payout date (or now, if earlier). */
  adjustedAtDailyWeeklyPayoutUsd: number;
  eligibleAtDailyWeeklyPayout: boolean;
  /** Daily + weekly amount paid (or to be paid) on the 20th. Frozen once marked paid. */
  dailyWeeklyPayableInr: number;
  /** Daily + weekly as the current data calculates it (differs from payable only when marked paid). */
  dailyWeeklyCalculatedInr: number;
  /** Monthly incentive as the current data calculates it. */
  monthlyCalculatedInr: number;
  dailyWeeklyPaid: PayoutRecord | null;
  monthlyPaid: PayoutRecord | null;
  /** Monthly incentive paid (or to be paid) on the monthly payout date. */
  monthlyPayableInr: number;
  clawback: IncentiveClawback | null;
}

// ─── Date helpers ────────────────────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, '0');

export function toDateKey(year: number, month: number, day: number): string {
  return `${year}-${pad(month)}-${pad(day)}`;
}

export function monthKeyOf(year: number, month: number): string {
  return `${year}-${pad(month)}`;
}

export function parseMonthKey(monthKey: string): { year: number; month: number } {
  const [y, m] = monthKey.split('-').map(Number);
  return { year: y, month: m };
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function addMonths(year: number, month: number, delta: number): { year: number; month: number } {
  const idx = year * 12 + (month - 1) + delta;
  return { year: Math.floor(idx / 12), month: (idx % 12) + 1 };
}

/** 0 = Sunday … 6 = Saturday */
function weekday(year: number, month: number, day: number): number {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** A payout day, clamped to the month's last day (e.g. the "30th" of February). */
function payoutDate(year: number, month: number, day: number): string {
  return toDateKey(year, month, Math.min(day, daysInMonth(year, month)));
}

export function getPayoutDates(monthKey: string, rules: IncentiveRuleSet = getRuleSet(monthKey)) {
  const { year, month } = parseMonthKey(monthKey);
  const next = addMonths(year, month, 1);
  const twoLater = addMonths(year, month, 2);
  return {
    dailyWeekly: payoutDate(next.year, next.month, rules.dailyWeeklyPayoutDay),
    monthly: payoutDate(twoLater.year, twoLater.month, rules.monthlyPayoutDay),
  };
}

/**
 * The date a payout counts as paid when it is marked. Marking a month after its
 * payout date records it as paid on that date (it is being caught up on, not paid
 * late), so clawbacks stay on the payout they were always recovered from. Marking
 * it early records the day it was marked.
 */
export function paidOnWhenMarked(scheduled: string, markedOn: string): string {
  return markedOn < scheduled ? markedOn : scheduled;
}

/** The first daily + weekly payout date strictly after the given date. */
export function nextDailyWeeklyPayoutAfter(date: string, payoutDay = 20): string {
  const [y, m, d] = date.split('-').map(Number);
  if (d < payoutDay) return payoutDate(y, m, payoutDay);
  const next = addMonths(y, m, 1);
  return payoutDate(next.year, next.month, payoutDay);
}

/** 'YYYY-MM-DD' shifted by a number of days. */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/**
 * The Monday–Sunday weeks that belong to a month. A week spanning two months
 * belongs to the one holding 4 or more of its 7 days, so it can start in the
 * previous month or end in the next one. Every day is in exactly one month's week.
 */
export function getMonthWeeks(year: number, month: number): { label: string; start: string; end: string; days: string[] }[] {
  const first = toDateKey(year, month, 1);
  const prefix = monthKeyOf(year, month) + '-';
  // Monday on or before the 1st
  let monday = addDays(first, -((weekday(year, month, 1) + 6) % 7));
  const last = toDateKey(year, month, daysInMonth(year, month));
  const weeks: { label: string; start: string; end: string; days: string[] }[] = [];
  while (monday <= last) {
    const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
    if (days.filter((d) => d.startsWith(prefix)).length >= 4) {
      weeks.push({ label: '', start: days[0], end: days[6], days });
    }
    monday = addDays(monday, 7);
  }
  return weeks.map((w, i) => ({ ...w, label: `W${i + 1}` }));
}

// ─── Tier helpers ────────────────────────────────────────────────────────────

const round2 = (n: number) => Math.round(n * 100) / 100;

function flatTier(amountUsd: number, tiers: FlatTier[]): number {
  let result = 0;
  for (const tier of [...tiers].sort((a, b) => a.minUsd - b.minUsd)) {
    if (amountUsd >= tier.minUsd) result = tier.incentiveInr;
  }
  return result;
}

export function dailyIncentiveInr(amountUsd: number, rules: IncentiveRuleSet = getRuleSet('9999-12')): number {
  return amountUsd > 0 ? flatTier(amountUsd, rules.daily) : 0;
}

export function weeklyIncentiveInr(amountUsd: number, rules: IncentiveRuleSet = getRuleSet('9999-12')): number {
  return amountUsd > 0 ? flatTier(amountUsd, rules.weekly) : 0;
}

/** INR per USD for an adjusted score (0 when below the qualifying score). */
export function monthlyRatePerUsd(scoreUsd: number, rules: IncentiveRuleSet = getRuleSet('9999-12')): number {
  if (scoreUsd < rules.qualifyingScoreUsd) return 0;
  let rate = rules.monthlyBaseRatePerUsd;
  for (const slab of [...rules.monthlySlabs].sort((a, b) => a.aboveUsd - b.aboveUsd)) {
    if (scoreUsd > slab.aboveUsd) rate = slab.ratePerUsd;
  }
  return rate;
}

function nextSlabHint(scoreUsd: number, rules: IncentiveRuleSet): NextSlabHint | null {
  if (scoreUsd < rules.qualifyingScoreUsd) {
    return {
      targetUsd: rules.qualifyingScoreUsd,
      ratePerUsd: rules.monthlyBaseRatePerUsd,
      remainingUsd: round2(rules.qualifyingScoreUsd - scoreUsd),
    };
  }
  const next = [...rules.monthlySlabs].sort((a, b) => a.aboveUsd - b.aboveUsd).find((s) => scoreUsd <= s.aboveUsd);
  if (!next) return null;
  // Slabs start just above the boundary; one cent over is enough.
  const target = round2(next.aboveUsd + 0.01);
  return { targetUsd: target, ratePerUsd: next.ratePerUsd, remainingUsd: round2(target - scoreUsd) };
}

// ─── Orders → deductions ─────────────────────────────────────────────────────

function classifyOrder(order: IncentiveOrderInput): OrderTreatment {
  if (order.saleStatus === '5') return 'void';
  if (order.saleStatus === '6') return 'cancelled';
  if (!(order.profitUsd > 0)) return 'not-charged';
  return 'counted';
}

function deductionFor(
  order: IncentiveOrderInput,
  payouts: { dailyWeekly: string; monthly: string },
  asOf: string,
): IncentiveDeduction | null {
  let type: DeductionType;
  let amountUsd: number;
  if (order.saleStatus === '2') {
    type = 'Refund';
    amountUsd = order.profitUsd;
  } else if (order.saleStatus === '3') {
    type = 'Chargeback';
    amountUsd = order.profitUsd;
  } else if (order.saleStatus === '4') {
    type = 'Partial Refund';
    // Only the profit can be lost: never more than the deal's profit.
    amountUsd = Math.min(Math.max(order.refundUsd, 0), order.profitUsd);
  } else {
    return null;
  }
  amountUsd = round2(amountUsd);

  let treatment: DeductionTreatment;
  if (!order.refundDate) treatment = 'no-date';
  else if (order.refundDate > payouts.monthly) treatment = 'after-window';
  else if (order.refundDate > asOf) treatment = 'not-yet';
  else treatment = 'deducted';

  return {
    orderId: order.orderId,
    saleDate: order.saleDate,
    type,
    amountUsd,
    date: order.refundDate,
    treatment,
    beforeDailyWeeklyPayout: !!order.refundDate && order.refundDate <= payouts.dailyWeekly,
  };
}

// ─── Main calculation ────────────────────────────────────────────────────────

/**
 * Calculates one agent's incentives for one sales month.
 * `orders` may contain orders from other months; only those in the month are used.
 * `asOf` is today's date ('YYYY-MM-DD'); nothing dated after it is taken into account.
 */
export function calculateAgentMonth(
  agentId: number,
  monthKey: string,
  orders: IncentiveOrderInput[],
  asOf: string,
  paid: MonthPayoutRecords = {},
): AgentMonthIncentive {
  const rules = getRuleSet(monthKey);
  const { year, month } = parseMonthKey(monthKey);
  const payouts = getPayoutDates(monthKey, rules);
  const monthOrders = orders
    .filter((o) => o.agentId === agentId && o.saleDate.startsWith(monthKey + '-'))
    .sort((a, b) => a.saleDate.localeCompare(b.saleDate) || a.orderId - b.orderId);

  const lines: IncentiveOrderLine[] = monthOrders.map((o) => {
    const treatment = classifyOrder(o);
    return { ...o, treatment, deduction: treatment === 'counted' ? deductionFor(o, payouts, asOf) : null };
  });
  const counted = lines.filter((l) => l.treatment === 'counted');

  // Daily
  const byDay = new Map<string, number>();
  for (const l of counted) byDay.set(l.saleDate, (byDay.get(l.saleDate) || 0) + l.profitUsd);
  const days: IncentiveDay[] = [];
  for (let d = 1; d <= daysInMonth(year, month); d++) {
    const date = toDateKey(year, month, d);
    const salesUsd = round2(byDay.get(date) || 0);
    days.push({ date, salesUsd, incentiveInr: dailyIncentiveInr(salesUsd, rules) });
  }

  // Weekly: a week can include days of the neighbouring months, whose sales count too.
  const monthWeeks = getMonthWeeks(year, month);
  const weekByDay = new Map(byDay);
  if (monthWeeks.length > 0) {
    const from = monthWeeks[0].start;
    const to = monthWeeks[monthWeeks.length - 1].end;
    for (const o of orders) {
      if (o.agentId !== agentId || o.saleDate.startsWith(monthKey + '-') || o.saleDate < from || o.saleDate > to) continue;
      if (classifyOrder(o) !== 'counted') continue;
      weekByDay.set(o.saleDate, (weekByDay.get(o.saleDate) || 0) + o.profitUsd);
    }
  }
  const weeks: IncentiveWeek[] = monthWeeks.map((w) => {
    const salesUsd = round2(w.days.reduce((s, date) => s + (weekByDay.get(date) || 0), 0));
    const otherMonthUsd = round2(
      w.days.filter((date) => !date.startsWith(monthKey + '-')).reduce((s, date) => s + (weekByDay.get(date) || 0), 0),
    );
    return { label: w.label, start: w.start, end: w.end, salesUsd, otherMonthUsd, incentiveInr: weeklyIncentiveInr(salesUsd, rules) };
  });

  const grossUsd = round2(counted.reduce((s, l) => s + l.profitUsd, 0));
  const deductions = counted.map((l) => l.deduction).filter((d): d is IncentiveDeduction => d !== null);
  const applied = deductions.filter((d) => d.treatment === 'deducted');
  const deductedUsd = round2(applied.reduce((s, d) => s + d.amountUsd, 0));
  const adjustedUsd = round2(grossUsd - deductedUsd);

  const eligible = adjustedUsd >= rules.qualifyingScoreUsd;
  const ratePerUsd = monthlyRatePerUsd(adjustedUsd, rules);
  const dailyInr = days.reduce((s, d) => s + d.incentiveInr, 0);
  const weeklyInr = weeks.reduce((s, w) => s + w.incentiveInr, 0);
  // Paid in whole rupees.
  const monthlyInr = eligible ? Math.round(adjustedUsd * ratePerUsd) : 0;

  // Score on the daily + weekly payout date
  const dwCutoff = asOf < payouts.dailyWeekly ? asOf : payouts.dailyWeekly;
  const adjustedAtDw = round2(
    grossUsd - applied.filter((d) => (d.date as string) <= dwCutoff).reduce((s, d) => s + d.amountUsd, 0),
  );
  const eligibleAtDw = adjustedAtDw >= rules.qualifyingScoreUsd;
  const dailyWeeklyCalculatedInr = eligibleAtDw ? dailyInr + weeklyInr : 0;
  const dwPaid = paid.dailyWeekly ?? null;
  const monthlyPaid = paid.monthly ?? null;
  // Once marked paid, the amount actually paid is what counts.
  const dailyWeeklyPayableInr = dwPaid ? dwPaid.grossInr : dailyWeeklyCalculatedInr;

  // Clawback: daily + weekly was paid, then a refund inside the window disqualified the agent.
  // Unmarked months are assumed paid on the payout date, as before.
  const paidOn = dwPaid ? dwPaid.paidOn : payouts.dailyWeekly;
  const wasPaid = dwPaid ? true : eligibleAtDw && asOf > payouts.dailyWeekly;
  let clawback: IncentiveClawback | null = null;
  if (wasPaid && !eligible && dailyWeeklyPayableInr > 0) {
    let triggeredOn = paidOn;
    if (dwPaid) {
      // Find the refund that took the score below the line, scanning every counted refund.
      let running = grossUsd;
      const sorted = [...applied].sort((a, b) => (a.date as string).localeCompare(b.date as string));
      for (const d of sorted) {
        running = round2(running - d.amountUsd);
        if (running < rules.qualifyingScoreUsd) {
          triggeredOn = d.date as string;
          break;
        }
      }
    } else {
      let running = adjustedAtDw;
      const later = applied
        .filter((d) => (d.date as string) > payouts.dailyWeekly)
        .sort((a, b) => (a.date as string).localeCompare(b.date as string));
      for (const d of later) {
        running = round2(running - d.amountUsd);
        if (running < rules.qualifyingScoreUsd) {
          triggeredOn = d.date as string;
          break;
        }
      }
    }
    // A refund recorded before the payment was made is recovered from the next payout after it.
    const from = triggeredOn > paidOn ? triggeredOn : paidOn;
    clawback = {
      amountInr: dailyWeeklyPayableInr,
      triggeredOn,
      recoverOn: nextDailyWeeklyPayoutAfter(from, rules.dailyWeeklyPayoutDay),
    };
  }

  const monthEnd = toDateKey(year, month, daysInMonth(year, month));
  const lastWeekEnd = weeks.length > 0 ? weeks[weeks.length - 1].end : monthEnd;
  const periodEnd = lastWeekEnd > monthEnd ? lastWeekEnd : monthEnd;
  let phase: IncentivePhase;
  if (asOf <= periodEnd) phase = 'in-progress';
  else if (asOf < payouts.dailyWeekly) phase = 'awaiting-daily-weekly-payout';
  else if (asOf < payouts.monthly) phase = 'refund-window-open';
  else phase = 'closed';

  return {
    agentId,
    monthKey,
    asOf,
    phase,
    periodEnd,
    payoutDates: payouts,
    qualifyingScoreUsd: rules.qualifyingScoreUsd,
    days,
    weeks,
    orders: lines,
    deductions,
    grossUsd,
    deductedUsd,
    adjustedUsd,
    eligible,
    shortfallUsd: eligible ? 0 : round2(rules.qualifyingScoreUsd - adjustedUsd),
    ratePerUsd,
    nextSlab: nextSlabHint(adjustedUsd, rules),
    dailyInr,
    weeklyInr,
    monthlyInr,
    adjustedAtDailyWeeklyPayoutUsd: adjustedAtDw,
    eligibleAtDailyWeeklyPayout: eligibleAtDw,
    dailyWeeklyPayableInr,
    dailyWeeklyCalculatedInr,
    monthlyCalculatedInr: monthlyInr,
    dailyWeeklyPaid: dwPaid,
    monthlyPaid,
    monthlyPayableInr: monthlyPaid ? monthlyPaid.amountInr : monthlyInr,
    clawback,
  };
}

// ─── Payout ledger (clawback recovery across months) ─────────────────────────

export interface LedgerMonth {
  monthKey: string;
  dailyWeeklyPayoutDate: string;
  monthlyPayoutDate: string;
  dailyWeeklyPayableInr: number;
  /** Clawbacks recovered from this daily + weekly payout. */
  recoveredInr: number;
  dailyWeeklyNetInr: number;
  monthlyPayableInr: number;
  /** Clawback still owed after this payout, carried to the next one. */
  carryForwardInr: number;
  totalNetInr: number;
  dailyWeeklyPaidOn: string | null;
  monthlyPaidOn: string | null;
}

/**
 * Applies clawbacks to later daily + weekly payouts. `months` must be one agent's
 * results, every month in order with no gaps. A clawback is recovered from the
 * first daily + weekly payout on or after its `recoverOn` date; whatever that
 * payout cannot cover carries forward to the next one.
 */
export function buildPayoutLedger(months: AgentMonthIncentive[]): LedgerMonth[] {
  const sorted = [...months].sort((a, b) => a.monthKey.localeCompare(b.monthKey));
  const clawbacks = sorted
    .filter((m) => m.clawback)
    .map((m) => ({ ...(m.clawback as IncentiveClawback) }))
    .sort((a, b) => a.recoverOn.localeCompare(b.recoverOn));

  let owed = 0;
  let next = 0;
  return sorted.map((m) => {
    while (next < clawbacks.length && clawbacks[next].recoverOn <= m.payoutDates.dailyWeekly) {
      owed += clawbacks[next].amountInr;
      next++;
    }
    let recovered: number;
    let dwNet: number;
    if (m.dailyWeeklyPaid) {
      // Already paid: what was recovered and paid is fixed.
      recovered = m.dailyWeeklyPaid.recoveredInr;
      dwNet = m.dailyWeeklyPaid.amountInr;
      owed = round2(Math.max(0, owed - recovered));
    } else {
      recovered = Math.min(owed, m.dailyWeeklyPayableInr);
      owed = round2(owed - recovered);
      dwNet = m.dailyWeeklyPayableInr - recovered;
    }
    return {
      monthKey: m.monthKey,
      dailyWeeklyPayoutDate: m.payoutDates.dailyWeekly,
      monthlyPayoutDate: m.payoutDates.monthly,
      dailyWeeklyPayableInr: m.dailyWeeklyPayableInr,
      recoveredInr: recovered,
      dailyWeeklyNetInr: dwNet,
      monthlyPayableInr: m.monthlyPayableInr,
      carryForwardInr: owed,
      totalNetInr: round2(dwNet + m.monthlyPayableInr),
      dailyWeeklyPaidOn: m.dailyWeeklyPaid?.paidOn ?? null,
      monthlyPaidOn: m.monthlyPaid?.paidOn ?? null,
    };
  });
}
