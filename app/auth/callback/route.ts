import {NextRequest, NextResponse} from 'next/server';
import {serverDB} from '@/lib/supabase-server';
import {isVerifiedLogin} from '@/lib/auth/linking';

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get('code');
  const next = req.nextUrl.searchParams.get('next') === '/account' ? '/account' : '/dashboard';
  if (code) {
    const db = await serverDB();
    const {data, error} = await db.auth.exchangeCodeForSession(code);
    if (error) return NextResponse.redirect(new URL('/login?error=auth', req.url));
    if (data.user && !isVerifiedLogin(data.user)) {
      await db.auth.signOut();
      return NextResponse.redirect(new URL('/login?error=unverified', req.url));
    }
  }
  return NextResponse.redirect(new URL(next, req.url));
}
