/**
 * Sales incentive rules (daily, weekly and monthly plans).
 *
 * Rules are versioned by `effectiveFrom` (first month they apply to, 'YYYY-MM').
 * To change the plan later, append a new entry instead of editing an old one,
 * so past months keep being calculated with the rules that applied at the time.
 */

export interface FlatTier {
  /** Minimum amount in USD (inclusive) to reach this tier. */
  minUsd: number;
  /** Incentive in INR for reaching this tier. */
  incentiveInr: number;
}

export interface RateSlab {
  /** The slab applies when the score is strictly greater than this USD amount. */
  aboveUsd: number;
  /** INR paid per USD of the WHOLE score. */
  ratePerUsd: number;
}

export interface IncentiveRuleSet {
  effectiveFrom: string;
  /** Adjusted monthly score (USD) needed to receive any incentive (inclusive). */
  qualifyingScoreUsd: number;
  daily: FlatTier[];
  weekly: FlatTier[];
  /** Base rate for a qualifying score that is not above any slab boundary. */
  monthlyBaseRatePerUsd: number;
  monthlySlabs: RateSlab[];
  /** Day of the month after the sales month on which daily + weekly are paid. */
  dailyWeeklyPayoutDay: number;
  /** Day of the month two months after the sales month on which monthly is paid. */
  monthlyPayoutDay: number;
}

export const INCENTIVE_RULE_SETS: IncentiveRuleSet[] = [
  {
    effectiveFrom: '2026-01',
    qualifyingScoreUsd: 5000,
    daily: [
      { minUsd: 350, incentiveInr: 300 },
      { minUsd: 500, incentiveInr: 500 },
      { minUsd: 700, incentiveInr: 1000 },
      { minUsd: 1000, incentiveInr: 1500 },
      { minUsd: 1500, incentiveInr: 2500 },
      { minUsd: 2500, incentiveInr: 4000 },
    ],
    weekly: [
      { minUsd: 2000, incentiveInr: 3000 },
      { minUsd: 3000, incentiveInr: 4500 },
      { minUsd: 4000, incentiveInr: 7000 },
      { minUsd: 5000, incentiveInr: 9000 },
      { minUsd: 6000, incentiveInr: 12000 },
    ],
    monthlyBaseRatePerUsd: 2,
    monthlySlabs: [
      { aboveUsd: 7000, ratePerUsd: 3 },
      { aboveUsd: 8000, ratePerUsd: 4 },
      { aboveUsd: 10000, ratePerUsd: 5 },
      { aboveUsd: 12500, ratePerUsd: 5.5 },
      { aboveUsd: 15000, ratePerUsd: 6 },
    ],
    dailyWeeklyPayoutDay: 20,
    monthlyPayoutDay: 30,
  },
];

/** Returns the rule set in force for a sales month ('YYYY-MM'). */
export function getRuleSet(monthKey: string): IncentiveRuleSet {
  const sorted = [...INCENTIVE_RULE_SETS].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  let chosen = sorted[0];
  for (const set of sorted) {
    if (set.effectiveFrom <= monthKey) chosen = set;
  }
  return chosen;
}

/**
 * Payouts due before this date were settled before incentives were tracked in the
 * CRM (from the Excel sheet). They are treated as paid on their due date and cannot
 * be marked paid here, so the CRM never locks a figure that may differ from what was
 * actually paid. Payouts due on or after it are marked paid in the CRM.
 */
export const PAYOUT_TRACKING_FROM = '2026-12-01';

/** Whether a payout due on this date was settled before CRM tracking started. */
export function settledBeforeTracking(dueDate: string): boolean {
  return dueDate < PAYOUT_TRACKING_FROM;
}
