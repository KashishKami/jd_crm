'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { IncentiveAgentDetailResponse } from '../../types/incentive';
import AgentIncentiveView from './AgentIncentiveView';
import MonthPicker from './MonthPicker';
import { monthLabel } from './format';
import './incentives.css';

interface AgentIncentivesContainerProps {
  /** API endpoint returning IncentiveAgentDetailResponse. */
  endpoint: string;
  /** Today's month, 'YYYY-MM' (latest selectable). */
  currentMonthKey: string;
  title?: string;
  backHref?: string;
  /** Managers and admins: show the mark-paid buttons. */
  canManagePayouts?: boolean;
}

export default function AgentIncentivesContainer({
  endpoint,
  currentMonthKey,
  title,
  backHref,
  canManagePayouts = false,
}: AgentIncentivesContainerProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [cy, cm] = currentMonthKey.split('-').map(Number);
  const year = Number(searchParams.get('year')) || cy;
  const month = Number(searchParams.get('month')) || cm;

  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const requestKey = `${endpoint}?year=${year}&month=${month}${reload ? `&r=${reload}` : ''}`;
  const [data, setData] = useState<IncentiveAgentDetailResponse | null>(null);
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
        setData(json.data);
        setResult({ key: requestKey, error: null });
      } catch (e) {
        if (!cancelled) setResult({ key: requestKey, error: (e as Error).message });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [requestKey]);

  const setMonth = (y: number, m: number) => {
    const params = new URLSearchParams(searchParams?.toString());
    params.set('year', String(y));
    params.set('month', String(m));
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  const monthHref = (key: string) => {
    const [y, m] = key.split('-').map(Number);
    return `${pathname}?year=${y}&month=${m}`;
  };

  const agentId = data?.agent.uid;
  const payoutRequest = async (init: RequestInit, query = '') => {
    setBusy(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/incentives/payouts?year=${year}&month=${month}${query}`, init);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not update the payout');
      setReload((n) => n + 1);
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const KIND_LABEL = { 'daily-weekly': 'daily + weekly', monthly: 'monthly' } as const;
  const payoutActions =
    canManagePayouts && agentId
      ? {
          busy,
          onMark: (kind: 'daily-weekly' | 'monthly', expectedInr: number) => {
            if (!window.confirm(`Mark ${data!.agent.displayName}'s ${KIND_LABEL[kind]} payout of Rs.${expectedInr.toLocaleString('en-IN')} as paid? The amount will be locked.`)) return;
            payoutRequest({
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ kind, agentIds: [agentId], expectedInr }),
            });
          },
          onUnmark: (kind: 'daily-weekly' | 'monthly') => {
            if (!window.confirm(`Undo the ${KIND_LABEL[kind]} payout marked paid for ${data!.agent.displayName}? The amount will be recalculated from the current data.`)) return;
            payoutRequest({ method: 'DELETE' }, `&agentId=${agentId}&kind=${kind}`);
          },
        }
      : undefined;

  const heading = title ?? data?.agent.displayName ?? 'Incentives';

  return (
    <div className="inc-page">
      <div className="inc-toolbar">
        <div>
          {backHref && (
            <div>
            <Link href={`${backHref}?year=${year}&month=${month}`} className="inc-link" style={{ fontSize: '0.8rem', display: 'inline-block', marginBottom: 6 }}>
              ← All agents
            </Link>
            </div>
          )}
          <h1 className="page-title">{heading}</h1>
          <p className="page-subtitle">
            {data ? `${data.agent.displayName}${data.agent.teamName ? ` · ${data.agent.teamName}` : ''} · ` : ''}
            {monthLabel(`${year}-${String(month).padStart(2, '0')}`)}
          </p>
        </div>
        <MonthPicker year={year} month={month} maxMonthKey={currentMonthKey} onChange={setMonth} />
      </div>

      {loading && !data && <div className="loader-box">Loading incentives…</div>}
      {error && (
        <div className="error-box">
          <p>{error}</p>
        </div>
      )}
      {actionError && (
        <div className="error-box">
          <p>{actionError}</p>
        </div>
      )}
      {data && (
        <div style={{ opacity: loading ? 0.55 : 1, transition: 'opacity 0.2s' }}>
          <AgentIncentiveView data={data} monthHref={monthHref} payoutActions={payoutActions} />
        </div>
      )}
    </div>
  );
}
