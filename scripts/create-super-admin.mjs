// Create the super admin account (the owner of the system).
// Usage:
//   npm run create-super-admin -- --email you@example.com --password "your-password" --name "Your Name"
import '../server/env.js';
import { createClient } from '@supabase/supabase-js';
import { hashPassword } from '../server/passwords.js';

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const email = (arg('email') || '').trim().toLowerCase();
const password = arg('password') || '';
const name = (arg('name') || 'Super Admin').trim().slice(0, 120);

const usage = 'Usage: npm run create-super-admin -- --email you@example.com --password "at-least-8-characters" --name "Your Name"';

if (!/^\S+@\S+\.\S+$/.test(email)) {
  console.error(usage);
  process.exit(1);
}
if (password.length < 8) {
  console.error('The password must be at least 8 characters.');
  process.exit(1);
}

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
if (!url || !key) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.');
  console.error('Add them to the .env file in the project root (see .env.example).');
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const { data: existing, error: findError } = await supabase.from('users').select('id, role').eq('email', email).maybeSingle();
if (findError) {
  console.error(`Could not read the users table: ${findError.message}`);
  console.error('Did you run supabase/01_schema.sql and supabase/02_functions.sql in the Supabase SQL Editor?');
  process.exit(1);
}
if (existing) {
  console.error(`An account with the email ${email} already exists (role: ${existing.role}).`);
  console.error('Use another email, or delete that account in Supabase first.');
  process.exit(1);
}

const now = new Date().toISOString();
const { error } = await supabase.from('users').insert({
  name,
  email,
  password_hash: hashPassword(password),
  role: 'super_admin',
  hospital_id: null,
  active: true,
  created_at: now,
  updated_at: now,
});

if (error) {
  console.error(`Could not create the super admin: ${error.message}`);
  process.exit(1);
}

console.log(`Super admin created: ${email}`);
console.log('Next: run "npm run build" and "npm start", sign in, and create your first hospital.');
