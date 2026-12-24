// Check the Supabase setup: env values, tables, functions and the super admin account.
// Usage: npm run check-setup
import '../server/env.js';
import { createClient } from '@supabase/supabase-js';

const NIL_UUID = '00000000-0000-0000-0000-000000000000';
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;

if (!url || !key) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.');
  console.error('Copy .env.example to .env and add your Supabase values (Project Settings -> API).');
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
let ok = true;

console.log(`Supabase URL: ${url}`);
console.log('\nTables:');
const tables = ['hospitals', 'users', 'sessions', 'patients', 'appointments', 'visits', 'prescriptions', 'invoices', 'invoice_items', 'payments', 'counters'];
for (const table of tables) {
  const { error } = await supabase.from(table).select('*').limit(1);
  if (error) {
    ok = false;
    console.log(`  MISSING - ${table}: ${error.message}`);
  } else {
    console.log(`  ok - ${table}`);
  }
}

console.log('\nFunctions:');
for (const fn of ['next_mrn', 'next_invoice_no']) {
  const { error } = await supabase.rpc(fn, { p_hospital_id: NIL_UUID });
  // A foreign key error means the function exists and ran. Any other error means it is missing.
  const exists = !error || error.code === '23503' || /foreign key/i.test(error.message);
  if (!exists) {
    ok = false;
    console.log(`  MISSING - ${fn}(): ${error?.message}`);
  } else {
    console.log(`  ok - ${fn}()`);
  }
}

if (ok) {
  const { count: userCount } = await supabase.from('users').select('id', { count: 'exact', head: true });
  const { data: supers } = await supabase.from('users').select('email').eq('role', 'super_admin');
  const { count: hospitalCount } = await supabase.from('hospitals').select('id', { count: 'exact', head: true });
  console.log(`\nAccounts: ${userCount || 0} user(s), ${hospitalCount || 0} hospital(s), ${supers?.length || 0} super admin(s).`);
  if (supers?.length) console.log(`  Super admin: ${supers.map((s) => s.email).join(', ')}`);
  else console.log('  No super admin yet. Run:\n    npm run create-super-admin -- --email you@example.com --password "your-password" --name "Your Name"');
  console.log('\nSetup looks good. Run "npm run build" and "npm start".');
} else {
  console.log('\nSetup is not complete. Run supabase/01_schema.sql and then supabase/02_functions.sql in the Supabase SQL Editor.');
}

process.exit(ok ? 0 : 1);
