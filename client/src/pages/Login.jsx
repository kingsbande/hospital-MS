import { useState } from 'react';
import { api } from '../api.js';
import { Field, ErrorBox, ModalActions } from '../ui.jsx';

export default function Login({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const data = await api('/auth/login', { method: 'POST', body: { email, password } });
      onLogin(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-brand">
          <span className="brand-mark brand-mark-lg">+</span>
          <div>
            <h1>CareLine HMS</h1>
            <p>Hospital Management System</p>
          </div>
        </div>
        <form onSubmit={submit}>
          <ErrorBox message={error} />
          <Field label="Email">
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@hospital.com" required autoFocus autoComplete="username" />
          </Field>
          <Field label="Password">
            <div className="pw-wrap">
              <input type={showPw ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
              <button type="button" className="pw-toggle" onClick={() => setShowPw((s) => !s)} aria-label={showPw ? 'Hide password' : 'Show password'}>{showPw ? 'Hide' : 'Show'}</button>
            </div>
          </Field>
          <div className="form-actions">
            <ModalActions onCancel={() => {}} submitLabel="Sign in" busyLabel="Signing in…" busy={busy} />
          </div>
        </form>
        <div className="demo-box">
          <h3>Signing in</h3>
          <p>Hospital staff sign in with the email and password from their hospital administrator.</p>
          <p>The super admin signs in to create hospitals and hospital administrators.</p>
        </div>
      </div>
    </div>
  );
}
