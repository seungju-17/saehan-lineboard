import { factoryName, getSettings, requestByToken } from '@/lib/repo';
import { SHIFT_HOURS } from '@/lib/shift';
import { RequestCard } from './respond';

export const dynamic = 'force-dynamic';
export default async function RespondPage({ params }: { params: Promise<{ token: string }> }): Promise<React.ReactElement> {
  const { token } = await params;
  const r = requestByToken(token);
  const data = r ? { name: r.name, date: r.date, shift: r.shift, hours: SHIFT_HOURS[r.shift], factory: factoryName(r.factory_id), post: r.post_name, product: r.product ?? null, status: r.status } : null;
  return <RequestCard r={data} token={token} minutes={getSettings().expiry_minutes} />;
}
