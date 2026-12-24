export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = new Error(data?.error || 'The request failed. Try again.');
    err.status = res.status;
    throw err;
  }
  return data;
}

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

export const ROLE_LABEL = {
  super_admin: 'Super admin',
  admin: 'Administrator',
  doctor: 'Doctor',
  nurse: 'Nurse',
  receptionist: 'Receptionist',
};

export const APPT_STATUS_LABEL = {
  scheduled: 'Scheduled',
  checked_in: 'Checked in',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export const INVOICE_STATUS_LABEL = {
  unpaid: 'Unpaid',
  partial: 'Part paid',
  paid: 'Paid',
  void: 'Void',
};

export const PAY_METHODS = [
  ['cash', 'Cash'],
  ['card', 'Card'],
  ['mobile_money', 'Mobile money'],
  ['bank_transfer', 'Bank transfer'],
  ['insurance', 'Insurance'],
];

export const PAY_METHOD_LABEL = Object.fromEntries(PAY_METHODS);
