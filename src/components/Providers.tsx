'use client';

import React from 'react';
import { SessionProvider } from 'next-auth/react';
import IpBlockWatcher from './ip/IpBlockWatcher';

interface ProvidersProps {
  children: React.ReactNode;
}

export default function Providers({ children }: ProvidersProps) {
  return (
    <SessionProvider>
      <IpBlockWatcher />
      {children}
    </SessionProvider>
  );
}
