import {createBrowserClient} from '@supabase/ssr';
import {SUPABASE_URL, SUPABASE_KEY} from '@/lib/env';
export function browserDB() {
  return createBrowserClient(SUPABASE_URL, SUPABASE_KEY);
}
