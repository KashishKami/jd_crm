'use client';

import React from 'react';
import Link from 'next/link';
import type { IncentiveAgentDetailResponse } from '../../types/incentive';
import type { PayoutKind } from '../../lib/incentive/engine';
import { PAYOUT_TRACKING_FROM } from '../../lib/incentive/rules';
import { PHASE_LABELS, dateLabel, inr, monthLabel, usd } from './format';

interface AgentIncentiveViewProps {
  data: IncentiveAgentDetailResponse;
  /** Show order numbers as links to the order page. */
  linkOrders?: boolean;
  /** Build the link for a month row in the year table. */
  monthHref?: (monthKey: string) => string;
  /** Managers only: mark a payout paid, or undo it. */
  payoutActions?: {
    busy: boolean;
    onMark: (kind: PayoutKind, expectedInr: number) => void;
    onUnmark: (kind: PayoutKind) => void;
  };
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const DEDUCTION_LABEL: Record<string, { text: string; tone: string }> = {
  deducted: { text: 'Deducted', tone: 'bad' },
  'after-window': { text: 'After window — safe', tone: 'ok' },
  'no-date': { text: 'No refund date — skipped', tone: 'muted' },
  'not-yet': { text: 'Not yet', tone: 'muted' },
};

const ORDER_STATUS: Record<string, string> = {
  '1': 'Sold',
  '2': 'Refunded',
  '3': 'Chargebacked',
  '4': 'Partial Refund',
  '5': 'Void',
  '6': 'Cancelled',
};

export default function AgentIncentiveView({ data, linkOrders = true, monthHref, payoutActions }: AgentIncentiveViewProps) {
  const { month: m, ledger, year } = data;
  const phase = PHASE_LABELS[m.phase];
  const threshold = m.qualifyingScoreUsd;
  const progress = Math.max(0, Math.min(100, (m.adjustedUsd / threshold) * 100));
  const inProgress = m.phase === 'in-progress';
  const dwPaidLabel = m.dailyWeeklyPaid
    ? `paid ${dateLabel(m.dailyWeeklyPaid.paidOn, true)}`
    : `${m.asOf >= m.payoutDates.dailyWeekly ? 'due' : 'pays'} ${dateLabel(m.payoutDates.dailyWeekly, true)}`;
  const monthlyPaidLabel = m.monthlyPaid
    ? `paid ${dateLabel(m.monthlyPaid.paidOn, true)}`
    : `${m.asOf >= m.payoutDates.monthly ? 'due' : 'pays'} ${dateLabel(m.payoutDates.monthly, true)}`;

  // Calendar: blank cells before the 1st so columns line up Mon..Sun
  const firstWeekday = (new Date(`${m.days[0].date}T00:00:00Z`).getUTCDay() + 6) % 7;
  const weekOf = new Map<string, string>();
  for (const w of m.weeks) {
    for (let d = w.start; d <= w.end; d = nextDay(d)) weekOf.set(d, w.label);
  }

  const counted = m.orders.filter((o) => o.treatment === 'counted');
  const excluded = m.orders.filter((o) => o.treatment !== 'counted');

  return (
    <div className="inc-page">
      {/* Status line */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <span className={`inc-badge ${phase.tone}`}>{phase.text}</span>
        <span className={`inc-badge ${m.eligible ? 'ok' : 'bad'}`}>
          {m.eligible ? 'Eligible' : inProgress ? 'Not qualified yet' : 'Disqualified'}
        </span>
        <span className="inc-card-sub">
          Payout dates: daily + weekly {dateLabel(m.payoutDates.dailyWeekly)} · monthly {dateLabel(m.payoutDates.monthly)}
        </span>
      </div>

      {m.clawback && (
        <div className="inc-alert bad">
          A {m.deductions.find((d) => d.date === m.clawback!.triggeredOn)?.type.toLowerCase() || 'refund'} on{' '}
          {dateLabel(m.clawback.triggeredOn)} took the score below {usd(threshold)} after daily + weekly were paid.{' '}
          <strong>{inr(m.clawback.amountInr)}</strong> is recovered from the daily + weekly payout on{' '}
          {dateLabel(m.clawback.recoverOn)}.
        </div>
      )}
      {ledger.recoveredInr > 0 && (
        <div className="inc-alert warn">
          <strong>{inr(ledger.recoveredInr)}</strong> of an earlier clawback is taken from this month&apos;s daily + weekly
          payout.
          {ledger.carryForwardInr > 0 && <> {inr(ledger.carryForwardInr)} is still owed and carries to the next payout.</>}
        </div>
      )}

      {data.stillOwedInr > 0 && !(ledger.recoveredInr > 0 && ledger.carryForwardInr === data.stillOwedInr) && (
        <div className="inc-alert warn">
          <strong>Still owed: {inr(data.stillOwedInr)}</strong> from an earlier clawback. It is taken from the next daily +
          weekly payouts until it is cleared.
        </div>
      )}

      {/* Headline cards */}
      <div className="inc-cards">
        <div className="inc-card">
          <span className="inc-card-label">Adjusted score</span>
          <span className="inc-card-value">{usd(m.adjustedUsd)}</span>
          <div className={`inc-progress ${m.eligible ? 'ok' : ''}`} aria-hidden="true">
            <span style={{ width: `${progress}%` }} />
          </div>
          <span className="inc-card-sub">
            {m.eligible
              ? m.nextSlab
                ? `${usd(m.nextSlab.remainingUsd)} more for Rs.${m.nextSlab.ratePerUsd}/$`
                : 'Top slab reached'
              : `${usd(m.shortfallUsd)} more to qualify (${usd(threshold)})`}
          </span>
        </div>
        <div className="inc-card">
          <span className="inc-card-label">Monthly incentive</span>
          <span className="inc-card-value">{inr(m.monthlyPayableInr)}</span>
          <span className="inc-card-sub">
            {m.ratePerUsd > 0 ? `${usd(m.adjustedUsd)} × Rs.${m.ratePerUsd}/$` : `Rs.0 below ${usd(threshold)}`}
            {' · '}
            {monthlyPaidLabel}
          </span>
        </div>
        <div className="inc-card">
          <span className="inc-card-label">Daily + weekly</span>
          <span className="inc-card-value">{inr(ledger.dailyWeeklyNetInr)}</span>
          <span className="inc-card-sub">
            Daily {inr(m.dailyInr)} + weekly {inr(m.weeklyInr)}
            {!m.eligibleAtDailyWeeklyPayout && m.dailyInr + m.weeklyInr > 0 && ' — not paid while below the qualifying score'}
            {' · '}
            {dwPaidLabel}
          </span>
        </div>
        <div className="inc-card">
          <span className="inc-card-label">Total for {monthLabel(m.monthKey)}</span>
          <span className="inc-card-value">{inr(ledger.totalNetInr)}</span>
          <span className="inc-card-sub">
            Gross {usd(m.grossUsd)}
            {m.deductedUsd > 0 && <> − refunds {usd(m.deductedUsd)}</>}
          </span>
        </div>
      </div>

      <PayoutStatus data={data} actions={payoutActions} />

      <div className="inc-two-col">
        {/* Daily calendar */}
        <section className="inc-section">
          <div className="inc-section-head">
            <h3>Daily sales</h3>
            <span>Green days earned a daily incentive</span>
          </div>
          <div className="inc-section-body">
            <div className="inc-calendar">
              {WEEKDAYS.map((d) => (
                <div key={d} className="inc-calendar-head">
                  {d}
                </div>
              ))}
              {Array.from({ length: firstWeekday }).map((_, i) => (
                <div key={`pad-${i}`} />
              ))}
              {m.days.map((d) => {
                const cls = ['inc-day', d.salesUsd > 0 ? '' : 'empty', d.incentiveInr > 0 ? 'earned' : '', d.date === m.asOf ? 'today' : '']
                  .filter(Boolean)
                  .join(' ');
                return (
                  <div key={d.date} className={cls} title={weekOf.get(d.date) ? `Week ${weekOf.get(d.date)}` : 'Not in any week'}>
                    <span className="inc-day-num">{Number(d.date.slice(8))}</span>
                    {d.salesUsd > 0 && <span className="inc-day-sales">{usd(d.salesUsd)}</span>}
                    {d.incentiveInr > 0 && <span className="inc-day-inr">{inr(d.incentiveInr)}</span>}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Weeks */}
        <section className="inc-section">
          <div className="inc-section-head">
            <h3>Weekly</h3>
            <span>Monday – Sunday · a week across two months counts in the month with 4+ of its days</span>
          </div>
          {m.weeks.length > 0 && m.weeks[0].start > m.days[0].date && (
            <div className="inc-section-body inc-card-sub">
              {dateLabel(m.days[0].date, true)}
              {m.weeks[0].start > nextDay(m.days[0].date) ? `–${dateLabel(prevDay(m.weeks[0].start), true)}` : ''} count toward the
              last week of {monthLabel(prevMonthKey(m.monthKey))}.
            </div>
          )}
          {m.weeks.length > 0 && m.weeks[m.weeks.length - 1].end < m.days[m.days.length - 1].date && (
            <div className="inc-section-body inc-card-sub">
              {dateLabel(nextDay(m.weeks[m.weeks.length - 1].end), true)}
              {nextDay(m.weeks[m.weeks.length - 1].end) < m.days[m.days.length - 1].date ? `–${dateLabel(m.days[m.days.length - 1].date, true)}` : ''}{' '}
              count toward the first week of {monthLabel(nextMonthKey(m.monthKey))}.
            </div>
          )}
          <div className="inc-table-wrap">
            <table className="custom-table">
              <thead>
                <tr>
                  <th>Week</th>
                  <th className="num">Sales</th>
                  <th className="num">Incentive</th>
                </tr>
              </thead>
              <tbody>
                {m.weeks.map((w) => (
                  <tr key={w.label}>
                    <td>
                      {w.label} <span className="inc-card-sub">{dateLabel(w.start, true)}–{dateLabel(w.end, true)}</span>
                    </td>
                    <td className="num">
                      {usd(w.salesUsd)}
                      {w.otherMonthUsd > 0 && <div className="inc-card-sub">incl. {usd(w.otherMonthUsd)} from {w.start < m.days[0].date ? monthLabel(w.start.slice(0, 7)) : monthLabel(w.end.slice(0, 7))}</div>}
                    </td>
                    <td className="num">{inr(w.incentiveInr)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  <td className="num">{usd(m.weeks.reduce((s, w) => s + w.salesUsd, 0))}</td>
                  <td className="num">{inr(m.weeklyInr)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      </div>

      {/* Refunds & chargebacks */}
      <section className="inc-section">
        <div className="inc-section-head">
          <h3>Refunds &amp; chargebacks</h3>
          <span>
            Counted when they happen on or before {dateLabel(m.payoutDates.monthly)}
          </span>
        </div>
        {m.deductions.length === 0 ? (
          <div className="inc-section-body inc-card-sub">None on this month&apos;s sales.</div>
        ) : (
          <div className="inc-table-wrap">
            <table className="custom-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Sale date</th>
                  <th>Type</th>
                  <th>Refund date</th>
                  <th className="num">Amount</th>
                  <th>Effect</th>
                </tr>
              </thead>
              <tbody>
                {m.deductions.map((d) => {
                  const label = DEDUCTION_LABEL[d.treatment];
                  return (
                    <tr key={d.orderId}>
                      <td>{orderCell(d.orderId, linkOrders)}</td>
                      <td>{dateLabel(d.saleDate)}</td>
                      <td>{d.type}</td>
                      <td>{dateLabel(d.date)}</td>
                      <td className="num">{usd(d.amountUsd)}</td>
                      <td>
                        <span className={`inc-badge ${label.tone}`}>{label.text}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Orders */}
      <section className="inc-section">
        <div className="inc-section-head">
          <h3>Sales counted</h3>
          <span>
            {counted.length} {counted.length === 1 ? 'deal' : 'deals'}
            {excluded.length > 0 && ` · ${excluded.length} not counted`}
          </span>
        </div>
        {m.orders.length === 0 ? (
          <div className="inc-section-body inc-card-sub">No sales in {monthLabel(m.monthKey)}.</div>
        ) : (
          <div className="inc-table-wrap">
            <table className="custom-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Sale date</th>
                  <th>Status</th>
                  <th className="num">Profit</th>
                  <th>Counted</th>
                </tr>
              </thead>
              <tbody>
                {m.orders.map((o) => (
                  <tr key={o.orderId} className={o.treatment === 'counted' ? '' : 'dim'}>
                    <td>{orderCell(o.orderId, linkOrders)}</td>
                    <td>{dateLabel(o.saleDate)}</td>
                    <td>{ORDER_STATUS[o.saleStatus ?? ''] ?? '—'}</td>
                    <td className="num">{usd(o.profitUsd)}</td>
                    <td>
                      {o.treatment === 'counted'
                        ? 'Yes'
                        : o.treatment === 'not-charged'
                        ? 'No — not charged'
                        : `No — ${o.treatment}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Year */}
      {year.length > 0 && (
        <section className="inc-section">
          <div className="inc-section-head">
            <h3>{m.monthKey.slice(0, 4)} at a glance</h3>
            <span>Net of clawbacks</span>
          </div>
          <div className="inc-table-wrap">
            <table className="custom-table">
              <thead>
                <tr>
                  <th>Month</th>
                  <th className="num">Adjusted score</th>
                  <th>Status</th>
                  <th className="num">Daily + weekly</th>
                  <th className="num">Monthly</th>
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {year.map((y) => (
                  <tr key={y.monthKey}>
                    <td>
                      {monthHref ? (
                        <Link className="inc-link" href={monthHref(y.monthKey)}>
                          {monthLabel(y.monthKey)}
                        </Link>
                      ) : (
                        monthLabel(y.monthKey)
                      )}
                    </td>
                    <td className="num">{usd(y.adjustedUsd)}</td>
                    <td>
                      <span className={`inc-badge ${y.eligible ? 'ok' : 'bad'}`}>{y.eligible ? 'Eligible' : 'Not eligible'}</span>
                      {y.clawbackInr > 0 && <span className="inc-badge warn" style={{ marginLeft: 6 }}>Clawback</span>}
                    </td>
                    <td className="num">
                      {inr(y.dailyWeeklyNetInr)}
                      {y.recoveredInr > 0 && <span className="inc-card-sub"> (−{inr(y.recoveredInr)})</span>}
                    </td>
                    <td className="num">{inr(y.monthlyPayableInr)}</td>
                    <td className="num">{inr(y.totalNetInr)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  <td />
                  <td />
                  <td className="num">{inr(year.reduce((s, y) => s + y.dailyWeeklyNetInr, 0))}</td>
                  <td className="num">{inr(year.reduce((s, y) => s + y.monthlyPayableInr, 0))}</td>
                  <td className="num">{inr(year.reduce((s, y) => s + y.totalNetInr, 0))}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      )}

      <section className="inc-section">
        <div className="inc-section-head">
          <h3>How it&apos;s calculated</h3>
        </div>
        <div className="inc-section-body">
          <ul className="inc-rules-list">
            <li>Each sale counts its profit (amount charged) on its sale date. Void, cancelled and uncharged deals don&apos;t count.</li>
            <li>Daily: $350 → Rs.300 · $500 → Rs.500 · $700 → Rs.1,000 · $1,000 → Rs.1,500 · $1,500 → Rs.2,500 · $2,500 → Rs.4,000.</li>
            <li>Weekly (Mon–Sun; a week across two months counts in the month with 4 or more of its days, with all 7 days&apos; sales): $2,000 → Rs.3,000 · $3,000 → Rs.4,500 · $4,000 → Rs.7,000 · $5,000 → Rs.9,000 · $6,000 → Rs.12,000.</li>
            <li>Monthly, on the whole adjusted score: $5,000+ Rs.2/$ · over $7,000 Rs.3/$ · over $8,000 Rs.4/$ · over $10,000 Rs.5/$ · over $12,500 Rs.5.5/$ · over $15,000 Rs.6/$.</li>
            <li>Below {usd(threshold)} adjusted score, no incentive is paid. Refunds and chargebacks reduce the score of the month the sale was made in, if they happen by the monthly payout date.</li>
            <li>If a refund after the 20th drops the score below {usd(threshold)}, the daily + weekly already paid is recovered from the next daily + weekly payout.</li>
          </ul>
        </div>
      </section>
    </div>
  );
}

function prevDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function shiftMonth(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}
const prevMonthKey = (k: string) => shiftMonth(k, -1);
const nextMonthKey = (k: string) => shiftMonth(k, 1);

function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function orderCell(orderId: number, link: boolean) {
  return link ? (
    <Link className="inc-link" href={`/orders/${orderId}`} prefetch={false}>
      #{orderId}
    </Link>
  ) : (
    <>#{orderId}</>
  );
}

function PayoutStatus({
  data,
  actions,
}: {
  data: IncentiveAgentDetailResponse;
  actions: AgentIncentiveViewProps['payoutActions'];
}) {
  const { month: m, ledger } = data;
  const rows: {
    kind: PayoutKind;
    label: string;
    date: string;
    amount: number;
    paid: typeof m.dailyWeeklyPaid;
    calculated: number;
    canMark: boolean;
    notYet: string;
  }[] = [
    {
      kind: 'daily-weekly',
      label: 'Daily + weekly',
      date: m.payoutDates.dailyWeekly,
      amount: ledger.dailyWeeklyNetInr,
      paid: m.dailyWeeklyPaid,
      calculated: m.dailyWeeklyCalculatedInr,
      canMark: data.canMarkDailyWeekly,
      notYet:
        m.phase === 'in-progress'
          ? 'Month still running'
          : data.dailyWeeklySettledOutside && ledger.dailyWeeklyNetInr > 0
            ? 'Paid before CRM tracking'
            : 'Nothing due',
    },
    {
      kind: 'monthly',
      label: 'Monthly',
      date: m.payoutDates.monthly,
      amount: m.monthlyPayableInr,
      paid: m.monthlyPaid,
      calculated: m.monthlyCalculatedInr,
      canMark: data.canMarkMonthly,
      notYet:
        m.asOf < m.payoutDates.monthly
          ? `Can be marked from ${dateLabel(m.payoutDates.monthly)}`
          : data.monthlySettledOutside && m.monthlyPayableInr > 0
            ? 'Paid before CRM tracking'
            : 'Nothing due',
    },
  ];

  return (
    <section className="inc-section">
      <div className="inc-section-head">
        <h3>Payouts</h3>
        <span>
          Once marked paid, the amount is locked. Later refunds are recovered as clawbacks. Payouts due before{' '}
          {dateLabel(PAYOUT_TRACKING_FROM)} were paid before CRM tracking.
        </span>
      </div>
      <div className="inc-table-wrap">
        <table className="custom-table">
          <thead>
            <tr>
              <th>Payout</th>
              <th>Due</th>
              <th className="num">Amount</th>
              <th>Status</th>
              {actions && <th />}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.kind}>
                <td>{r.label}</td>
                <td>{dateLabel(r.date)}</td>
                <td className="num">
                  {inr(r.amount)}
                  {r.kind === 'daily-weekly' && ledger.recoveredInr > 0 && (
                    <div className="inc-card-sub">after {inr(ledger.recoveredInr)} clawback</div>
                  )}
                </td>
                <td>
                  {r.paid ? (
                    <>
                      <span className="inc-badge ok">Paid {dateLabel(r.paid.paidOn)}</span>
                      {r.paid.markedByName && <div className="inc-card-sub">Marked by {r.paid.markedByName}</div>}
                      {r.calculated !== r.paid.grossInr && (
                        <div className="inc-card-sub" style={{ color: '#92400e' }}>
                          Now calculates {inr(r.calculated)}
                          {r.kind === 'daily-weekly' && r.calculated < r.paid.grossInr && !m.eligible
                            ? ' — recovered as a clawback'
                            : ' — locked at the paid amount'}
                        </div>
                      )}
                    </>
                  ) : r.canMark ? (
                    <span className="inc-badge warn">Not marked paid</span>
                  ) : (
                    <span className="inc-badge muted">{r.notYet}</span>
                  )}
                </td>
                {actions && (
                  <td className="num">
                    {r.paid ? (
                      <button
                        type="button"
                        className="btn-secondary-custom"
                        style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                        disabled={actions.busy}
                        onClick={() => actions.onUnmark(r.kind)}
                      >
                        Undo
                      </button>
                    ) : r.canMark ? (
                      <button
                        type="button"
                        className="btn-primary-custom"
                        style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                        disabled={actions.busy}
                        onClick={() => actions.onMark(r.kind, r.amount)}
                      >
                        Mark paid
                      </button>
                    ) : null}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
