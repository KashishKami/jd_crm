import React, { Suspense } from 'react';
import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '../../api/auth/[...nextauth]/route';
import { businessDateKey } from '../../../repository/incentive.repository';
import { canViewAllIncentives } from '../../../service/incentive.service';
import TeamIncentivesContainer from '../../../components/incentives/TeamIncentivesContainer';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Sales Incentives | JD CRM',
  description: 'Daily, weekly and monthly incentives for every sales agent',
};

export default async function TeamIncentivesPage() {
  const session = await getServerSession(authOptions);
  if (!session || !session.user) {
    redirect('/login');
  }
  const user = session.user as { userPermissions?: string | null; roleId?: number | null };
  if (!canViewAllIncentives(user.userPermissions, user.roleId)) {
    redirect('/incentives');
  }

  return (
    <Suspense fallback={<div className="loader-box">Loading incentives…</div>}>
      <TeamIncentivesContainer currentMonthKey={businessDateKey().slice(0, 7)} />
    </Suspense>
  );
}
