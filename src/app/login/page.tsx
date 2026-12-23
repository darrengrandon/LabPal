import { redirect } from 'next/navigation';
import { LoginForm } from '@/components/auth/LoginForm';
import { isAuthed, isSetupComplete } from '@/server/auth/guard';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Sign in' };

export default async function LoginPage() {
  if (!isSetupComplete()) redirect('/setup');
  if (await isAuthed()) redirect('/');
  return <LoginForm />;
}
