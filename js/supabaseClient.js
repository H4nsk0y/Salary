import { createClient } from "../vendor/supabase/supabase-js-2.120.0.min.js";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";
import { createSupabaseFetch } from "./networkNotice.js";

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  global: { fetch: createSupabaseFetch(globalThis.fetch?.bind(globalThis)) },
});
