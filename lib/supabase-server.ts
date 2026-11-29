import {createServerClient, type CookieOptions} from '@supabase/ssr';
import {cookies} from 'next/headers';
import {SUPABASE_URL, SUPABASE_KEY} from '@/lib/env';

type CookieToSet = {name: string; value: string; options: CookieOptions};

export async function serverDB() {
  const store = await cookies();
  return createServerClient(SUPABASE_URL, SUPABASE_KEY, {
    cookies: {
      getAll() {
        return store.getAll();
      },
      setAll(items: CookieToSet[]) {
        try {
          items.forEach(({name, value, options}) => store.set(name, value, options));
        } catch {
          // Server Components can't set cookies; middleware.ts refreshes the session instead.
        }
      },
    },
  });
}
