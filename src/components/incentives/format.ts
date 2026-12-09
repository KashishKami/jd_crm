const usdFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const inrFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const usd = (n: number) => usdFormatter.format(n || 0);
export const inr = (n: number) => `Rs.${inrFormatter.format(n || 0)}`;

/** '2026-11' → 'Nov 2026' */
export function monthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

/** '2026-11-02' → '2 Nov 2026' (or '2 Nov' with short) */
export function dateLabel(date: string | null | undefined, short = false): string {
  if (!date) return '—';
  const [y, m, d] = date.split('-').map(Number);
  return short ? `${d} ${MONTHS[m - 1]}` : `${d} ${MONTHS[m - 1]} ${y}`;
}

export const PHASE_LABELS: Record<string, { text: string; tone: 'info' | 'warn' | 'ok' | 'muted' }> = {
  'in-progress': { text: 'Month in progress — live', tone: 'info' },
  'awaiting-daily-weekly-payout': { text: 'Awaiting daily + weekly payout', tone: 'warn' },
  'refund-window-open': { text: 'Refund window open', tone: 'warn' },
  closed: { text: 'Final', tone: 'muted' },
};

export const MONTH_SHORT = MONTHS;
