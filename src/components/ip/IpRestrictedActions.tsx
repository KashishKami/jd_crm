'use client';

import React from 'react';
import Link from 'next/link';
import { signOut } from 'next-auth/react';

export default function IpRestrictedActions() {
  return (
    <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'center' }}>
      <Link href="/" className="btn-primary" prefetch={false}>
        Try again
      </Link>
      <button
        type="button"
        className="btn-primary"
        style={{ border: 'none', cursor: 'pointer', backgroundColor: '#64748b' }}
        onClick={() => signOut({ callbackUrl: '/login' })}
      >
        Sign out
      </button>
    </div>
  );
}
