'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { IncentiveAnnualResponse, IncentiveOverviewResponse, IncentiveOverviewRow } from '../../types/incentive';
import type { PayoutKind } from '../../lib/incentive/engine';
import MonthPicker from './MonthPicker';
import { settledBeforeTracking } from '../../lib/incentive/rules';
import { MONTH_SHORT, PHASE_LABELS, dateLabel, inr, monthLabel, usd } from './format';
import './incentives.css';

interface TeamIncentivesContainerProps {
  currentMonthKey: string;
}

export default function TeamIncentivesContainer({ currentMonthKey }: TeamIncentivesContainerProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [cy, cm] = currentMonthKey.split('-').map(Number);
  const year = Number(searchParams.get('year')) || cy;
  const month = Number(searchParams.get('month')) || cm;
  const view = searchParams.get('view') === 'year' ? 'year' : 'month';

  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'info' | 'bad'; text: string } | null>(null);
  const requestKey =
    (view === 'year' ? `/api/incentives/annual?year=${year}` : `/api/incentives?year=${year}&month=${month}`) +
    (reload ? `&r=${reload}` : '');
  const [overview, setOverview] = useState<IncentiveOverviewResponse | null>(null);
  const [annual, setAnnual] = useState<IncentiveAnnualResponse | null>(null);
  const [result, setResult] = useState<{ key: string; error: string | null } | null>(null);
  const loading = result?.key !== requestKey;
  const error = loading ? null : result?.error ?? null;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(requestKey, { cache: 'no-store' });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Could not load incentives');
        if (cancelled) return;
        if (requestKey.startsWith('/api/incentives/annual')) setAnnual(json.data);
        else setOverview(json.data);
        setResult({ key: requestKey, error: null });
      } catch (e) {
        if (!cancelled) setResult({ key: requestKey, error: (e as Error).message });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [requestKey]);

  const update = (changes: Record<string, string>) => {
    const params = new URLSearchParams(searchParams?.toString());
    Object.entries(changes).forEach(([k, v]) => params.set(k, v));
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  const payoutRequest = async (init: RequestInit, query = '') => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/incentives/payouts?year=${year}&month=${month}${query}`, init);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not update the payout');
      if (json.data && typeof json.data.marked === 'number') {
        setNotice({
          tone: 'info',
          text: `${json.data.marked} payout${json.data.marked === 1 ? '' : 's'} marked paid (${inr(json.data.amountInr)}).`,
        });
      }
      setReload((n) => n + 1);
    } catch (e) {
      setNotice({ tone: 'bad', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const KIND_LABEL: Record<PayoutKind, string> = { 'daily-weekly': 'daily + weekly', monthly: 'monthly' };
  const markOne = (row: IncentiveOverviewRow, kind: PayoutKind) => {
    const amount = kind === 'daily-weekly' ? row.dailyWeeklyNetInr : row.monthlyPayableInr;
    if (!window.confirm(`Mark ${row.agent.displayName}'s ${KIND_LABEL[kind]} payout of ${inr(amount)} as paid? The amount will be locked.`)) return;
    payoutRequest({
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, agentIds: [row.agent.uid], expectedInr: amount }),
    });
  };
  const markAll = (kind: PayoutKind, count: number, amount: number) => {
    if (!window.confirm(`Mark ${count} ${KIND_LABEL[kind]} payout${count === 1 ? '' : 's'} totalling ${inr(amount)} as paid? The amounts will be locked.`)) return;
    payoutRequest({
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind }),
    });
  };

  const agentHref = (uid: number, y = year, m = month) => `/incentives/agents/${uid}?year=${y}&month=${m}`;

  return (
    <div className="inc-page">
      <div className="inc-toolbar">
        <div>
          <h1 className="page-title">Sales Incentives</h1>
          <p className="page-subtitle">
            {view === 'year' ? `${year} — net payout per agent per month` : `${monthLabel(`${year}-${String(month).padStart(2, '0')}`)} — all sales agents`}
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <div className="inc-tabs" role="tablist" aria-label="View">
            <button type="button" role="tab" aria-selected={view === 'month'} className={view === 'month' ? 'active' : ''} onClick={() => update({ view: 'month' })}>
              Month
            </button>
            <button type="button" role="tab" aria-selected={view === 'year'} className={view === 'year' ? 'active' : ''} onClick={() => update({ view: 'year' })}>
              Year
            </button>
          </div>
          {view === 'month' ? (
            <MonthPicker year={year} month={month} maxMonthKey={currentMonthKey} onChange={(y, m) => update({ year: String(y), month: String(m) })} />
          ) : (
            <select className="filter-select-custom" style={{ width: 'auto' }} aria-label="Year" value={year} onChange={(e) => update({ year: e.target.value })}>
              {Array.from({ length: cy - 2026 + 1 }, (_, i) => cy - i).map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          )}
          {view === 'month' && (
            <a className="btn-secondary-custom" href={`/api/incentives/export?year=${year}&month=${month}`} style={{ padding: '8px 14px', fontSize: '0.8rem' }}>
              Export Excel
            </a>
          )}
          <a
            className="btn-secondary-custom"
            href={`/api/incentives/payouts/export?year=${year}`}
            style={{ padding: '8px 14px', fontSize: '0.8rem' }}
            title={`Every payout marked paid in ${year}: amounts, paid on and marked by`}
          >
            Payout report
          </a>
        </div>
      </div>

      {notice && (
        <div className={notice.tone === 'bad' ? 'error-box' : 'inc-alert info'}>
          {notice.tone === 'bad' ? <p>{notice.text}</p> : notice.text}
        </div>
      )}
      {loading && !(view === 'year' ? annual : overview) && <div className="loader-box">Loading incentives…</div>}
      {error && (
        <div className="error-box">
          <p>{error}</p>
        </div>
      )}

      <div style={{ opacity: loading ? 0.55 : 1, transition: 'opacity 0.2s' }}>
        {view === 'month' && overview && <MonthView data={overview} agentHref={agentHref} busy={busy} onMark={markOne} onMarkAll={markAll} />}
        {view === 'year' && annual && <YearView data={annual} agentHref={agentHref} />}
      </div>
    </div>
  );
}

function MonthView({
  data,
  agentHref,
  busy,
  onMark,
  onMarkAll,
}: {
  data: IncentiveOverviewResponse;
  agentHref: (uid: number) => string;
  busy: boolean;
  onMark: (row: IncentiveOverviewRow, kind: PayoutKind) => void;
  onMarkAll: (kind: PayoutKind, count: number, amountInr: number) => void;
}) {
  const { totals, rows } = data;
  const dwDue = rows.filter((r) => r.canMarkDailyWeekly);
  const monthlyDue = rows.filter((r) => r.canMarkMonthly);
  const dwPaidCount = rows.filter((r) => r.dailyWeeklyPaidOn).length;
  const monthlyPaidCount = rows.filter((r) => r.monthlyPaidOn).length;
  const changed = rows.filter((r) => r.dailyWeeklyChanged || r.monthlyChanged).length;
  const phase = PHASE_LABELS[data.phase];
  const skipped = rows.reduce((s, r) => s + r.skippedDeductionCount, 0);

  return (
    <div className="inc-page">
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <span className={`inc-badge ${phase.tone}`}>{phase.text}</span>
        <span className="inc-card-sub">
          Payout dates: daily + weekly {dateLabel(data.payoutDates.dailyWeekly)} · monthly {dateLabel(data.payoutDates.monthly)}
        </span>
      </div>

      {skipped > 0 && (
        <div className="inc-alert info">
          {skipped} refund{skipped === 1 ? '' : 's'} / chargeback{skipped === 1 ? '' : 's'} this month {skipped === 1 ? 'has' : 'have'} no recorded refund
          date in the CRM, so {skipped === 1 ? 'it is' : 'they are'} not deducted.
        </div>
      )}

      <div className="inc-cards">
        <div className="inc-card">
          <span className="inc-card-label">Total incentive</span>
          <span className="inc-card-value">{inr(totals.totalNetInr)}</span>
          <span className="inc-card-sub">Net of clawbacks recovered</span>
        </div>
        <div className="inc-card">
          <span className="inc-card-label">Daily + weekly</span>
          <span className="inc-card-value">{inr(totals.dailyWeeklyNetInr)}</span>
          <span className="inc-card-sub">Due {dateLabel(data.payoutDates.dailyWeekly, true)}</span>
        </div>
        <div className="inc-card">
          <span className="inc-card-label">Monthly</span>
          <span className="inc-card-value">{inr(totals.monthlyPayableInr)}</span>
          <span className="inc-card-sub">Due {dateLabel(data.payoutDates.monthly, true)}</span>
        </div>
        <div className="inc-card">
          <span className="inc-card-label">Eligible agents</span>
          <span className="inc-card-value">
            {totals.eligibleAgents} / {totals.agents}
          </span>
          <span className="inc-card-sub">Adjusted score {usd(totals.adjustedUsd)}</span>
        </div>
        {totals.owedInr > 0 && (
          <div className="inc-card">
            <span className="inc-card-label">Still owed</span>
            <span className="inc-card-value">{inr(totals.owedInr)}</span>
            <span className="inc-card-sub">Clawbacks carried to later payouts</span>
          </div>
        )}
        {(totals.clawbackInr > 0 || totals.recoveredInr > 0) && (
          <div className="inc-card">
            <span className="inc-card-label">Clawbacks</span>
            <span className="inc-card-value">{inr(totals.clawbackInr)}</span>
            <span className="inc-card-sub">Raised on this month · {inr(totals.recoveredInr)} recovered here</span>
          </div>
        )}
      </div>

      <section className="inc-section">
        <div className="inc-section-head">
          <h3>Payouts</h3>
          <span>Marking paid locks the amount. Later refunds are recovered as clawbacks.</span>
        </div>
        <div className="inc-section-body" style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center' }}>
          <PayoutSummary
            label="Daily + weekly"
            paidCount={dwPaidCount}
            due={dwDue.length}
            dueInr={dwDue.reduce((s, r) => s + r.dailyWeeklyNetInr, 0)}
            busy={busy}
            onMarkAll={() => onMarkAll('daily-weekly', dwDue.length, dwDue.reduce((s, r) => s + r.dailyWeeklyNetInr, 0))}
            notYet={settledBeforeTracking(data.payoutDates.dailyWeekly) ? 'Paid before CRM tracking' : undefined}
          />
          <PayoutSummary
            label="Monthly"
            paidCount={monthlyPaidCount}
            due={monthlyDue.length}
            dueInr={monthlyDue.reduce((s, r) => s + r.monthlyPayableInr, 0)}
            busy={busy}
            onMarkAll={() => onMarkAll('monthly', monthlyDue.length, monthlyDue.reduce((s, r) => s + r.monthlyPayableInr, 0))}
            notYet={
              data.asOf < data.payoutDates.monthly
                ? `Can be marked from ${dateLabel(data.payoutDates.monthly)}`
                : settledBeforeTracking(data.payoutDates.monthly)
                  ? 'Paid before CRM tracking'
                  : undefined
            }
          />
        </div>
        {changed > 0 && (
          <div className="inc-section-body">
            <div className="inc-alert warn">
              {changed} paid payout{changed === 1 ? '' : 's'} now calculate{changed === 1 ? 's' : ''} a different amount from what was paid. Open the agent to see the difference.
            </div>
          </div>
        )}
      </section>

      <section className="inc-section">
        <div className="inc-section-head">
          <h3>Agents</h3>
          <span>Everyone with sales this month · click a name for the full breakdown</span>
        </div>
        {rows.length === 0 ? (
          <div className="inc-section-body inc-card-sub">No sales this month.</div>
        ) : (
          <div className="inc-table-wrap">
            <table className="custom-table">
              <thead>
                <tr>
                  <th>Agent</th>
                  <th className="num">Gross</th>
                  <th className="num">Refunds / CB</th>
                  <th className="num">Adjusted</th>
                  <th>Status</th>
                  <th className="num">Rate</th>
                  <th className="num">Daily</th>
                  <th className="num">Weekly</th>
                  <th className="num">D + W net</th>
                  <th className="num">Monthly</th>
                  <th className="num">Total</th>
                  <th>Paid</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.agent.uid}>
                    <td>
                      <Link className="inc-link" href={agentHref(r.agent.uid)}>
                        {r.agent.displayName}
                      </Link>
                      {!r.agent.active && <span className="inc-badge muted" style={{ marginLeft: 6 }}>Inactive</span>}
                      {r.agent.teamName && <div className="inc-card-sub">{r.agent.teamName}</div>}
                    </td>
                    <td className="num">{usd(r.grossUsd)}</td>
                    <td className="num">{r.deductedUsd ? `−${usd(r.deductedUsd)}` : '—'}</td>
                    <td className="num">{usd(r.adjustedUsd)}</td>
                    <td>
                      <span className={`inc-badge ${r.eligible ? 'ok' : 'bad'}`}>
                        {r.eligible ? 'Eligible' : `Short ${usd(r.shortfallUsd)}`}
                      </span>
                      {r.clawbackInr > 0 && <span className="inc-badge warn" style={{ marginLeft: 6 }}>Clawback {inr(r.clawbackInr)}</span>}
                    </td>
                    <td className="num">{r.ratePerUsd ? `Rs.${r.ratePerUsd}` : '—'}</td>
                    <td className="num" {...unearned(r, data.phase === 'in-progress')}>{inr(r.dailyInr)}</td>
                    <td className="num" {...unearned(r, data.phase === 'in-progress')}>{inr(r.weeklyInr)}</td>
                    <td className="num">
                      {inr(r.dailyWeeklyNetInr)}
                      {r.recoveredInr > 0 && <div className="inc-card-sub">−{inr(r.recoveredInr)} recovered</div>}
                      {r.carryForwardInr > 0 && <div className="inc-card-sub" style={{ color: '#b91c1c' }}>{inr(r.carryForwardInr)} still owed</div>}
                    </td>
                    <td className="num">{inr(r.monthlyPayableInr)}</td>
                    <td className="num">
                      <strong>{inr(r.totalNetInr)}</strong>
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <PaidCell label="D+W" settledOutside={r.dailyWeeklySettledOutside && r.dailyWeeklyNetInr > 0} paidOn={r.dailyWeeklyPaidOn} changed={r.dailyWeeklyChanged} canMark={r.canMarkDailyWeekly} busy={busy} onMark={() => onMark(r, 'daily-weekly')} />
                      <PaidCell label="Monthly" settledOutside={r.monthlySettledOutside && r.monthlyPayableInr > 0} paidOn={r.monthlyPaidOn} changed={r.monthlyChanged} canMark={r.canMarkMonthly} busy={busy} onMark={() => onMark(r, 'monthly')} />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  <td className="num">{usd(totals.grossUsd)}</td>
                  <td className="num">{usd(totals.grossUsd - totals.adjustedUsd)}</td>
                  <td className="num">{usd(totals.adjustedUsd)}</td>
                  <td />
                  <td />
                  <td className="num" title="Earned only">{inr(totals.dailyInr)}</td>
                  <td className="num" title="Earned only">{inr(totals.weeklyInr)}</td>
                  <td className="num">{inr(totals.dailyWeeklyNetInr)}</td>
                  <td className="num">{inr(totals.monthlyPayableInr)}</td>
                  <td className="num">{inr(totals.totalNetInr)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function PayoutSummary({
  label,
  paidCount,
  due,
  dueInr,
  busy,
  onMarkAll,
  notYet,
}: {
  label: string;
  paidCount: number;
  due: number;
  dueInr: number;
  busy: boolean;
  onMarkAll: () => void;
  notYet?: string;
}) {
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
      <strong style={{ fontSize: '0.85rem' }}>{label}</strong>
      <span className="inc-badge ok">{paidCount} paid</span>
      {due > 0 ? (
        <>
          <span className="inc-badge warn">
            {due} to pay · {inr(dueInr)}
          </span>
          <button type="button" className="btn-primary-custom" style={{ padding: '6px 12px', fontSize: '0.78rem' }} disabled={busy} onClick={onMarkAll}>
            Mark all paid
          </button>
        </>
      ) : (
        <span className="inc-badge muted">{notYet ?? 'Nothing to mark'}</span>
      )}
    </div>
  );
}

function PaidCell({
  label,
  settledOutside,
  paidOn,
  changed,
  canMark,
  busy,
  onMark,
}: {
  label: string;
  settledOutside: boolean;
  paidOn: string | null;
  changed: boolean;
  canMark: boolean;
  busy: boolean;
  onMark: () => void;
}) {
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 4 }}>
      <span className="inc-card-sub" style={{ width: 52 }}>{label}</span>
      {paidOn ? (
        <span className={`inc-badge ${changed ? 'warn' : 'ok'}`} title={changed ? 'Now calculates a different amount' : undefined}>
          Paid {dateLabel(paidOn)}
        </span>
      ) : canMark ? (
        <button type="button" className="btn-secondary-custom" style={{ padding: '2px 8px', fontSize: '0.72rem' }} disabled={busy} onClick={onMark}>
          Mark paid
        </button>
      ) : settledOutside ? (
        <span className="inc-badge muted" title="Due before incentives were tracked in the CRM">
          Before CRM
        </span>
      ) : (
        <span className="inc-card-sub">—</span>
      )}
    </div>
  );
}

/** Daily and weekly amounts an agent did not earn (below the qualifying score) are greyed out. */
function unearned(r: IncentiveOverviewRow, inProgress: boolean): React.TdHTMLAttributes<HTMLTableCellElement> {
  if (r.dailyWeeklyPayableInr > 0 || (r.dailyInr === 0 && r.weeklyInr === 0)) return {};
  if (inProgress) return { style: { color: '#94a3b8' }, title: 'Paid only if the agent qualifies this month' };
  return {
    style: { color: '#94a3b8', textDecoration: 'line-through' },
    title: 'Not earned: below the qualifying score',
  };
}

function YearView({ data, agentHref }: { data: IncentiveAnnualResponse; agentHref: (uid: number, y?: number, m?: number) => string }) {
  return (
    <section className="inc-section">
      <div className="inc-section-head">
        <h3>{data.year} payouts</h3>
        <span>Total net incentive {inr(data.totalNetInr)}</span>
      </div>
      {data.rows.length === 0 ? (
        <div className="inc-section-body inc-card-sub">No sales in {data.year}.</div>
      ) : (
        <div className="inc-table-wrap">
          <table className="custom-table">
            <thead>
              <tr>
                <th>Agent</th>
                {data.monthKeys.map((k) => (
                  <th key={k} className="num">
                    {MONTH_SHORT[Number(k.slice(5)) - 1]}
                  </th>
                ))}
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.agent.uid}>
                  <td>
                    <Link className="inc-link" href={agentHref(r.agent.uid, data.year, Number(data.monthKeys[data.monthKeys.length - 1]?.slice(5)) || 1)}>
                      {r.agent.displayName}
                    </Link>
                  </td>
                  {data.monthKeys.map((k) => {
                    const cell = r.months[k];
                    if (!cell) return <td key={k} className="num">—</td>;
                    return (
                      <td key={k} className="num" title={`Daily + weekly ${inr(cell.dailyWeeklyNetInr)} · Monthly ${inr(cell.monthlyPayableInr)}`}>
                        <Link className="inc-link" style={{ color: cell.eligible ? undefined : '#94a3b8', fontWeight: cell.eligible ? 600 : 400 }} href={agentHref(r.agent.uid, data.year, Number(k.slice(5)))}>
                          {inr(cell.totalNetInr)}
                        </Link>
                      </td>
                    );
                  })}
                  <td className="num">
                    <strong>{inr(r.totalNetInr)}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td>
                {data.monthKeys.map((k) => (
                  <td key={k} className="num">
                    {inr(data.monthTotals[k])}
                  </td>
                ))}
                <td className="num">{inr(data.totalNetInr)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}
