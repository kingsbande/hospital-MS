import { useState } from 'react';
import { api, ROLE_LABEL } from '../api.js';
import { PageHead, Field, ErrorBox, SuccessBox } from '../ui.jsx';

function PasswordInput({ value, onChange, autoComplete, minLength, required }) {
  const [show, setShow] = useState(false);
  return (
    <div className="pw-wrap">
      <input
        type={show ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        autoComplete={autoComplete}
        minLength={minLength}
        required={required}
      />
      <button
        type="button"
        className="pw-toggle"
        onClick={() => setShow((s) => !s)}
        aria-label={show ? 'Hide password' : 'Show password'}
      >
        {show ? 'Hide' : 'Show'}
      </button>
    </div>
  );
}

export default function Settings({ user }) {
  const [form, setForm] = useState({ current: '', next: '', confirm: '' });
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => {
    setForm({ ...form, [key]: e.target.value });
    setError('');
    setDone('');
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setDone('');
    if (form.next.length < 8) return setError('The new password must be at least 8 characters.');
    if (form.next !== form.confirm) return setError('The two new passwords do not match.');
    setBusy(true);
    try {
      await api('/auth/password', {
        method: 'POST',
        body: { current_password: form.current, new_password: form.next },
      });
      setForm({ current: '', next: '', confirm: '' });
      setDone('Your password was changed.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const isSuper = user.role === 'super_admin';

  return (
    <div className="stack">
      <PageHead title="Settings" subtitle="Your account details and password." />

      <div className="settings-grid">
        <div className="card">
          <div className="card-head"><h2>Account</h2></div>
          <div className="detail-grid">
            <div>
              <span>Name</span>
              <strong>{user.name}</strong>
            </div>
            <div>
              <span>Email</span>
              <strong>{user.email}</strong>
            </div>
            <div>
              <span>Role</span>
              <strong>{ROLE_LABEL[user.role] || user.role}</strong>
            </div>
            <div>
              <span>{isSuper ? 'Access' : 'Hospital'}</span>
              <strong>{isSuper ? 'All hospitals' : user.hospital?.name || '—'}</strong>
            </div>
          </div>
          <p className="muted small-note settings-note">
            {isSuper
              ? 'This account manages hospitals and their administrators.'
              : 'To change your name, email or role, contact your hospital administrator.'}
          </p>
        </div>

        <div className="card">
          <div className="card-head"><h2>Change password</h2></div>
          <form onSubmit={submit} className="pw-form">
            <ErrorBox message={error} />
            <SuccessBox message={done} />
            <Field label="Current password">
              <PasswordInput value={form.current} onChange={set('current')} autoComplete="current-password" required />
            </Field>
            <Field label="New password" hint="At least 8 characters.">
              <PasswordInput value={form.next} onChange={set('next')} autoComplete="new-password" minLength={8} required />
            </Field>
            <Field label="Repeat new password">
              <PasswordInput value={form.confirm} onChange={set('confirm')} autoComplete="new-password" required />
            </Field>
            <div className="form-actions pw-actions">
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy && <span className="btn-spinner" aria-hidden="true" />}
                {busy ? 'Changing…' : 'Change password'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
