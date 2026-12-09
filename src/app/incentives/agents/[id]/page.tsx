import React, { Suspense } from 'react';
import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '../../../api/auth/[...nextauth]/route';
import { businessDateKey } from '../../../../repository/incentive.repository';
import { canViewAllIncentives } from '../../../../service/incentive.service';
import AgentIncentivesContainer from '../../../../components/incentives/AgentIncentivesContainer';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Agent Incentives | JD CRM',
};

export default async function AgentIncentivesPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session || !session.user) {
    redirect('/login');
  }
  const user = session.user as { id?: string; userPermissions?: string | null; roleId?: number | null };
  const { id } = await params;
  const agentId = parseInt(id, 10);
  if (!agentId) redirect('/incentives/team');

  const canViewAll = canViewAllIncentives(user.userPermissions, user.roleId);
  if (!canViewAll) {
    // Agents only ever see their own page.
    redirect('/incentives');
  }

  return (
    <Suspense fallback={<div className="loader-box">Loading incentives…</div>}>
      <AgentIncentivesContainer
        endpoint={`/api/incentives/agents/${agentId}`}
        currentMonthKey={businessDateKey().slice(0, 7)}
        backHref="/incentives/team"
        canManagePayouts
      />
    </Suspense>
  );
}
