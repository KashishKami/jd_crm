'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Pagination from '../Pagination';

interface AllowedIp {
  allowedIpId: number;
  ipRange: string;
  label: string;
  isActive: boolean;
  createdByName: string | null;
  createdAt: string;
}

interface BlockEntry {
  blockId: number;
  username: string | null;
  ip: string;
  stage: 'login' | 'request';
  path: string;
  createdAt: string;
}

interface Overview {
  enabled: boolean;
  updatedByName: string | null;
  updatedAt: string | null;
  currentIp: string | null;
  currentIpAllowed: boolean;
  entries: AllowedIp[];
  blocks: BlockEntry[];
  blocksPage: number;
  blocksTotal: number;
  blocksTotalPages: number;
}

const styles = `
.aip { display: flex; flex-direction: column; gap: 20px; max-width: 1000px; }
.aip-card { background: #fff; border: 1px solid var(--border-color); border-radius: 12px; padding: 20px 24px; box-shadow: var(--shadow-sm, 0 1px 2px rgba(0,0,0,.05)); }
.aip-card h2 { font-size: 1.05rem; font-weight: 600; color: #0f172a; margin: 0 0 12px; }
.aip-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.aip-muted { color: var(--text-muted); font-size: .875rem; }
.aip-status { display: inline-flex; align-items: center; gap: 8px; font-weight: 600; }
.aip-dot { width: 10px; height: 10px; border-radius: 50%; }
.aip-btn { border: none; border-radius: 6px; padding: 9px 18px; font-weight: 500; cursor: pointer; font-size: .875rem; }
.aip-btn:disabled { opacity: .6; cursor: default; }
.aip-btn-primary { background: var(--accent-color); color: #fff; }
.aip-btn-danger { background: #dc2626; color: #fff; }
.aip-btn-ghost { background: #f1f5f9; color: #0f172a; }
.aip-btn-link { background: none; color: #dc2626; padding: 4px 8px; }
.aip-form { display: grid; grid-template-columns: 1fr 1fr auto auto; gap: 10px; align-items: end; }
.aip-form label { display: block; font-size: .8rem; font-weight: 500; color: #334155; margin-bottom: 4px; }
.aip-form input { width: 100%; padding: 9px 12px; border: 1px solid var(--border-color); border-radius: 6px; font-size: .9rem; }
@media (max-width: 760px) { .aip-form { grid-template-columns: 1fr; } }
.aip-table { width: 100%; border-collapse: collapse; font-size: .875rem; }
.aip-table th { text-align: left; color: #64748b; font-weight: 500; padding: 8px 10px; border-bottom: 1px solid var(--border-color); }
.aip-table td { padding: 10px; border-bottom: 1px solid #f1f5f9; vertical-align: middle; }
.aip-mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.aip-badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: .75rem; font-weight: 500; }
.aip-badge-on { background: #dcfce7; color: #166534; }
.aip-badge-off { background: #f1f5f9; color: #64748b; }
.aip-badge-you { background: #dbeafe; color: #1e40af; margin-left: 6px; }
.aip-banner { padding: 10px 14px; border-radius: 8px; font-size: .875rem; }
.aip-banner-error { background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; }
.aip-banner-warn { background: #fffbeb; color: #92400e; border: 1px solid #fde68a; }
.aip-banner-ok { background: #f0fdf4; color: #166534; border: 1px solid #bbf7d0; }
`;

function formatDate(value: string | null) {
  if (!value) return '';
  return new Date(value).toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

export default function AllowedIpsClient() {
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [ipRange, setIpRange] = useState('');
  const [label, setLabel] = useState('');
  const [blocksPage, setBlocksPage] = useState(1);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/settings/allowed-ips?blocksPage=${blocksPage}`, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not load the allowed IPs.');
      setData(json);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [blocksPage]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  async function call(url: string, method: string, body?: unknown, success?: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(url, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Something went wrong. Please try again.');
      if (success) setNotice(success);
      await load();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function addIp(value: string, name: string) {
    const ok = await call('/api/settings/allowed-ips', 'POST', { ipRange: value, label: name }, `${value} added.`);
    if (ok) {
      setIpRange('');
      setLabel('');
    }
  }

  async function toggleRestriction() {
    if (!data) return;
    const turningOn = !data.enabled;
    if (turningOn) {
      const activeCount = data.entries.filter((e) => e.isActive).length;
      const lines = ['Turn the IP restriction ON?', ''];
      if (activeCount === 0) {
        lines.push('The allowed list is empty: only roles with "access:any-ip" (Super Admin) will be able to use the CRM.');
      } else {
        lines.push(`Everyone without "access:any-ip" will be limited to the ${activeCount} active IP address(es) in the list.`);
      }
      if (!data.currentIpAllowed) {
        lines.push('', `Your current IP (${data.currentIp ?? 'unknown'}) is not in the list. You keep access as Super Admin, but other users on this network will be blocked.`);
      }
      if (!window.confirm(lines.join('\n'))) return;
    } else if (!window.confirm('Turn the IP restriction OFF? Everyone will be able to sign in from any network.')) {
      return;
    }
    await call('/api/settings/ip-restriction', 'PUT', { enabled: turningOn },
      turningOn ? 'IP restriction is ON.' : 'IP restriction is OFF.');
  }

  async function toggleEntry(entry: AllowedIp) {
    await call(`/api/settings/allowed-ips/${entry.allowedIpId}`, 'PATCH', { isActive: !entry.isActive },
      `${entry.ipRange} ${entry.isActive ? 'paused' : 'activated'}.`);
  }

  async function removeEntry(entry: AllowedIp, isYours: boolean) {
    const warning = isYours && data?.enabled
      ? `\n\nThis is the IP you are using now. Other users on this network will be blocked straight away.`
      : '';
    if (!window.confirm(`Remove ${entry.ipRange}${entry.label ? ` (${entry.label})` : ''} from the allowed list?${warning}`)) return;
    await call(`/api/settings/allowed-ips/${entry.allowedIpId}`, 'DELETE', undefined, `${entry.ipRange} removed.`);
  }

  if (loading) return <div className="aip-muted">Loading…</div>;
  if (!data) return <div className="aip-banner aip-banner-error">{error}</div>;

  const currentInList = data.currentIp
    ? data.entries.some((e) => e.ipRange === data.currentIp)
    : true;

  return (
    <div className="aip">
      <style dangerouslySetInnerHTML={{ __html: styles }} />

      {error && <div className="aip-banner aip-banner-error" role="alert">{error}</div>}
      {notice && <div className="aip-banner aip-banner-ok" role="status">{notice}</div>}

      <section className="aip-card">
        <div className="aip-row">
          <div>
            <h2>IP restriction</h2>
            <div className="aip-status" data-testid="ip-restriction-status">
              <span className="aip-dot" style={{ background: data.enabled ? '#16a34a' : '#94a3b8' }} />
              {data.enabled ? 'ON: only the allowed IPs below can use the CRM' : 'OFF: anyone can sign in from any network'}
            </div>
            {data.updatedAt && (
              <div className="aip-muted" style={{ marginTop: 6 }}>
                Last changed by {data.updatedByName ?? 'unknown'} on {formatDate(data.updatedAt)}
              </div>
            )}
          </div>
          <button
            type="button"
            className={`aip-btn ${data.enabled ? 'aip-btn-danger' : 'aip-btn-primary'}`}
            onClick={toggleRestriction}
            disabled={busy}
          >
            {data.enabled ? 'Turn OFF' : 'Turn ON'}
          </button>
        </div>
      </section>

      <section className="aip-card">
        <div className="aip-row" style={{ marginBottom: 14 }}>
          <div>
            <h2 style={{ marginBottom: 4 }}>Your current IP</h2>
            <span className="aip-mono" data-testid="current-ip">{data.currentIp ?? 'unknown'}</span>{' '}
            {data.currentIpAllowed
              ? <span className="aip-badge aip-badge-on">In the allowed list</span>
              : <span className="aip-badge aip-badge-off">Not in the allowed list</span>}
          </div>
          {data.currentIp && !currentInList && (
            <button
              type="button"
              className="aip-btn aip-btn-ghost"
              onClick={() => addIp(data.currentIp as string, label || 'Office')}
              disabled={busy}
            >
              Add my current IP
            </button>
          )}
        </div>

        <form
          className="aip-form"
          onSubmit={(e) => {
            e.preventDefault();
            addIp(ipRange.trim(), label.trim());
          }}
        >
          <div>
            <label htmlFor="aip-ip">IP address or range</label>
            <input
              id="aip-ip"
              className="aip-mono"
              value={ipRange}
              onChange={(e) => setIpRange(e.target.value)}
              placeholder="103.163.224.78 or 103.163.224.0/24"
              required
            />
          </div>
          <div>
            <label htmlFor="aip-label">Name</label>
            <input
              id="aip-label"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. DB Park"
              maxLength={100}
            />
          </div>
          <button type="submit" className="aip-btn aip-btn-primary" disabled={busy || !ipRange.trim()}>
            Add IP
          </button>
          <span />
        </form>
      </section>

      <section className="aip-card">
        <h2>Allowed IPs ({data.entries.length})</h2>
        {data.entries.length === 0 ? (
          <div className="aip-banner aip-banner-warn">
            No IPs yet. If the restriction is turned on with an empty list, only Super Admin can use the CRM.
          </div>
        ) : (
          <table className="aip-table">
            <thead>
              <tr>
                <th>IP / range</th>
                <th>Name</th>
                <th>Status</th>
                <th>Added</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.entries.map((entry) => {
                const isYours = entry.ipRange === data.currentIp;
                return (
                  <tr key={entry.allowedIpId}>
                    <td className="aip-mono">
                      {entry.ipRange}
                      {isYours && <span className="aip-badge aip-badge-you">You</span>}
                    </td>
                    <td>{entry.label || <span className="aip-muted">–</span>}</td>
                    <td>
                      <span className={`aip-badge ${entry.isActive ? 'aip-badge-on' : 'aip-badge-off'}`}>
                        {entry.isActive ? 'Active' : 'Paused'}
                      </span>
                    </td>
                    <td className="aip-muted">
                      {formatDate(entry.createdAt)}
                      {entry.createdByName ? ` · ${entry.createdByName}` : ''}
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button type="button" className="aip-btn aip-btn-ghost" onClick={() => toggleEntry(entry)} disabled={busy}>
                        {entry.isActive ? 'Pause' : 'Activate'}
                      </button>{' '}
                      <button type="button" className="aip-btn aip-btn-link" onClick={() => removeEntry(entry, isYours)} disabled={busy}>
                        Remove
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <section className="aip-card">
        <h2>Recent blocked attempts{data.blocksTotal > 0 ? ` (${data.blocksTotal})` : ''}</h2>
        <p className="aip-muted" style={{ marginTop: -6, marginBottom: 12 }}>
          Sign-ins and pages refused by the IP restriction. Repeats from the same person and IP are recorded once every 10 minutes.
        </p>
        {data.blocks.length === 0 ? (
          <div className="aip-muted">None so far.</div>
        ) : (
          <table className="aip-table">
            <thead>
              <tr>
                <th>When</th>
                <th>User</th>
                <th>IP</th>
                <th>What</th>
              </tr>
            </thead>
            <tbody>
              {data.blocks.map((b) => (
                <tr key={b.blockId}>
                  <td className="aip-muted">{formatDate(b.createdAt)}</td>
                  <td>{b.username ?? '–'}</td>
                  <td className="aip-mono">{b.ip}</td>
                  <td>{b.stage === 'login' ? 'Sign-in' : `Page ${b.path}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {data.blocksTotalPages > 1 && (
          <div style={{ marginTop: 12 }} data-testid="blocks-pagination">
            <Pagination
              currentPage={data.blocksPage}
              totalPages={data.blocksTotalPages}
              totalItems={data.blocksTotal}
              itemLabel="blocked attempts"
              onPageChange={setBlocksPage}
            />
          </div>
        )}
      </section>
    </div>
  );
}
