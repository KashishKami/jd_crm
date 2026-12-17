import React from 'react';
import { headers } from 'next/headers';
import { getClientIp } from '../../lib/ip/ipMatch';
import IpRestrictedActions from '../../components/ip/IpRestrictedActions';

export const dynamic = 'force-dynamic';

export default async function IpRestrictedPage() {
  const ip = getClientIp(await headers());

  return (
    <div className="denied-container">
      <div className="denied-card">
        <div className="denied-icon">
          <svg fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
          </svg>
        </div>
        <h2 className="denied-title">Access restricted</h2>
        <p className="denied-message">
          You can&apos;t use JD CRM from this network. JD CRM is only available from the office.
        </p>
        <p className="denied-message">
          Your IP: <strong data-testid="ip-restricted-ip">{ip ?? 'unknown'}</strong>
        </p>
        <p className="denied-message">
          If you need remote access, contact your administrator.
        </p>
        <IpRestrictedActions />
      </div>
    </div>
  );
}
