import type { AgentMonthIncentive, LedgerMonth } from '../lib/incentive/engine';

export type { AgentMonthIncentive, LedgerMonth } from '../lib/incentive/engine';

export interface IncentiveAgentSummary {
  uid: number;
  displayName: string;
  teamName: string | null;
  active: boolean;
}

/** One agent's figures for a month, without the per-order breakdown. */
export interface IncentiveOverviewRow {
  agent: IncentiveAgentSummary;
  grossUsd: number;
  deductedUsd: number;
  adjustedUsd: number;
  eligible: boolean;
  shortfallUsd: number;
  ratePerUsd: number;
  dailyInr: number;
  weeklyInr: number;
  monthlyInr: number;
  dailyWeeklyPayableInr: number;
  recoveredInr: number;
  dailyWeeklyNetInr: number;
  monthlyPayableInr: number;
  totalNetInr: number;
  carryForwardInr: number;
  clawbackInr: number;
  dailyWeeklyPaidOn: string | null;
  monthlyPaidOn: string | null;
  canMarkDailyWeekly: boolean;
  canMarkMonthly: boolean;
  /** Due before CRM tracking started: settled from the Excel sheet. */
  dailyWeeklySettledOutside: boolean;
  monthlySettledOutside: boolean;
  /** Marked paid, but the current data now calculates a different amount. */
  dailyWeeklyChanged: boolean;
  monthlyChanged: boolean;
  orderCount: number;
  deductionCount: number;
  skippedDeductionCount: number;
}

export interface IncentiveOverviewTotals {
  agents: number;
  eligibleAgents: number;
  grossUsd: number;
  adjustedUsd: number;
  dailyInr: number;
  weeklyInr: number;
  monthlyPayableInr: number;
  dailyWeeklyNetInr: number;
  recoveredInr: number;
  clawbackInr: number;
  totalNetInr: number;
  /** Clawbacks still to be recovered after this month's payout. */
  owedInr: number;
}

export interface IncentiveOverviewResponse {
  monthKey: string;
  asOf: string;
  phase: AgentMonthIncentive['phase'];
  payoutDates: AgentMonthIncentive['payoutDates'];
  rows: IncentiveOverviewRow[];
  totals: IncentiveOverviewTotals;
}

export interface IncentiveYearRow {
  monthKey: string;
  adjustedUsd: number;
  eligible: boolean;
  dailyWeeklyNetInr: number;
  recoveredInr: number;
  monthlyPayableInr: number;
  totalNetInr: number;
  clawbackInr: number;
  dailyWeeklyPaidOn: string | null;
  monthlyPaidOn: string | null;
}

export interface IncentiveAgentDetailResponse {
  agent: IncentiveAgentSummary;
  month: AgentMonthIncentive;
  ledger: LedgerMonth;
  year: IncentiveYearRow[];
  /** Set for managers: whether each payout can be marked paid now. */
  canMarkDailyWeekly: boolean;
  canMarkMonthly: boolean;
  dailyWeeklySettledOutside: boolean;
  monthlySettledOutside: boolean;
  /** Clawback still to be recovered from future payouts, as of today. */
  stillOwedInr: number;
}

export interface IncentiveAnnualRow {
  agent: IncentiveAgentSummary;
  months: Record<string, { dailyWeeklyNetInr: number; monthlyPayableInr: number; totalNetInr: number; eligible: boolean } | null>;
  totalNetInr: number;
}

export interface IncentiveAnnualResponse {
  year: number;
  monthKeys: string[];
  rows: IncentiveAnnualRow[];
  monthTotals: Record<string, number>;
  totalNetInr: number;
}
