import { JoinDeviceView } from '@/components/pair/JoinDeviceView';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Link device' };

export default function JoinPage() {
  return <JoinDeviceView initialCode="" />;
}
