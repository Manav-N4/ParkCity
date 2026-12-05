const { createClient } = require('@supabase/supabase-js');

// Service-role client. Server-side only: this key bypasses RLS.
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } }
);

module.exports = supabase;
