import { VendorView } from '@/components/vendor-view';
export const dynamic = 'force-dynamic';
export default async function VendorPage({ params }: { params: Promise<{ token: string }> }): Promise<React.ReactElement> {
  const { token } = await params;
  return <VendorView token={token} />;
}
