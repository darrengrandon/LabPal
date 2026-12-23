import { redirect } from 'next/navigation';
import { SetupWizard } from '@/components/auth/SetupWizard';
import { isSetupComplete } from '@/server/auth/guard';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Setup' };

export default function SetupPage() {
  if (isSetupComplete()) redirect('/');
  return <SetupWizard />;
}
