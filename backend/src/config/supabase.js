import "dotenv/config";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;

export const hasServiceRoleKey = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);

export const supabase =
  supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

export async function checkSupabaseHealth() {
  if (!supabase) {
    return {
      online: false,
      message: "Missing SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY",
    };
  }

  const { error } = await supabase.from("stations").select("id").limit(1);
  if (error) {
    return { online: false, message: error.message };
  }

  return {
    online: true,
    message: hasServiceRoleKey
      ? "Supabase connected (service role)"
      : "Supabase connected (read-only publishable key)",
  };
}
