import {createServerClient, type CookieOptions} from '@supabase/ssr';
import {NextResponse, type NextRequest} from 'next/server';
import {SUPABASE_URL, SUPABASE_KEY, supabaseConfigured} from '@/lib/env';

type CookieToSet = {name: string; value: string; options: CookieOptions};

export async function middleware(request: NextRequest) {
  if (!supabaseConfigured) return NextResponse.next({request});
  let response = NextResponse.next({request});
  const db = createServerClient(SUPABASE_URL, SUPABASE_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(items: CookieToSet[]) {
        items.forEach(({name, value}) => request.cookies.set(name, value));
        response = NextResponse.next({request});
        items.forEach(({name, value, options}) => response.cookies.set(name, value, options));
      },
    },
  });
  await db.auth.getUser();
  return response;
}

export const config = {
  matcher: ['/((?!api/health|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
};
