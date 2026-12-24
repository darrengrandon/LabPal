import { JoinDeviceView } from '@/components/pair/JoinDeviceView';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Link device' };

export default async function JoinCodePage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <JoinDeviceView initialCode={code} />;
}
