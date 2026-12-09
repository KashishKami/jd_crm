import React, { Suspense } from 'react';
import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '../api/auth/[...nextauth]/route';
import { businessDateKey } from '../../repository/incentive.repository';
import AgentIncentivesContainer from '../../components/incentives/AgentIncentivesContainer';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'My Incentives | JD CRM',
  description: 'Your daily, weekly and monthly sales incentives',
};

export default async function MyIncentivesPage() {
  const session = await getServerSession(authOptions);
  if (!session || !session.user) {
    redirect('/login');
  }
  const currentMonthKey = businessDateKey().slice(0, 7);

  return (
    <Suspense fallback={<div className="loader-box">Loading incentives…</div>}>
      <AgentIncentivesContainer endpoint="/api/incentives/me" currentMonthKey={currentMonthKey} title="My Incentives" />
    </Suspense>
  );
}
