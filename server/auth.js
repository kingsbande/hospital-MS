import { supabase } from './supabase.js';

export const SESSION_DAYS = 7;

export const ROLE_PERMS = {
  super_admin: [],
  admin: ['*'],
  doctor: [
    'patients:read', 'patients:write',
    'appointments:read', 'appointments:write',
    'clinical:read', 'clinical:write',
    'billing:read',
    'inventory:read', 'inventory:issue',
    'dashboard:read',
  ],
  nurse: [
    'patients:read', 'patients:write',
    'appointments:read', 'appointments:write',
    'clinical:read', 'clinical:write',
    'inventory:read', 'inventory:issue',
    'dashboard:read',
  ],
  receptionist: [
    'patients:read', 'patients:write',
    'appointments:read', 'appointments:write',
    'billing:read', 'billing:write',
    'dashboard:read',
  ],
};

export function can(user, perm) {
  if (!user) return false;
  const perms = ROLE_PERMS[user.role] || [];
  return perms.includes('*') || perms.includes(perm);
}

export function publicUser(u) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    specialty: u.specialty || null,
    hospital_id: u.hospital_id || null,
    hospital: u.hospital ? { id: u.hospital.id, name: u.hospital.name, code: u.hospital.code } : null,
  };
}

export function getCookie(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

export async function requireAuth(req, res, next) {
  try {
    const token = getCookie(req, 'sid');
    if (!token) return res.status(401).json({ error: 'Not signed in.' });

    const { data: session, error } = await supabase
      .from('sessions')
      .select(
        'token, expires_at, user:users!sessions_user_id_fkey(id, name, email, role, specialty, active, hospital_id, hospital:hospitals!users_hospital_id_fkey(id, name, code, active))'
      )
      .eq('token', token)
      .maybeSingle();

    if (error) {
      console.error('[auth]', error.message);
      return res.status(500).json({ error: 'Database error. Try again.' });
    }
    if (!session) return res.status(401).json({ error: 'Your session has ended. Sign in again.' });

    if (new Date(session.expires_at).getTime() < Date.now()) {
      await supabase.from('sessions').delete().eq('token', token);
      return res.status(401).json({ error: 'Your session has ended. Sign in again.' });
    }

    const u = session.user;
    if (!u || !u.active) return res.status(401).json({ error: 'This account is not active. Contact your administrator.' });

    if (u.role !== 'super_admin') {
      if (!u.hospital_id || !u.hospital) {
        return res.status(401).json({ error: 'This account is not linked to a hospital.' });
      }
      if (!u.hospital.active) {
        return res.status(401).json({ error: `The hospital account for ${u.hospital.name} is not active. Contact the super admin.` });
      }
    }

    req.user = publicUser(u);
    return next();
  } catch (err) {
    return next(err);
  }
}

export function allow(perm) {
  return (req, res, next) => {
    if (can(req.user, perm)) return next();
    return res.status(403).json({ error: 'You do not have permission to do this.' });
  };
}

export function allowAdmin(req, res, next) {
  if (req.user?.role === 'admin') return next();
  return res.status(403).json({ error: 'Only a hospital administrator can do this.' });
}

export function allowSuperAdmin(req, res, next) {
  if (req.user?.role === 'super_admin') return next();
  return res.status(403).json({ error: 'Only the super admin can do this.' });
}
