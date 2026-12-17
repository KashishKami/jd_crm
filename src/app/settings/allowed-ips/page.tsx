import { getServerSession } from 'next-auth/next';
import { redirect } from 'next/navigation';
import { authOptions } from '../../api/auth/[...nextauth]/route';
import { hasPermission } from '../../../service/permission.service';
import AllowedIpsClient from '../../../components/settings/AllowedIpsClient';

export default async function AllowedIpsPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user || !hasPermission(session.user.userPermissions, 'super-admin')) {
    redirect('/access-denied');
  }
  return (
    <div className="agents-page-container">
      <div className="page-header">
        <div>
          <h1 className="page-title">Allowed IPs</h1>
          <p className="page-subtitle">
            When the restriction is on, people can use JD CRM only from these IP addresses, unless
            their role has &quot;access:any-ip&quot; (Super Admin always has it).
          </p>
        </div>
      </div>
      <AllowedIpsClient />
    </div>
  );
}
