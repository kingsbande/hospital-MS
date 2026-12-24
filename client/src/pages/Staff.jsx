import { useEffect, useState } from 'react';
import { api, ROLE_LABEL } from '../api.js';
import { Modal, Field, PageHead, ErrorBox, SuccessBox, Loading, Empty, Badge, ModalActions } from '../ui.jsx';
import { fmtDate } from '../format.js';

const ROLES = ['doctor', 'nurse', 'receptionist', 'admin'];

function StaffForm({ member, onClose, onSaved }) {
  const isNew = !member;
  const [form, setForm] = useState({
    name: member?.name || '',
    email: member?.email || '',
    role: member?.role || 'nurse',
    specialty: member?.specialty || '',
    active: member ? !!member.active : true,
    password: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const body = {
      name: form.name,
      email: form.email,
      role: form.role,
      specialty: form.role === 'doctor' ? form.specialty : null,
    };
    if (!isNew) body.active = form.active;
    if (form.password) body.password = form.password;
    try {
      if (isNew) {
        await api('/staff', { method: 'POST', body });
      } else {
        await api(`/staff/${member.id}`, { method: 'PATCH', body });
      }
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={isNew ? 'Add staff account' : `Edit ${member.name}`} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox message={error} />
        <Field label="Full name *"><input value={form.name} onChange={set('name')} required autoFocus /></Field>
        <Field label="Email *"><input type="email" value={form.email} onChange={set('email')} required /></Field>
        <Field label="Role *">
          <select value={form.role} onChange={set('role')}>
            {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select>
        </Field>
        {form.role === 'doctor' && (
          <Field label="Specialty"><input value={form.specialty} onChange={set('specialty')} placeholder="e.g. Pediatrics" /></Field>
        )}
        <Field label={isNew ? 'Password *' : 'New password'} hint={isNew ? 'At least 8 characters.' : 'Leave empty to keep the current password.'}>
          <input type="password" value={form.password} onChange={set('password')} required={isNew} minLength={8} autoComplete="new-password" />
        </Field>
        {!isNew && (
          <label className="check check-block">
            <input type="checkbox" checked={form.active} onChange={set('active')} />
            Account is active (can sign in)
          </label>
        )}
        <div className="form-actions">
          <ModalActions onCancel={onClose} busy={busy} submitLabel={isNew ? 'Create account' : 'Save changes'} />
        </div>
      </form>
    </Modal>
  );
}

function ResetPasswordForm({ member, onClose, onDone }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) return setError('The new password must be at least 8 characters.');
    if (password !== confirm) return setError('The two passwords do not match.');
    setBusy(true);
    try {
      await api(`/staff/${member.id}`, { method: 'PATCH', body: { password } });
      onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Reset password for ${member.name}`} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox message={error} />
        <p className="muted small-note">The staff member will be signed out and must use the new password to sign in.</p>
        <Field label="New password" hint="At least 8 characters.">
          <div className="pw-wrap">
            <input type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" autoFocus />
            <button type="button" className="pw-toggle" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}>{show ? 'Hide' : 'Show'}</button>
          </div>
        </Field>
        <Field label="Repeat new password">
          <input type={show ? 'text' : 'password'} value={confirm} onChange={(e) => setConfirm(e.target.value)} required autoComplete="new-password" />
        </Field>
        <div className="form-actions">
          <ModalActions onCancel={onClose} busy={busy} submitLabel="Reset password" busyLabel="Resetting…" />
        </div>
      </form>
    </Modal>
  );
}

export default function Staff({ user }) {
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(null); // null | 'new' | member
  const [resetting, setResetting] = useState(null); // null | member

  const load = async () => {
    setLoading(true);
    try {
      setList(await api('/staff'));
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  return (
    <div className="stack">
      <PageHead title="Staff accounts" subtitle="Create accounts and control who can sign in.">
        <button type="button" className="btn btn-primary" onClick={() => { setNotice(''); setEditing('new'); }}>+ Add staff</button>
      </PageHead>

      <ErrorBox message={error} />
      <SuccessBox message={notice} />

      <div className="card">
        {loading ? <Loading /> : list.length === 0 ? <Empty>No staff accounts yet.</Empty> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Specialty</th><th>Status</th><th>Created</th><th></th></tr></thead>
              <tbody>
                {list.map((s) => (
                  <tr key={s.id}>
                    <td><strong>{s.name}</strong></td>
                    <td>{s.email}</td>
                    <td><Badge tone="info">{ROLE_LABEL[s.role]}</Badge></td>
                    <td>{s.specialty || '—'}</td>
                    <td>{s.active ? <Badge tone="success">Active</Badge> : <Badge tone="muted">Inactive</Badge>}</td>
                    <td>{fmtDate(s.created_at)}</td>
                    <td className="cell-actions">
                      <div className="row-actions">
                        {s.id === user.id ? (
                          <span className="sub-text self-reset-note">Change your own password in <a className="link" href="#/settings">Settings</a>.</span>
                        ) : (
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setNotice(''); setResetting(s); }}>Reset password</button>
                        )}
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setNotice(''); setEditing(s); }}>Edit</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && (
        <StaffForm
          member={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}
      {resetting && (
        <ResetPasswordForm
          member={resetting}
          onClose={() => setResetting(null)}
          onDone={() => { const name = resetting.name; setResetting(null); setNotice(`Password reset for ${name}. They must sign in with the new password.`); load(); }}
        />
      )}
    </div>
  );
}
