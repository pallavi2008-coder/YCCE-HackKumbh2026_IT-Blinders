import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error(
    "Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY environment variables."
  );
}

export const supabase = createClient(supabaseUrl, supabasePublishableKey);

/**
 * Verifies Supabase Auth/API reachability using the configured publishable key.
 * Returns { online: boolean, message: string, url: string, checkedAt: string }.
 */
export async function checkSupabaseHealth() {
  const checkedAt = new Date().toISOString();
  try {
    const { error } = await supabase.auth.getSession();
    if (error) {
      return {
        online: false,
        message: error.message,
        url: supabaseUrl,
        checkedAt,
      };
    }
    return {
      online: true,
      message: "Supabase connected",
      url: supabaseUrl,
      checkedAt,
    };
  } catch (error) {
    return {
      online: false,
      message: error?.message || "Supabase unreachable",
      url: supabaseUrl,
      checkedAt,
    };
  }
}
