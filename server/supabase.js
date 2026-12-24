import './env.js';
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;

if (!url || !key) {
  console.error('Missing Supabase settings.');
  console.error('Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to the .env file in the project root.');
  console.error('See .env.example for the format.');
  process.exit(1);
}

// The server uses the service_role key. This key bypasses Row Level Security,
// so it must stay on the server and never be sent to the browser.
export const supabase = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});
