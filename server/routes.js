import express from 'express';
import { randomBytes } from 'node:crypto';
import { supabase } from './supabase.js';
import { verifyPassword, hashPassword } from './passwords.js';
import { requireAuth, allow, allowAdmin, allowSuperAdmin, can, getCookie, publicUser, SESSION_DAYS } from './auth.js';
import { HttpError, todayStr, addDays } from './util.js';

const router = express.Router();

/* ------------------------------------------------------------------ */
/* Helpers                                                            */
/* ------------------------------------------------------------------ */

const bad = (message) => {
  throw new HttpError(400, message);
};
const nf = (message = 'Not found.') => {
  throw new HttpError(404, message);
};
const conflict = (message) => {
  throw new HttpError(409, message);
};
const S = (v, max = 1000) => (v === null || v === undefined ? '' : String(v).trim().slice(0, max));
const opt = (v, max = 1000) => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim().slice(0, max);
  return s === '' ? null : s;
};
const ROLES = ['admin', 'doctor', 'nurse', 'receptionist'];
const PAY_METHODS = ['cash', 'card', 'mobile_money', 'bank_transfer', 'insurance'];
const EMAIL_RE = /^\S+@\S+\.\S+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const APPT_TIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NIL_UUID = '00000000-0000-0000-0000-000000000000';

// Search text is put inside a PostgREST `or` filter, so remove filter syntax characters.
const cleanSearch = (v) => String(v ?? '').replace(/[%,()*"\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);

function logDbError(where, error) {
  console.error(`[db] ${where}: ${error.message}${error.details ? ` (${error.details})` : ''}`);
}

async function run(query, fallback = 'Database error. Try again.') {
  const { data, error } = await query;
  if (error) {
    logDbError('query', error);
    throw new HttpError(500, fallback);
  }
  return data;
}

async function runCount(query) {
  const { count, error } = await query;
  if (error) {
    logDbError('count', error);
    throw new HttpError(500, 'Database error. Try again.');
  }
  return count || 0;
}

async function single(query, fallback = 'Database error. Try again.') {
  const { data, error } = await query;
  if (error) {
    logDbError('single', error);
    throw new HttpError(500, fallback);
  }
  return data;
}

async function safeMaybe(query) {
  const { data, error } = await query;
  if (error) {
    logDbError('maybe', error);
    throw new HttpError(500, 'Database error. Try again.');
  }
  return data;
}

// Write an audit log entry. A logging problem must never break the main action.
async function audit(req, { actor, hospitalId, action, entityType, entityId, summary, details }) {
  try {
    const who = actor || req.user || {};
    const { error } = await supabase.from('audit_logs').insert({
      hospital_id: hospitalId ?? who.hospital_id ?? null,
      user_id: who.id || null,
      user_name: who.name || null,
      user_role: who.role || null,
      action,
      entity_type: entityType || null,
      entity_id: entityId ? String(entityId) : null,
      summary: String(summary).slice(0, 500),
      details: details ?? null,
      created_at: new Date().toISOString(),
    });
    if (error) logDbError('audit', error);
  } catch (err) {
    console.error('[audit]', err.message);
  }
}

const moneyText = (cents) => `MWK ${(Number(cents || 0) / 100).toFixed(2)}`;

// Supabase returns at most 1,000 rows per request by default.
// This pages through a query (which must have a stable order) until all rows are read.
async function fetchAll(makeQuery, pageSize = 1000) {
  const out = [];
  for (let from = 0; ; from += pageSize) {
    const rows = await run(makeQuery().range(from, from + pageSize - 1));
    out.push(...rows);
    if (rows.length < pageSize) break;
  }
  return out;
}

// The hospital of the signed-in user. Super admin has none.
function hidOf(req) {
  if (!req.user.hospital_id) throw new HttpError(403, 'Only hospital staff can do this.');
  return req.user.hospital_id;
}

// An id from the URL must be a valid UUID before it goes to the database.
function idOf(req, label = 'Record') {
  const id = String(req.params.id || '');
  if (!UUID_RE.test(id)) nf(`${label} not found.`);
  return id;
}

function toDbTimestamp(value) {
  return value.length === 16 ? `${value}:00` : value;
}

/* Create a session and set the cookie. */
async function startSession(res, userId) {
  const token = randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 3600 * 1000).toISOString();
  await supabase.from('sessions').delete().lt('expires_at', new Date().toISOString());
  await run(supabase.from('sessions').insert({ token, user_id: userId, expires_at: expires }), 'Could not start the session. Try again.');
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`);
}

/* ================================================================== */
/* AUTH (public routes first)                                         */
/* ================================================================== */

router.post('/auth/login', async (req, res) => {
  const email = S(req.body?.email, 200).toLowerCase();
  const password = String(req.body?.password ?? '');

  if (!email) bad('Email is required.');
  if (!EMAIL_RE.test(email)) bad('Enter a valid email address.');
  if (!password) bad('Password is required.');

  const { data: user, error } = await supabase
    .from('users')
    .select('*, hospital:hospitals!users_hospital_id_fkey(id, name, code, active)')
    .eq('email', email)
    .maybeSingle();
  if (error) {
    logDbError('login', error);
    throw new HttpError(500, 'Database error. Try again.');
  }
  if (!user) throw new HttpError(401, 'No account was found with that email.');
  if (!verifyPassword(password, user.password_hash)) throw new HttpError(401, 'The password is incorrect.');
  if (!user.active) throw new HttpError(403, 'This account is not active. Contact your administrator.');
  if (user.role !== 'super_admin' && (!user.hospital || !user.hospital.active)) {
    throw new HttpError(403, `The hospital account${user.hospital ? ` for ${user.hospital.name}` : ''} is not active. Contact the super admin.`);
  }

  await startSession(res, user.id);
  await audit(req, {
    actor: user,
    hospitalId: user.role === 'super_admin' ? null : user.hospital_id,
    action: 'auth.login',
    entityType: 'auth',
    entityId: user.id,
    summary: `${user.name} signed in`,
  });
  res.json({
    user: publicUser({
      ...user,
      hospital: user.hospital ? { id: user.hospital.id, name: user.hospital.name, code: user.hospital.code } : null,
    }),
  });
});

// Everything below this line needs a signed-in user.
router.use(requireAuth);

router.post('/auth/logout', async (req, res) => {
  const token = getCookie(req, 'sid');
  if (token) await supabase.from('sessions').delete().eq('token', token);
  res.setHeader('Set-Cookie', 'sid=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
  res.json({ ok: true });
});

router.get('/auth/me', (req, res) => {
  res.json({ user: req.user });
});

router.post('/auth/password', async (req, res) => {
  const current = String(req.body?.current_password ?? '');
  const next = String(req.body?.new_password ?? '');
  if (next.length < 8) bad('The new password must be at least 8 characters.');
  const row = await safeMaybe(supabase.from('users').select('id, password_hash').eq('id', req.user.id).maybeSingle());
  if (!row || !verifyPassword(current, row.password_hash)) bad('The current password is not correct.');
  await run(supabase.from('users').update({ password_hash: hashPassword(next), updated_at: new Date().toISOString() }).eq('id', req.user.id));
  await audit(req, {
    action: 'auth.password',
    entityType: 'auth',
    entityId: req.user.id,
    summary: `${req.user.name} changed their password`,
  });
  res.json({ ok: true });
});

/* ================================================================== */
/* SUPER ADMIN - hospitals                                            */
/* ================================================================== */

function cleanCode(value) {
  return String(value || '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12);
}

async function uniqueHospitalCode(name, requested) {
  if (requested) {
    const code = cleanCode(requested);
    if (code.length < 2) bad('The hospital code must be at least 2 letters or numbers.');
    const existing = await safeMaybe(supabase.from('hospitals').select('id').eq('code', code).maybeSingle());
    if (existing) conflict('A hospital with this code already exists.');
    return code;
  }
  const base = cleanCode(name) || 'HOSP';
  for (let i = 0; i < 25; i += 1) {
    const code = i === 0 ? base : `${base}${i + 1}`;
    const existing = await safeMaybe(supabase.from('hospitals').select('id').eq('code', code).maybeSingle());
    if (!existing) return code;
  }
  return conflict('Could not make a unique hospital code. Enter a code yourself.');
}

router.get('/hospitals', allowSuperAdmin, async (req, res) => {
  const [hospitals, admins] = await Promise.all([
    // Counts are done by the database, so they stay correct above 1,000 rows.
    run(
      supabase
        .from('hospitals')
        .select('*, staff:users!users_hospital_id_fkey(count), patients(count)')
        .order('created_at', { ascending: false })
        .order('id')
    ),
    fetchAll(() =>
      supabase.from('users').select('id, hospital_id, name, email, active').eq('role', 'admin').order('name').order('id')
    ),
  ]);
  const adminsBy = {};
  for (const a of admins) (adminsBy[a.hospital_id] ||= []).push({ id: a.id, name: a.name, email: a.email, active: a.active });
  res.json(
    hospitals.map(({ staff, patients, ...h }) => ({
      ...h,
      staff_count: staff?.[0]?.count ?? 0,
      patient_count: patients?.[0]?.count ?? 0,
      admins: adminsBy[h.id] || [],
    }))
  );
});

router.post('/hospitals', allowSuperAdmin, async (req, res) => {
  const b = req.body || {};
  const name = S(b.name, 120);
  if (!name) bad('Enter the hospital name.');
  const email = opt(b.email, 200);
  if (email && !EMAIL_RE.test(email)) bad('Enter a valid hospital email address.');
  const adminName = S(b.admin_name, 120);
  const adminEmail = S(b.admin_email, 200).toLowerCase();
  const adminPassword = String(b.admin_password ?? '');
  if (!adminName) bad('Enter the name of the first hospital administrator.');
  if (!EMAIL_RE.test(adminEmail)) bad('Enter a valid email address for the hospital administrator.');
  if (adminPassword.length < 8) bad('The administrator password must be at least 8 characters.');

  const code = await uniqueHospitalCode(name, opt(b.code, 12));
  const existing = await safeMaybe(supabase.from('users').select('id').eq('email', adminEmail).maybeSingle());
  if (existing) conflict('An account with this email already exists.');

  const now = new Date().toISOString();
  const hospital = await single(
    supabase
      .from('hospitals')
      .insert({
        name,
        code,
        address: opt(b.address, 300),
        phone: opt(b.phone, 60),
        email: email ? email.toLowerCase() : null,
        active: true,
        created_at: now,
        updated_at: now,
      })
      .select('*')
      .single(),
    'Could not create the hospital. Try again.'
  );

  const { data: adminRow, error: adminError } = await supabase
    .from('users')
    .insert({
      hospital_id: hospital.id,
      name: adminName,
      email: adminEmail,
      password_hash: hashPassword(adminPassword),
      role: 'admin',
      active: true,
      created_at: now,
      updated_at: now,
    })
    .select('id, name, email, active')
    .single();
  if (adminError) {
    logDbError('hospital admin insert', adminError);
    await supabase.from('hospitals').delete().eq('id', hospital.id);
    throw new HttpError(500, 'Could not create the hospital administrator. Try again.');
  }

  await audit(req, {
    hospitalId: hospital.id,
    action: 'hospital.create',
    entityType: 'hospital',
    entityId: hospital.id,
    summary: `Created hospital ${hospital.name} (${hospital.code}) with first administrator ${adminName}`,
  });
  res.status(201).json({ ...hospital, staff_count: 1, patient_count: 0, admins: [adminRow] });
});

router.patch('/hospitals/:id', allowSuperAdmin, async (req, res) => {
  const id = idOf(req, 'Hospital');
  const cur = await safeMaybe(supabase.from('hospitals').select('id').eq('id', id).maybeSingle());
  if (!cur) nf('Hospital not found.');
  const b = req.body || {};
  const data = {};
  if (b.name !== undefined) {
    const name = S(b.name, 120);
    if (!name) bad('The hospital name cannot be empty.');
    data.name = name;
  }
  if (b.address !== undefined) data.address = opt(b.address, 300);
  if (b.phone !== undefined) data.phone = opt(b.phone, 60);
  if (b.email !== undefined) {
    const email = opt(b.email, 200);
    if (email && !EMAIL_RE.test(email)) bad('Enter a valid hospital email address.');
    data.email = email ? email.toLowerCase() : null;
  }
  if (b.active !== undefined) data.active = Boolean(b.active);
  data.updated_at = new Date().toISOString();
  const row = await single(supabase.from('hospitals').update(data).eq('id', id).select('*').single(), 'Could not update the hospital. Try again.');
  let action = 'hospital.update';
  let summary = `Updated details of hospital ${row.name}`;
  if (b.active !== undefined) {
    action = row.active ? 'hospital.activate' : 'hospital.deactivate';
    summary = `${row.active ? 'Activated' : 'Deactivated'} hospital ${row.name}`;
  }
  await audit(req, { hospitalId: id, action, entityType: 'hospital', entityId: id, summary });
  res.json(row);
});

router.post('/hospitals/:id/admins', allowSuperAdmin, async (req, res) => {
  const id = idOf(req, 'Hospital');
  const hospital = await safeMaybe(supabase.from('hospitals').select('id, name').eq('id', id).maybeSingle());
  if (!hospital) nf('Hospital not found.');
  const name = S(req.body?.name, 120);
  const email = S(req.body?.email, 200).toLowerCase();
  const password = String(req.body?.password ?? '');
  if (!name) bad('Enter the administrator name.');
  if (!EMAIL_RE.test(email)) bad('Enter a valid email address.');
  if (password.length < 8) bad('The password must be at least 8 characters.');
  const existing = await safeMaybe(supabase.from('users').select('id').eq('email', email).maybeSingle());
  if (existing) conflict('An account with this email already exists.');
  const now = new Date().toISOString();
  const row = await single(
    supabase
      .from('users')
      .insert({ hospital_id: id, name, email, password_hash: hashPassword(password), role: 'admin', active: true, created_at: now, updated_at: now })
      .select('id, name, email, active')
      .single(),
    'Could not create the administrator. Try again.'
  );
  await audit(req, { hospitalId: id, action: 'hospital.admin.create', entityType: 'staff', entityId: row.id, summary: `Added administrator ${name} (${email}) to ${hospital.name}` });
  res.status(201).json(row);
});

/* ================================================================== */
/* PHASE 1 - staff (inside one hospital)                              */
/* ================================================================== */

router.get('/doctors', async (req, res) => {
  const hid = hidOf(req);
  const rows = await run(
    supabase.from('users').select('id, name, specialty').eq('hospital_id', hid).eq('role', 'doctor').eq('active', true).order('name')
  );
  res.json(rows);
});

router.get('/staff', allowAdmin, async (req, res) => {
  const hid = hidOf(req);
  const rows = await run(
    supabase
      .from('users')
      .select('id, name, email, role, specialty, active, created_at')
      .eq('hospital_id', hid)
      .order('active', { ascending: false })
      .order('name')
  );
  res.json(rows);
});

router.post('/staff', allowAdmin, async (req, res) => {
  const hid = hidOf(req);
  const b = req.body || {};
  const name = S(b.name, 120);
  const email = S(b.email, 200).toLowerCase();
  const password = String(b.password ?? '');
  const role = S(b.role, 20);
  const specialty = opt(b.specialty, 120);
  if (!name) bad('Enter the staff member name.');
  if (!EMAIL_RE.test(email)) bad('Enter a valid email address.');
  if (password.length < 8) bad('The password must be at least 8 characters.');
  if (!ROLES.includes(role)) bad('Choose a valid role.');
  const existing = await safeMaybe(supabase.from('users').select('id').eq('email', email).maybeSingle());
  if (existing) conflict('An account with this email already exists.');
  const now = new Date().toISOString();
  const row = await single(
    supabase
      .from('users')
      .insert({
        hospital_id: hid,
        name,
        email,
        password_hash: hashPassword(password),
        role,
        specialty: role === 'doctor' ? specialty : null,
        active: true,
        created_at: now,
        updated_at: now,
      })
      .select('id, name, email, role, specialty, active, created_at')
      .single(),
    'Could not create the account. Try again.'
  );
  await audit(req, {
    action: 'staff.create',
    entityType: 'staff',
    entityId: row.id,
    summary: `Added ${role} account for ${row.name} (${row.email})`,
  });
  res.status(201).json(row);
});

router.patch('/staff/:id', allowAdmin, async (req, res) => {
  const hid = hidOf(req);
  const id = idOf(req, 'Staff member');
  const user = await safeMaybe(supabase.from('users').select('*').eq('id', id).eq('hospital_id', hid).maybeSingle());
  if (!user) nf('Staff member not found.');

  const b = req.body || {};
  const data = {};
  if (b.name !== undefined) {
    const name = S(b.name, 120);
    if (!name) bad('The name cannot be empty.');
    data.name = name;
  }
  if (b.email !== undefined) {
    const email = S(b.email, 200).toLowerCase();
    if (!EMAIL_RE.test(email)) bad('Enter a valid email address.');
    const other = await safeMaybe(supabase.from('users').select('id').eq('email', email).neq('id', id).maybeSingle());
    if (other) conflict('An account with this email already exists.');
    data.email = email;
  }
  if (b.role !== undefined) {
    if (!ROLES.includes(b.role)) bad('Choose a valid role.');
    data.role = b.role;
  }
  if (b.specialty !== undefined) data.specialty = opt(b.specialty, 120);
  if (b.active !== undefined) data.active = Boolean(b.active);
  if (b.password !== undefined && b.password !== '') {
    const password = String(b.password);
    if (password.length < 8) bad('The password must be at least 8 characters.');
    data.password_hash = hashPassword(password);
  }
  if (id === req.user.id) {
    if (data.active === false) bad('You cannot deactivate your own account.');
    if (data.role && data.role !== 'admin') bad('You cannot remove your own administrator role.');
  }
  const nextRole = data.role ?? user.role;
  if (nextRole !== 'doctor') data.specialty = null;
  if (Object.keys(data).length === 0) {
    const row = await safeMaybe(supabase.from('users').select('id, name, email, role, specialty, active, created_at').eq('id', id).maybeSingle());
    return res.json(row);
  }

  data.updated_at = new Date().toISOString();
  await run(supabase.from('users').update(data).eq('id', id).eq('hospital_id', hid), 'Could not update the account. Try again.');
  if (data.active === false || data.password_hash || data.role) {
    await supabase.from('sessions').delete().eq('user_id', id);
  }
  const row = await safeMaybe(supabase.from('users').select('id, name, email, role, specialty, active, created_at').eq('id', id).maybeSingle());
  const changes = [];
  if (data.name) changes.push('name');
  if (data.email) changes.push('email');
  if (data.role && data.role !== user.role) changes.push(`role changed from ${user.role} to ${data.role}`);
  if (b.specialty !== undefined && nextRole === 'doctor') changes.push('specialty');
  if (data.active !== undefined) changes.push(data.active ? 'account activated' : 'account deactivated');
  if (data.password_hash) changes.push('password reset');
  await audit(req, {
    action: 'staff.update',
    entityType: 'staff',
    entityId: id,
    summary: `Updated staff account ${user.name}${changes.length ? ` (${changes.join(', ')})` : ''}`,
  });
  res.json(row);
});

/* ================================================================== */
/* PHASE 2 - PATIENTS                                                 */
/* ================================================================== */

const PATIENT_FIELDS = [
  'first_name', 'last_name', 'dob', 'gender', 'phone', 'email', 'address',
  'blood_type', 'allergies', 'next_of_kin_name', 'next_of_kin_phone',
];

async function getPatient(hid, id) {
  if (!UUID_RE.test(String(id))) nf('Patient not found.');
  const p = await safeMaybe(supabase.from('patients').select('*').eq('id', id).eq('hospital_id', hid).maybeSingle());
  if (!p) nf('Patient not found.');
  return p;
}

router.get('/patients', allow('patients:read'), async (req, res) => {
  const hid = hidOf(req);
  const q = cleanSearch(req.query.q);
  let query = supabase.from('patients').select('*').eq('hospital_id', hid);
  if (req.query.include_archived !== '1') query = query.eq('archived', false);
  if (q) query = query.or(`full_name.ilike.%${q}%,mrn.ilike.%${q}%,phone.ilike.%${q}%,email.ilike.%${q}%`);
  query = query.order('archived', { ascending: true }).order('created_at', { ascending: false }).limit(300);
  res.json(await run(query));
});

router.post('/patients', allow('patients:write'), async (req, res) => {
  const hid = hidOf(req);
  const b = req.body || {};
  const data = {};
  for (const f of PATIENT_FIELDS) data[f] = opt(b[f], 300);
  data.first_name = S(b.first_name, 100);
  data.last_name = S(b.last_name, 100);
  if (!data.first_name) bad('Enter the first name.');
  if (!data.last_name) bad('Enter the last name.');
  if (data.dob && !DATE_RE.test(data.dob)) bad('The date of birth must use the format YYYY-MM-DD.');
  if (data.email && !EMAIL_RE.test(data.email)) bad('Enter a valid email address.');

  const mrn = await run(
    supabase.rpc('next_mrn', { p_hospital_id: hid }),
    'Could not make the patient number. Did you run supabase/02_functions.sql?'
  );
  const now = new Date().toISOString();
  const row = await single(
    supabase
      .from('patients')
      .insert({ ...data, hospital_id: hid, mrn, archived: false, created_at: now, updated_at: now })
      .select('*')
      .single(),
    'Could not register the patient. Try again.'
  );
  await audit(req, {
    action: 'patient.create',
    entityType: 'patient',
    entityId: row.id,
    summary: `Registered patient ${row.first_name} ${row.last_name} (${row.mrn})`,
  });
  res.status(201).json(row);
});

router.get('/patients/:id', allow('patients:read'), async (req, res) => {
  const hid = hidOf(req);
  const id = idOf(req, 'Patient');
  const patient = await getPatient(hid, id);

  const [appointments, visits, invoices] = await Promise.all([
    run(
      supabase
        .from('appointments')
        .select(APPT_EMBED)
        .eq('hospital_id', hid)
        .eq('patient_id', id)
        .order('scheduled_at', { ascending: false })
        .limit(30)
    ),
    run(
      supabase
        .from('visits')
        .select(VISIT_EMBED)
        .eq('hospital_id', hid)
        .eq('patient_id', id)
        .order('visit_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(30)
    ),
    run(supabase.from('invoices').select('*').eq('hospital_id', hid).eq('patient_id', id).order('created_at', { ascending: false }).limit(30)),
  ]);

  const rxCounts = {};
  const visitIds = visits.map((v) => v.id);
  if (visitIds.length) {
    const rxs = await run(supabase.from('prescriptions').select('visit_id').eq('hospital_id', hid).in('visit_id', visitIds));
    for (const r of rxs) rxCounts[r.visit_id] = (rxCounts[r.visit_id] || 0) + 1;
  }

  const totals = await invoiceTotalsFor(hid, invoices.map((i) => i.id));
  res.json({
    patient,
    appointments: appointments.map(mapAppt),
    visits: visits.map((v) => ({ ...mapVisit(v), prescription_count: rxCounts[v.id] || 0 })),
    invoices: invoices.map((i) => ({ ...i, ...totals[i.id], balance_cents: i.status === 'void' ? 0 : totals[i.id].balance_cents })),
  });
});

router.patch('/patients/:id', allow('patients:write'), async (req, res) => {
  const hid = hidOf(req);
  const id = idOf(req, 'Patient');
  const patient = await getPatient(hid, id);
  const b = req.body || {};
  const data = {};
  for (const f of PATIENT_FIELDS) {
    if (b[f] !== undefined) data[f] = opt(b[f], 300);
  }
  if (b.first_name !== undefined) {
    data.first_name = S(b.first_name, 100);
    if (!data.first_name) bad('The first name cannot be empty.');
  }
  if (b.last_name !== undefined) {
    data.last_name = S(b.last_name, 100);
    if (!data.last_name) bad('The last name cannot be empty.');
  }
  if (data.dob && !DATE_RE.test(data.dob)) bad('The date of birth must use the format YYYY-MM-DD.');
  if (data.email && !EMAIL_RE.test(data.email)) bad('Enter a valid email address.');
  if (b.archived !== undefined) data.archived = Boolean(b.archived);
  data.updated_at = new Date().toISOString();
  const row = await single(
    supabase.from('patients').update(data).eq('id', patient.id).eq('hospital_id', hid).select('*').single(),
    'Could not update the patient. Try again.'
  );
  const name = `${row.first_name} ${row.last_name} (${row.mrn})`;
  let action = 'patient.update';
  let summary = `Updated patient ${name}`;
  if (b.archived !== undefined) {
    action = row.archived ? 'patient.archive' : 'patient.restore';
    summary = `${row.archived ? 'Archived' : 'Restored'} patient ${name}`;
  }
  await audit(req, { action, entityType: 'patient', entityId: row.id, summary });
  res.json(row);
});

/* ================================================================== */
/* PHASE 3 - APPOINTMENTS                                             */
/* ================================================================== */

const APPT_EMBED = '*, patient:patients!appointments_patient_id_fkey(full_name, mrn), doctor:users!appointments_doctor_id_fkey(name)';
const VISIT_EMBED = '*, patient:patients!visits_patient_id_fkey(full_name, mrn), doctor:users!visits_doctor_id_fkey(name)';

function mapAppt(r) {
  return {
    id: r.id,
    hospital_id: r.hospital_id,
    patient_id: r.patient_id,
    doctor_id: r.doctor_id,
    scheduled_at: r.scheduled_at,
    duration_min: r.duration_min,
    reason: r.reason,
    status: r.status,
    notes: r.notes,
    created_by: r.created_by,
    created_at: r.created_at,
    patient_name: r.patient?.full_name || '',
    patient_mrn: r.patient?.mrn || null,
    doctor_name: r.doctor?.name || '',
  };
}

function mapVisit(r) {
  return {
    id: r.id,
    hospital_id: r.hospital_id,
    patient_id: r.patient_id,
    doctor_id: r.doctor_id,
    appointment_id: r.appointment_id,
    visit_date: r.visit_date,
    chief_complaint: r.chief_complaint,
    temperature: r.temperature,
    bp_systolic: r.bp_systolic,
    bp_diastolic: r.bp_diastolic,
    pulse: r.pulse,
    resp_rate: r.resp_rate,
    weight: r.weight,
    height: r.height,
    spo2: r.spo2,
    diagnosis: r.diagnosis,
    notes: r.notes,
    created_at: r.created_at,
    patient_name: r.patient?.full_name || '',
    patient_mrn: r.patient?.mrn || null,
    doctor_name: r.doctor?.name || '',
  };
}

async function getDoctor(hid, id, requireActive = true) {
  if (!UUID_RE.test(String(id))) bad('The selected doctor does not exist.');
  const d = await safeMaybe(supabase.from('users').select('id, name, active, role').eq('id', id).eq('hospital_id', hid).maybeSingle());
  if (!d || d.role !== 'doctor') bad('The selected doctor does not exist.');
  if (requireActive && !d.active) bad('The selected doctor is not active.');
  return d;
}

const ACTIVE_APPT = ['scheduled', 'checked_in'];
const APPT_TRANSITIONS = {
  scheduled: ['scheduled', 'checked_in', 'completed', 'cancelled'],
  checked_in: ['checked_in', 'completed', 'cancelled'],
  completed: ['completed'],
  cancelled: ['cancelled'],
};

async function hasDoctorConflict(hid, doctorId, scheduledAt, duration, excludeId = null) {
  let query = supabase
    .from('appointments')
    .select('id, scheduled_at, duration_min')
    .eq('hospital_id', hid)
    .eq('doctor_id', doctorId)
    .in('status', ACTIVE_APPT);
  if (excludeId) query = query.neq('id', excludeId);
  const rows = await run(query);
  const start = new Date(scheduledAt).getTime();
  const end = start + duration * 60000;
  return rows.some((r) => {
    const s = new Date(r.scheduled_at).getTime();
    return start < s + r.duration_min * 60000 && s < end;
  });
}

router.get('/appointments', allow('appointments:read'), async (req, res) => {
  const hid = hidOf(req);
  let query = supabase.from('appointments').select(APPT_EMBED).eq('hospital_id', hid);
  if (req.query.date) {
    const d = S(req.query.date, 10);
    query = query.gte('scheduled_at', `${d}T00:00:00`).lte('scheduled_at', `${d}T23:59:59`);
  }
  if (req.query.from) query = query.gte('scheduled_at', `${S(req.query.from, 10)}T00:00:00`);
  if (req.query.to) query = query.lte('scheduled_at', `${S(req.query.to, 10)}T23:59:59`);
  if (req.query.doctor_id && UUID_RE.test(String(req.query.doctor_id))) query = query.eq('doctor_id', req.query.doctor_id);
  if (req.query.patient_id && UUID_RE.test(String(req.query.patient_id))) query = query.eq('patient_id', req.query.patient_id);
  if (req.query.status) query = query.eq('status', S(req.query.status, 20));

  const q = cleanSearch(req.query.q);
  if (q) {
    // Cap the id lists so the `in.(...)` filter stays well inside URL length limits.
    const [pts, docs] = await Promise.all([
      run(supabase.from('patients').select('id').eq('hospital_id', hid).or(`full_name.ilike.%${q}%,mrn.ilike.%${q}%`).order('id').limit(60)),
      run(supabase.from('users').select('id').eq('hospital_id', hid).eq('role', 'doctor').ilike('name', `%${q}%`).order('id').limit(60)),
    ]);
    const ids = [...pts.map((p) => p.id), ...docs.map((d) => d.id)];
    if (ids.length === 0) return res.json([]);
    const list = ids.join(',');
    query = query.or(`patient_id.in.(${list}),doctor_id.in.(${list})`);
  }

  query = query.order('scheduled_at', { ascending: true }).limit(400);
  res.json((await run(query)).map(mapAppt));
});

router.post('/appointments', allow('appointments:write'), async (req, res) => {
  const hid = hidOf(req);
  const b = req.body || {};
  const patientId = b.patient_id;
  const doctorId = b.doctor_id;
  const scheduledAt = S(b.scheduled_at, 16);
  const duration = b.duration_min === undefined || b.duration_min === '' || b.duration_min === null ? 30 : Number(b.duration_min);
  if (!patientId) bad('Choose a patient.');
  if (!doctorId) bad('Choose a doctor.');
  if (!APPT_TIME_RE.test(scheduledAt) || Number.isNaN(new Date(scheduledAt).getTime())) bad('Enter a valid date and time.');
  if (!Number.isInteger(duration) || duration < 5 || duration > 480) bad('The duration must be between 5 and 480 minutes.');

  await getPatient(hid, patientId);
  const doctor = await getDoctor(hid, doctorId);
  if (await hasDoctorConflict(hid, doctorId, scheduledAt, duration)) {
    throw new HttpError(409, `${doctor.name} already has an appointment that overlaps this time.`);
  }

  const row = await single(
    supabase
      .from('appointments')
      .insert({
        hospital_id: hid,
        patient_id: patientId,
        doctor_id: doctorId,
        scheduled_at: toDbTimestamp(scheduledAt),
        duration_min: duration,
        reason: opt(b.reason, 300),
        status: 'scheduled',
        notes: opt(b.notes, 1000),
        created_by: req.user.id,
        created_at: new Date().toISOString(),
      })
      .select(APPT_EMBED)
      .single(),
    'Could not book the appointment. Try again.'
  );
  const booked = mapAppt(row);
  await audit(req, {
    action: 'appointment.create',
    entityType: 'appointment',
    entityId: row.id,
    summary: `Booked appointment for ${booked.patient_name} (${booked.patient_mrn}) with ${booked.doctor_name} on ${scheduledAt.replace('T', ' ')}`,
  });
  res.status(201).json(booked);
});

router.patch('/appointments/:id', allow('appointments:write'), async (req, res) => {
  const hid = hidOf(req);
  const id = idOf(req, 'Appointment');
  const cur = await safeMaybe(supabase.from('appointments').select('*').eq('id', id).eq('hospital_id', hid).maybeSingle());
  if (!cur) nf('Appointment not found.');

  const b = req.body || {};
  const data = {};
  if (b.scheduled_at !== undefined) {
    const at = S(b.scheduled_at, 16);
    if (!APPT_TIME_RE.test(at) || Number.isNaN(new Date(at).getTime())) bad('Enter a valid date and time.');
    data.scheduled_at = toDbTimestamp(at);
  }
  if (b.duration_min !== undefined) {
    const d = Number(b.duration_min);
    if (!Number.isInteger(d) || d < 5 || d > 480) bad('The duration must be between 5 and 480 minutes.');
    data.duration_min = d;
  }
  if (b.reason !== undefined) data.reason = opt(b.reason, 300);
  if (b.notes !== undefined) data.notes = opt(b.notes, 1000);
  if (b.doctor_id !== undefined) {
    const doctor = await getDoctor(hid, b.doctor_id);
    data.doctor_id = doctor.id;
  }
  if (b.status !== undefined) {
    const next = S(b.status, 20);
    const allowed = APPT_TRANSITIONS[cur.status] || [];
    if (!allowed.includes(next)) bad(`You cannot change the status from "${cur.status.replace('_', ' ')}" to "${next.replace('_', ' ')}".`);
    data.status = next;
  }

  const nextStatus = data.status ?? cur.status;
  const nextAt = data.scheduled_at ?? cur.scheduled_at;
  const nextDuration = data.duration_min ?? cur.duration_min;
  const nextDoctor = data.doctor_id ?? cur.doctor_id;
  const moved =
    new Date(nextAt).getTime() !== new Date(cur.scheduled_at).getTime() ||
    nextDuration !== cur.duration_min ||
    nextDoctor !== cur.doctor_id;

  if (ACTIVE_APPT.includes(nextStatus) && moved) {
    const doctor = await getDoctor(hid, nextDoctor);
    if (await hasDoctorConflict(hid, nextDoctor, nextAt, nextDuration, id)) {
      throw new HttpError(409, `${doctor.name} already has an appointment that overlaps this time.`);
    }
  }

  if (Object.keys(data).length === 0) {
    const row = await run(supabase.from('appointments').select(APPT_EMBED).eq('id', id).eq('hospital_id', hid).maybeSingle());
    return res.json(mapAppt(row));
  }
  const row = await single(
    supabase.from('appointments').update(data).eq('id', id).eq('hospital_id', hid).select(APPT_EMBED).single(),
    'Could not update the appointment. Try again.'
  );
  const updated = mapAppt(row);
  const statusChanged = data.status !== undefined && data.status !== cur.status;
  await audit(req, {
    action: statusChanged ? 'appointment.status' : 'appointment.update',
    entityType: 'appointment',
    entityId: id,
    summary: statusChanged
      ? `Changed appointment for ${updated.patient_name} (${updated.patient_mrn}) to ${updated.status.replace('_', ' ')}`
      : `Updated appointment for ${updated.patient_name} (${updated.patient_mrn}) with ${updated.doctor_name}`,
  });
  res.json(updated);
});

/* ================================================================== */
/* PHASE 4 - CLINICAL RECORDS                                         */
/* ================================================================== */

const VITALS = {
  temperature: { real: true, label: 'Temperature' },
  bp_systolic: { real: false, label: 'Systolic blood pressure' },
  bp_diastolic: { real: false, label: 'Diastolic blood pressure' },
  pulse: { real: false, label: 'Pulse' },
  resp_rate: { real: false, label: 'Respiratory rate' },
  weight: { real: true, label: 'Weight' },
  height: { real: true, label: 'Height' },
  spo2: { real: false, label: 'Oxygen saturation' },
};
const VITAL_KEYS = Object.keys(VITALS);

function parseVitals(b) {
  const out = {};
  for (const key of VITAL_KEYS) {
    if (b[key] === undefined) continue;
    if (b[key] === null || b[key] === '') {
      out[key] = null;
      continue;
    }
    const n = Number(b[key]);
    if (!Number.isFinite(n) || n < 0) bad(`${VITALS[key].label} must be a number of 0 or more.`);
    out[key] = VITALS[key].real ? n : Math.round(n);
  }
  return out;
}

function parsePrescriptions(list) {
  if (list === undefined) return undefined;
  if (!Array.isArray(list)) bad('The prescriptions must be a list.');
  return list
    .map((r) => ({
      medication: S(r?.medication, 160),
      dosage: opt(r?.dosage, 80),
      frequency: opt(r?.frequency, 80),
      duration: opt(r?.duration, 80),
      instructions: opt(r?.instructions, 300),
    }))
    .filter((r) => r.medication !== '');
}

async function getVisit(hid, id) {
  const row = await safeMaybe(supabase.from('visits').select(VISIT_EMBED).eq('id', id).eq('hospital_id', hid).maybeSingle());
  if (!row) nf('Visit not found.');
  const prescriptions = await run(
    supabase.from('prescriptions').select('*').eq('visit_id', id).eq('hospital_id', hid).order('sort_order', { ascending: true })
  );
  return {
    ...mapVisit(row),
    prescriptions: prescriptions.map((r) => ({
      id: r.id,
      medication: r.medication,
      dosage: r.dosage,
      frequency: r.frequency,
      duration: r.duration,
      instructions: r.instructions,
    })),
  };
}

router.get('/visits', allow('clinical:read'), async (req, res) => {
  const hid = hidOf(req);
  let query = supabase.from('visits').select(VISIT_EMBED).eq('hospital_id', hid);
  if (req.query.patient_id && UUID_RE.test(String(req.query.patient_id))) query = query.eq('patient_id', req.query.patient_id);

  const q = cleanSearch(req.query.q);
  if (q) {
    const pts = await run(supabase.from('patients').select('id').eq('hospital_id', hid).or(`full_name.ilike.%${q}%,mrn.ilike.%${q}%`).order('id').limit(60));
    const parts = [`diagnosis.ilike.%${q}%`, `chief_complaint.ilike.%${q}%`];
    if (pts.length) parts.push(`patient_id.in.(${pts.map((p) => p.id).join(',')})`);
    query = query.or(parts.join(','));
  }

  query = query.order('visit_date', { ascending: false }).order('created_at', { ascending: false }).limit(300);
  res.json((await run(query)).map(mapVisit));
});

router.get('/visits/:id', allow('clinical:read'), async (req, res) => {
  const hid = hidOf(req);
  const id = idOf(req, 'Visit');
  res.json(await getVisit(hid, id));
});

router.post('/visits', allow('clinical:write'), async (req, res) => {
  const hid = hidOf(req);
  const b = req.body || {};
  const patientId = b.patient_id;
  if (!patientId) bad('Choose a patient.');
  await getPatient(hid, patientId);

  const visitDate = b.visit_date ? S(b.visit_date, 10) : todayStr();
  if (!DATE_RE.test(visitDate)) bad('The visit date must use the format YYYY-MM-DD.');

  let appointmentId = b.appointment_id ? String(b.appointment_id) : null;
  let appt = null;
  if (appointmentId) {
    if (!UUID_RE.test(appointmentId)) bad('The linked appointment does not exist.');
    appt = await safeMaybe(supabase.from('appointments').select('*').eq('id', appointmentId).eq('hospital_id', hid).maybeSingle());
    if (!appt) bad('The linked appointment does not exist.');
    if (appt.patient_id !== patientId) bad('The linked appointment belongs to a different patient.');
    if (appt.status === 'cancelled') bad('You cannot add a visit to a cancelled appointment.');
  }

  // A visit linked to an appointment belongs to that appointment's doctor.
  // That doctor may have been deactivated after the booking, so do not require an active doctor there.
  const doctorId = appt ? appt.doctor_id : b.doctor_id ? String(b.doctor_id) : req.user.role === 'doctor' ? req.user.id : '';
  if (!doctorId) bad('Choose the doctor who saw the patient.');
  await getDoctor(hid, doctorId, !appt);

  const vitals = parseVitals(b);
  const prescriptions = parsePrescriptions(b.prescriptions) || [];

  const row = await single(
    supabase
      .from('visits')
      .insert({
        hospital_id: hid,
        patient_id: patientId,
        doctor_id: doctorId,
        appointment_id: appointmentId,
        visit_date: visitDate,
        chief_complaint: opt(b.chief_complaint, 500),
        ...vitals,
        diagnosis: opt(b.diagnosis, 500),
        notes: opt(b.notes, 4000),
        created_at: new Date().toISOString(),
      })
      .select('id')
      .single(),
    'Could not save the visit. Try again.'
  );
  const visitId = row.id;

  if (prescriptions.length) {
    const rxRows = prescriptions.map((r, i) => ({ hospital_id: hid, visit_id: visitId, ...r, sort_order: i }));
    const { error } = await supabase.from('prescriptions').insert(rxRows);
    if (error) {
      logDbError('prescriptions insert', error);
      await supabase.from('visits').delete().eq('id', visitId).eq('hospital_id', hid);
      throw new HttpError(500, 'Could not save the prescriptions. Try again.');
    }
  }
  if (appointmentId) {
    await run(supabase.from('appointments').update({ status: 'completed' }).eq('id', appointmentId).eq('hospital_id', hid));
  }
  const visitOut = await getVisit(hid, visitId);
  await audit(req, {
    action: 'visit.create',
    entityType: 'visit',
    entityId: visitId,
    summary: `Recorded visit for ${visitOut.patient_name} (${visitOut.patient_mrn})${visitOut.diagnosis ? ` — ${visitOut.diagnosis}` : ''}`,
  });
  res.status(201).json(visitOut);
});

router.patch('/visits/:id', allow('clinical:write'), async (req, res) => {
  const hid = hidOf(req);
  const id = idOf(req, 'Visit');
  const cur = await safeMaybe(supabase.from('visits').select('id').eq('id', id).eq('hospital_id', hid).maybeSingle());
  if (!cur) nf('Visit not found.');

  const b = req.body || {};
  const data = {};
  if (b.visit_date !== undefined) {
    const d = S(b.visit_date, 10);
    if (!DATE_RE.test(d)) bad('The visit date must use the format YYYY-MM-DD.');
    data.visit_date = d;
  }
  if (b.chief_complaint !== undefined) data.chief_complaint = opt(b.chief_complaint, 500);
  if (b.diagnosis !== undefined) data.diagnosis = opt(b.diagnosis, 500);
  if (b.notes !== undefined) data.notes = opt(b.notes, 4000);
  Object.assign(data, parseVitals(b));
  const prescriptions = parsePrescriptions(b.prescriptions);

  if (Object.keys(data).length) {
    await run(supabase.from('visits').update(data).eq('id', id).eq('hospital_id', hid), 'Could not update the visit. Try again.');
  }
  if (prescriptions !== undefined) {
    await run(supabase.from('prescriptions').delete().eq('visit_id', id).eq('hospital_id', hid), 'Could not update the prescriptions. Try again.');
    if (prescriptions.length) {
      const rxRows = prescriptions.map((r, i) => ({ hospital_id: hid, visit_id: id, ...r, sort_order: i }));
      await run(supabase.from('prescriptions').insert(rxRows), 'Could not update the prescriptions. Try again.');
    }
  }
  const visitOut = await getVisit(hid, id);
  await audit(req, {
    action: 'visit.update',
    entityType: 'visit',
    entityId: id,
    summary: `Updated visit record for ${visitOut.patient_name} (${visitOut.patient_mrn})`,
  });
  res.json(visitOut);
});

/* ================================================================== */
/* PHASE 5 - BILLING                                                  */
/* ================================================================== */

// Totals for a list of invoices, keyed by invoice id.
// Ids are sent in small batches so the `in.(...)` filter stays inside URL length limits,
// and rows are paged so totals stay correct above 1,000 items or payments.
async function invoiceTotalsFor(hid, ids) {
  const out = {};
  for (const id of ids) out[id] = { total_cents: 0, paid_cents: 0, balance_cents: 0 };
  if (!ids.length) return out;
  const CHUNK = 40;
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    const [items, payments] = await Promise.all([
      fetchAll(() =>
        supabase
          .from('invoice_items')
          .select('id, invoice_id, quantity, unit_price_cents')
          .eq('hospital_id', hid)
          .in('invoice_id', chunk)
          .order('id')
      ),
      fetchAll(() =>
        supabase.from('payments').select('id, invoice_id, amount_cents').eq('hospital_id', hid).in('invoice_id', chunk).order('id')
      ),
    ]);
    for (const it of items) {
      const t = out[it.invoice_id];
      if (t) t.total_cents += Number(it.quantity) * Number(it.unit_price_cents);
    }
    for (const p of payments) {
      const t = out[p.invoice_id];
      if (t) t.paid_cents += Number(p.amount_cents);
    }
  }
  for (const t of Object.values(out)) t.balance_cents = Math.max(0, t.total_cents - t.paid_cents);
  return out;
}

async function getInvoice(hid, id) {
  const inv = await safeMaybe(
    supabase
      .from('invoices')
      .select(
        '*, patient:patients!invoices_patient_id_fkey(full_name, mrn), items:invoice_items(sort_order, description, quantity, unit_price_cents), payments:payments(id, amount_cents, method, reference, paid_at, received_by, receiver:users!payments_received_by_fkey(name))'
      )
      .eq('id', id)
      .eq('hospital_id', hid)
      .maybeSingle()
  );
  if (!inv) nf('Invoice not found.');
  const items = (inv.items || [])
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((it) => ({ description: it.description, quantity: Number(it.quantity), unit_price_cents: Number(it.unit_price_cents) }));
  const payments = (inv.payments || [])
    .slice()
    .sort((a, b) => new Date(a.paid_at).getTime() - new Date(b.paid_at).getTime())
    .map((p) => ({
      id: p.id,
      amount_cents: Number(p.amount_cents),
      method: p.method,
      reference: p.reference,
      paid_at: p.paid_at,
      received_by: p.received_by,
      received_by_name: p.receiver?.name || null,
    }));
  const total_cents = items.reduce((s, it) => s + it.quantity * it.unit_price_cents, 0);
  const paid_cents = payments.reduce((s, p) => s + p.amount_cents, 0);
  return {
    id: inv.id,
    invoice_no: inv.invoice_no,
    patient_id: inv.patient_id,
    status: inv.status,
    issued_at: inv.issued_at,
    due_at: inv.due_at,
    notes: inv.notes,
    created_by: inv.created_by,
    created_at: inv.created_at,
    patient_name: inv.patient?.full_name || '',
    patient_mrn: inv.patient?.mrn || null,
    items,
    payments,
    total_cents,
    paid_cents,
    balance_cents: inv.status === 'void' ? 0 : Math.max(0, total_cents - paid_cents),
  };
}

router.get('/invoices', allow('billing:read'), async (req, res) => {
  const hid = hidOf(req);
  let query = supabase
    .from('invoices')
    .select('*, patient:patients!invoices_patient_id_fkey(full_name, mrn)')
    .eq('hospital_id', hid);
  if (req.query.status) query = query.eq('status', S(req.query.status, 20));
  if (req.query.patient_id && UUID_RE.test(String(req.query.patient_id))) query = query.eq('patient_id', req.query.patient_id);

  const q = cleanSearch(req.query.q);
  if (q) {
    const pts = await run(supabase.from('patients').select('id').eq('hospital_id', hid).or(`full_name.ilike.%${q}%,mrn.ilike.%${q}%`).order('id').limit(60));
    const parts = [`invoice_no.ilike.%${q}%`];
    if (pts.length) parts.push(`patient_id.in.(${pts.map((p) => p.id).join(',')})`);
    query = query.or(parts.join(','));
  }

  query = query.order('created_at', { ascending: false }).limit(300);
  const rows = await run(query);
  const totals = await invoiceTotalsFor(hid, rows.map((r) => r.id));
  res.json(
    rows.map((r) => ({
      id: r.id,
      invoice_no: r.invoice_no,
      patient_id: r.patient_id,
      status: r.status,
      issued_at: r.issued_at,
      due_at: r.due_at,
      notes: r.notes,
      created_at: r.created_at,
      patient_name: r.patient?.full_name || '',
      patient_mrn: r.patient?.mrn || null,
      ...totals[r.id],
      balance_cents: r.status === 'void' ? 0 : totals[r.id].balance_cents,
    }))
  );
});

router.get('/invoices/:id', allow('billing:read'), async (req, res) => {
  const hid = hidOf(req);
  const id = idOf(req, 'Invoice');
  res.json(await getInvoice(hid, id));
});

router.post('/invoices', allow('billing:write'), async (req, res) => {
  const hid = hidOf(req);
  const b = req.body || {};
  const patientId = b.patient_id;
  if (!patientId) bad('Choose a patient.');
  await getPatient(hid, patientId);
  if (!Array.isArray(b.items) || b.items.length === 0) bad('Add at least one invoice line.');
  const items = b.items.map((it) => {
    const description = S(it?.description, 200);
    if (!description) bad('Each invoice line needs a description.');
    const quantity = it.quantity === undefined || it.quantity === '' ? 1 : Number(it.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10000) bad('Each quantity must be a whole number of 1 or more.');
    const price = Number(it.unit_price);
    if (!Number.isFinite(price) || price < 0) bad('Each unit price must be a number of 0 or more.');
    return { description, quantity, unit_price_cents: Math.round(price * 100) };
  });
  let dueAt = b.due_at ? S(b.due_at, 10) : null;
  if (dueAt && !DATE_RE.test(dueAt)) bad('The due date must use the format YYYY-MM-DD.');
  if (!dueAt) dueAt = addDays(todayStr(), 14);

  const totalCents = items.reduce((s, it) => s + it.quantity * it.unit_price_cents, 0);
  const invoiceNo = await run(
    supabase.rpc('next_invoice_no', { p_hospital_id: hid }),
    'Could not make the invoice number. Did you run supabase/02_functions.sql?'
  );
  const now = new Date().toISOString();
  const inv = await single(
    supabase
      .from('invoices')
      .insert({
        hospital_id: hid,
        invoice_no: invoiceNo,
        patient_id: patientId,
        status: totalCents <= 0 ? 'paid' : 'unpaid',
        issued_at: now,
        due_at: dueAt,
        notes: opt(b.notes, 500),
        created_by: req.user.id,
        created_at: now,
      })
      .select('id')
      .single(),
    'Could not create the invoice. Try again.'
  );

  const itemRows = items.map((it, i) => ({ hospital_id: hid, invoice_id: inv.id, ...it, sort_order: i }));
  const { error } = await supabase.from('invoice_items').insert(itemRows);
  if (error) {
    logDbError('invoice items insert', error);
    await supabase.from('invoices').delete().eq('id', inv.id).eq('hospital_id', hid);
    throw new HttpError(500, 'Could not save the invoice lines. Try again.');
  }
  const created = await getInvoice(hid, inv.id);
  await audit(req, {
    action: 'invoice.create',
    entityType: 'invoice',
    entityId: inv.id,
    summary: `Created invoice ${created.invoice_no} for ${created.patient_name} (${created.patient_mrn}) — ${moneyText(created.total_cents)}`,
    details: { invoice_no: created.invoice_no, total_cents: created.total_cents },
  });
  res.status(201).json(created);
});

router.post('/invoices/:id/payments', allow('billing:write'), async (req, res) => {
  const hid = hidOf(req);
  const id = idOf(req, 'Invoice');
  const inv = await safeMaybe(supabase.from('invoices').select('id, status').eq('id', id).eq('hospital_id', hid).maybeSingle());
  if (!inv) nf('Invoice not found.');
  if (inv.status === 'void') bad('You cannot take a payment on a void invoice.');
  const b = req.body || {};
  const amount = Number(b.amount);
  if (!Number.isFinite(amount) || amount <= 0) bad('Enter a payment amount greater than zero.');
  const method = S(b.method, 30);
  if (!PAY_METHODS.includes(method)) bad('Choose a valid payment method.');
  const cents = Math.round(amount * 100);

  const totals = (await invoiceTotalsFor(hid, [id]))[id];
  if (cents > totals.balance_cents) {
    bad(`The payment is more than the balance of ${(totals.balance_cents / 100).toFixed(2)}.`);
  }
  await run(
    supabase.from('payments').insert({
      hospital_id: hid,
      invoice_id: id,
      amount_cents: cents,
      method,
      reference: opt(b.reference, 120),
      paid_at: new Date().toISOString(),
      received_by: req.user.id,
    }),
    'Could not save the payment. Try again.'
  );
  const paid = totals.paid_cents + cents;
  const status = paid >= totals.total_cents ? 'paid' : 'partial';
  await run(supabase.from('invoices').update({ status }).eq('id', id).eq('hospital_id', hid), 'Could not update the invoice. Try again.');
  const updatedInv = await getInvoice(hid, id);
  await audit(req, {
    action: 'invoice.payment',
    entityType: 'invoice',
    entityId: id,
    summary: `Took payment of ${moneyText(cents)} (${method.replace('_', ' ')}) on invoice ${updatedInv.invoice_no} — ${updatedInv.patient_name} (${updatedInv.patient_mrn})`,
    details: { amount_cents: cents, method, reference: opt(b.reference, 120) },
  });
  res.status(201).json(updatedInv);
});

router.post('/invoices/:id/void', allow('billing:write'), async (req, res) => {
  const hid = hidOf(req);
  const id = idOf(req, 'Invoice');
  const inv = await safeMaybe(supabase.from('invoices').select('id, status').eq('id', id).eq('hospital_id', hid).maybeSingle());
  if (!inv) nf('Invoice not found.');
  if (inv.status === 'void') bad('This invoice is already void.');
  const totals = (await invoiceTotalsFor(hid, [id]))[id];
  if (totals.paid_cents > 0) bad('You can void an invoice only before it has payments.');
  await run(supabase.from('invoices').update({ status: 'void' }).eq('id', id).eq('hospital_id', hid), 'Could not void the invoice. Try again.');
  const voided = await getInvoice(hid, id);
  await audit(req, {
    action: 'invoice.void',
    entityType: 'invoice',
    entityId: id,
    summary: `Voided invoice ${voided.invoice_no} — ${voided.patient_name} (${voided.patient_mrn})`,
  });
  res.json(voided);
});

/* ================================================================== */
/* INVENTORY                                                          */
/* ================================================================== */

const INVENTORY_CATEGORIES = ['medicine', 'supply', 'equipment'];

function mapInventoryItem(r) {
  return {
    id: r.id,
    name: r.name,
    category: r.category,
    unit: r.unit,
    quantity: r.quantity,
    reorder_level: r.reorder_level,
    unit_price_cents: Number(r.unit_price_cents),
    notes: r.notes,
    low_stock: r.quantity <= r.reorder_level,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

function mapIssue(r) {
  return {
    id: r.id,
    item_id: r.item_id,
    item_name: r.item_name,
    unit: r.unit,
    quantity: r.quantity,
    issued_to: r.issued_to,
    notes: r.notes,
    issued_by: r.issued_by,
    issued_by_name: r.issued_by_name,
    issued_at: r.issued_at,
  };
}

function inventoryFields(b, partial) {
  const data = {};
  if (!partial || b.name !== undefined) {
    data.name = S(b.name, 160);
    if (!data.name) bad('Enter the item name.');
  }
  if (!partial || b.category !== undefined) {
    const category = S(b.category ?? 'medicine', 20);
    if (!INVENTORY_CATEGORIES.includes(category)) bad('Choose a valid category.');
    data.category = category;
  }
  if (!partial || b.unit !== undefined) data.unit = opt(b.unit, 40);
  if (!partial || b.quantity !== undefined) {
    const quantity = b.quantity === undefined || b.quantity === '' ? 0 : Number(b.quantity);
    if (!Number.isInteger(quantity) || quantity < 0) bad('The quantity in stock must be a whole number of 0 or more.');
    data.quantity = quantity;
  }
  if (!partial || b.reorder_level !== undefined) {
    const level = b.reorder_level === undefined || b.reorder_level === '' ? 0 : Number(b.reorder_level);
    if (!Number.isInteger(level) || level < 0) bad('The reorder level must be a whole number of 0 or more.');
    data.reorder_level = level;
  }
  if (!partial || b.unit_price !== undefined) {
    const price = Number(b.unit_price ?? 0);
    if (!Number.isFinite(price) || price < 0) bad('The unit price must be a number of 0 or more.');
    data.unit_price_cents = Math.round(price * 100);
  }
  if (!partial || b.notes !== undefined) data.notes = opt(b.notes, 1000);
  return data;
}

router.get('/inventory', allow('inventory:read'), async (req, res) => {
  const hid = hidOf(req);
  const q = cleanSearch(req.query.q);
  let query = supabase.from('inventory_items').select('*').eq('hospital_id', hid);
  if (q) query = query.or(`name.ilike.%${q}%,unit.ilike.%${q}%,notes.ilike.%${q}%`);
  if (req.query.category && INVENTORY_CATEGORIES.includes(String(req.query.category))) {
    query = query.eq('category', String(req.query.category));
  }
  query = query.order('name', { ascending: true }).order('id');
  res.json((await run(query)).map(mapInventoryItem));
});

router.post('/inventory', allow('inventory:write'), async (req, res) => {
  const hid = hidOf(req);
  const data = inventoryFields(req.body || {}, false);
  const now = new Date().toISOString();
  const row = await single(
    supabase
      .from('inventory_items')
      .insert({ ...data, hospital_id: hid, created_at: now, updated_at: now })
      .select('*')
      .single(),
    'Could not save the item. Try again.'
  );
  await audit(req, {
    action: 'inventory.create',
    entityType: 'inventory',
    entityId: row.id,
    summary: `Added inventory item ${row.name} (${row.quantity}${row.unit ? ` ${row.unit}` : ''} in stock)`,
  });
  res.status(201).json(mapInventoryItem(row));
});

router.patch('/inventory/:id', allow('inventory:write'), async (req, res) => {
  const hid = hidOf(req);
  const id = idOf(req, 'Item');
  const cur = await safeMaybe(supabase.from('inventory_items').select('id').eq('id', id).eq('hospital_id', hid).maybeSingle());
  if (!cur) nf('Item not found.');
  const data = inventoryFields(req.body || {}, true);
  if (Object.keys(data).length === 0) {
    const row = await safeMaybe(supabase.from('inventory_items').select('*').eq('id', id).eq('hospital_id', hid).maybeSingle());
    return res.json(mapInventoryItem(row));
  }
  data.updated_at = new Date().toISOString();
  const row = await single(
    supabase.from('inventory_items').update(data).eq('id', id).eq('hospital_id', hid).select('*').single(),
    'Could not update the item. Try again.'
  );
  const parts = [];
  if (data.name !== undefined) parts.push('name');
  if (data.category !== undefined) parts.push('category');
  if (data.unit !== undefined) parts.push('unit');
  if (data.quantity !== undefined) parts.push(`stock set to ${row.quantity}${row.unit ? ` ${row.unit}` : ''}`);
  if (data.reorder_level !== undefined) parts.push(`reorder level ${row.reorder_level}`);
  if (data.unit_price_cents !== undefined) parts.push(`unit price ${moneyText(row.unit_price_cents)}`);
  if (data.notes !== undefined) parts.push('notes');
  await audit(req, {
    action: 'inventory.update',
    entityType: 'inventory',
    entityId: id,
    summary: `Updated inventory item ${row.name}${parts.length ? ` (${parts.join(', ')})` : ''}`,
  });
  res.json(mapInventoryItem(row));
});

router.delete('/inventory/:id', allow('inventory:write'), async (req, res) => {
  const hid = hidOf(req);
  const id = idOf(req, 'Item');
  const cur = await safeMaybe(supabase.from('inventory_items').select('id, name').eq('id', id).eq('hospital_id', hid).maybeSingle());
  if (!cur) nf('Item not found.');
  await run(supabase.from('inventory_items').delete().eq('id', id).eq('hospital_id', hid), 'Could not delete the item. Try again.');
  await audit(req, {
    action: 'inventory.delete',
    entityType: 'inventory',
    entityId: id,
    summary: `Deleted inventory item ${cur.name}`,
  });
  res.json({ ok: true });
});

// Give stock out (medicine, supply or equipment). Records who issued it and to whom.
router.post('/inventory/:id/issue', allow('inventory:issue'), async (req, res) => {
  const hid = hidOf(req);
  const id = idOf(req, 'Item');
  const b = req.body || {};
  const quantity = Number(b.quantity);
  if (!Number.isInteger(quantity) || quantity < 1) bad('Enter a quantity of 1 or more.');
  const issuedTo = S(b.issued_to, 200);
  if (!issuedTo) bad('Enter who the item is issued to.');
  const cur = await safeMaybe(supabase.from('inventory_items').select('*').eq('id', id).eq('hospital_id', hid).maybeSingle());
  if (!cur) nf('Item not found.');
  const unitText = cur.unit ? ` ${cur.unit}` : '';
  if (quantity > cur.quantity) bad(`Not enough stock. Only ${cur.quantity}${unitText} in stock.`);
  const now = new Date().toISOString();
  const { data: updated, error: updErr } = await supabase
    .from('inventory_items')
    .update({ quantity: cur.quantity - quantity, updated_at: now })
    .eq('id', id)
    .eq('hospital_id', hid)
    .eq('quantity', cur.quantity)
    .select('*');
  if (updErr) {
    logDbError('inventory issue update', updErr);
    throw new HttpError(500, 'Could not update the stock. Try again.');
  }
  if (!updated || updated.length === 0) throw new HttpError(409, 'The stock changed. Try again.');
  const notes = opt(b.notes, 500);
  const { data: issueRows, error: issueErr } = await supabase
    .from('inventory_issues')
    .insert({
      hospital_id: hid,
      item_id: cur.id,
      item_name: cur.name,
      unit: cur.unit,
      quantity,
      issued_to: issuedTo,
      notes,
      issued_by: req.user.id,
      issued_by_name: req.user.name,
      issued_at: now,
    })
    .select('*');
  if (issueErr) {
    logDbError('inventory issue insert', issueErr);
    await supabase.from('inventory_items').update({ quantity: cur.quantity, updated_at: now }).eq('id', id).eq('hospital_id', hid);
    throw new HttpError(500, 'Could not save the issue record. Try again.');
  }
  await audit(req, {
    action: 'inventory.issue',
    entityType: 'inventory',
    entityId: id,
    summary: `Issued ${quantity}${unitText} of ${cur.name} to ${issuedTo}`,
    details: { item_id: id, item_name: cur.name, quantity, unit: cur.unit, issued_to: issuedTo, notes },
  });
  const issue = issueRows?.[0];
  res.status(201).json({ item: mapInventoryItem(updated[0]), issue: issue ? mapIssue(issue) : null });
});

/* ================================================================== */
/* AUDIT TRAIL AND STOCK USAGE (admin only)                          */
/* ================================================================== */

const AUDIT_CATEGORIES = ['auth', 'hospital', 'staff', 'patient', 'appointment', 'visit', 'invoice', 'inventory'];

router.get('/audit-logs', allowAdmin, async (req, res) => {
  const hid = hidOf(req);
  let query = supabase.from('audit_logs').select('*').eq('hospital_id', hid);
  const category = S(req.query.category, 20);
  if (category && AUDIT_CATEGORIES.includes(category)) query = query.eq('entity_type', category);
  const q = cleanSearch(req.query.q);
  if (q) query = query.or(`summary.ilike.%${q}%,user_name.ilike.%${q}%,action.ilike.%${q}%`);
  query = query.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(300);
  const rows = await run(query);
  res.json(
    rows.map((r) => ({
      id: r.id,
      user_name: r.user_name,
      user_role: r.user_role,
      action: r.action,
      entity_type: r.entity_type,
      entity_id: r.entity_id,
      summary: r.summary,
      details: r.details,
      created_at: r.created_at,
    }))
  );
});

// Monthly summary of stock issued: how much was used, per item and per person.
router.get('/inventory/usage', allowAdmin, async (req, res) => {
  const hid = hidOf(req);
  const issues = await fetchAll(() =>
    supabase
      .from('inventory_issues')
      .select('id, item_name, unit, quantity, issued_by_name, issued_at')
      .eq('hospital_id', hid)
      .order('issued_at', { ascending: false })
      .order('id')
  );
  const months = {};
  for (const it of issues) {
    const key = String(it.issued_at).slice(0, 7);
    const m = (months[key] ||= { month: key, issue_count: 0, quantity_total: 0, items: {}, issuers: {} });
    m.issue_count += 1;
    m.quantity_total += it.quantity;
    const itemKey = `${it.item_name}||${it.unit || ''}`;
    const item = (m.items[itemKey] ||= { name: it.item_name, unit: it.unit || null, quantity: 0 });
    item.quantity += it.quantity;
    const by = it.issued_by_name || 'Unknown';
    m.issuers[by] = (m.issuers[by] || 0) + 1;
  }
  res.json(
    Object.values(months)
      .sort((a, b) => (a.month < b.month ? 1 : -1))
      .map((m) => ({
        month: m.month,
        issue_count: m.issue_count,
        quantity_total: m.quantity_total,
        items: Object.values(m.items).sort((a, b) => b.quantity - a.quantity),
        issuers: Object.entries(m.issuers).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
      }))
  );
});

// Stock issue records for one month.
router.get('/inventory/issues', allowAdmin, async (req, res) => {
  const hid = hidOf(req);
  const month = S(req.query.month, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) bad('Choose a valid month.');
  const [y, mo] = month.split('-').map(Number);
  if (mo < 1 || mo > 12) bad('Choose a valid month.');
  const startIso = new Date(Date.UTC(y, mo - 1, 1)).toISOString();
  const endIso = new Date(Date.UTC(y, mo, 1)).toISOString();
  const rows = await run(
    supabase
      .from('inventory_issues')
      .select('*')
      .eq('hospital_id', hid)
      .gte('issued_at', startIso)
      .lt('issued_at', endIso)
      .order('issued_at', { ascending: false })
      .order('id')
      .limit(500)
  );
  res.json(rows.map(mapIssue));
});

/* ================================================================== */
/* PHASE 6 - DASHBOARD                                                */
/* ================================================================== */

router.get('/dashboard', allow('dashboard:read'), async (req, res) => {
  const hid = hidOf(req);
  const today = todayStr();
  const [y, m] = today.split('-').map(Number);
  const monthStartIso = new Date(y, m - 1, 1).toISOString();
  const nextMonthIso = new Date(y, m, 1).toISOString();

  const [patientsTotal, patientsNewMonth, activeDoctors, todaySchedule, recentPatients] = await Promise.all([
    runCount(supabase.from('patients').select('id', { count: 'exact', head: true }).eq('hospital_id', hid).eq('archived', false)),
    runCount(
      supabase.from('patients').select('id', { count: 'exact', head: true }).eq('hospital_id', hid).eq('archived', false).gte('created_at', monthStartIso)
    ),
    runCount(supabase.from('users').select('id', { count: 'exact', head: true }).eq('hospital_id', hid).eq('role', 'doctor').eq('active', true)),
    run(
      supabase
        .from('appointments')
        .select(APPT_EMBED)
        .eq('hospital_id', hid)
        .gte('scheduled_at', `${today}T00:00:00`)
        .lte('scheduled_at', `${today}T23:59:59`)
        .order('scheduled_at', { ascending: true })
    ),
    run(
      supabase
        .from('patients')
        .select('id, mrn, first_name, last_name, dob, gender, phone, created_at')
        .eq('hospital_id', hid)
        .eq('archived', false)
        .order('created_at', { ascending: false })
        .limit(5)
    ),
  ]);

  const todayMapped = todaySchedule.map(mapAppt);
  const todayByStatus = { scheduled: 0, checked_in: 0, completed: 0, cancelled: 0 };
  for (const a of todayMapped) todayByStatus[a.status] = (todayByStatus[a.status] || 0) + 1;

  // Stock warnings go only to roles that can open Inventory.
  let lowStockItems = null;
  if (can(req.user, 'inventory:read')) {
    const items = await fetchAll(() =>
      supabase
        .from('inventory_items')
        .select('id, name, category, unit, quantity, reorder_level')
        .eq('hospital_id', hid)
        .order('name')
        .order('id')
    );
    lowStockItems = items
      .filter((i) => i.quantity <= i.reorder_level)
      .map((i) => ({ id: i.id, name: i.name, category: i.category, unit: i.unit, quantity: i.quantity, reorder_level: i.reorder_level }));
  }

  // Billing numbers go only to roles that can open Billing.
  let outstandingCents = null;
  let unpaidCount = null;
  let revenueMonthCents = null;
  if (can(req.user, 'billing:read')) {
    const unpaid = await fetchAll(() =>
      supabase.from('invoices').select('id').eq('hospital_id', hid).in('status', ['unpaid', 'partial']).order('id')
    );
    const totals = await invoiceTotalsFor(hid, unpaid.map((i) => i.id));
    outstandingCents = unpaid.reduce((sum, i) => sum + totals[i.id].balance_cents, 0);
    unpaidCount = unpaid.length;
    const pays = await fetchAll(() =>
      supabase
        .from('payments')
        .select('id, amount_cents')
        .eq('hospital_id', hid)
        .gte('paid_at', monthStartIso)
        .lt('paid_at', nextMonthIso)
        .order('id')
    );
    revenueMonthCents = pays.reduce((sum, p) => sum + Number(p.amount_cents), 0);
  }

  res.json({
    today,
    patients_total: patientsTotal,
    patients_new_this_month: patientsNewMonth,
    active_doctors: activeDoctors,
    appointments_today: todayMapped.length,
    today_by_status: todayByStatus,
    today_schedule: todayMapped,
    outstanding_cents: outstandingCents,
    unpaid_count: unpaidCount,
    revenue_month_cents: revenueMonthCents,
    low_stock_items: lowStockItems,
    recent_patients: recentPatients,
  });
});

router.use((req, res) => {
  res.status(404).json({ error: 'Not found.' });
});

export default router;

// Exported for the setup check script.
export { NIL_UUID };
