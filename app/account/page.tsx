import {redirect} from 'next/navigation';
import {serverDB} from '@/lib/supabase-server';
import {supabaseConfigured} from '@/lib/env';
import AccountLinks from '@/components/account-links';

export default async function AccountPage() {
  if (!supabaseConfigured) redirect('/login');
  const db = await serverDB();
  const {data: {user}} = await db.auth.getUser();
  if (!user) redirect('/login');
  const providers = (user.identities ?? []).map((i) => i.provider);
  return (
    <AccountLinks
      email={user.email_confirmed_at ? user.email ?? '' : ''}
      phone={user.phone_confirmed_at ? user.phone ?? '' : ''}
      hasGoogle={providers.includes('google')}
    />
  );
}
