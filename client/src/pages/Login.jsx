import { useState } from 'react';
import { api } from '../api.js';
import { Field, ErrorBox, ModalActions } from '../ui.jsx';

export default function Login({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    const nextEmail = email.trim();
    const nextFieldErrors = {};

    if (!nextEmail) nextFieldErrors.email = 'Enter your email address.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) nextFieldErrors.email = 'Enter a valid email address.';
    if (!password) nextFieldErrors.password = 'Enter your password.';

    setFieldErrors(nextFieldErrors);
    setError('');
    if (Object.keys(nextFieldErrors).length) return;

    setBusy(true);
    try {
      const data = await api('/auth/login', { method: 'POST', body: { email: nextEmail, password } });
      onLogin(data.user);
    } catch (err) {
      const message = err.message || 'Unable to sign in. Try again.';
      if (err.status === 401 && /email/i.test(message)) {
        setFieldErrors({ email: message });
      } else if (err.status === 401 && /password/i.test(message)) {
        setFieldErrors({ password: message });
      } else {
        setError(message);
      }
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
        <form onSubmit={submit} noValidate>
          <ErrorBox message={error} />
          <Field label="Email">
            <input
              type="email"
              value={email}
              onChange={(e) => { setEmail(e.target.value); setFieldErrors((current) => ({ ...current, email: undefined })); }}
              placeholder="you@hospital.com"
              autoFocus
              autoComplete="username"
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? 'login-email-error' : undefined}
            />
            {fieldErrors.email && <span className="field-error" id="login-email-error">{fieldErrors.email}</span>}
          </Field>
          <Field label="Password">
            <div className="pw-wrap">
              <input
                type={showPw ? 'text' : 'password'}
                value={password}
                onChange={(e) => { setPassword(e.target.value); setFieldErrors((current) => ({ ...current, password: undefined })); }}
                autoComplete="current-password"
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={fieldErrors.password ? 'login-password-error' : undefined}
              />
              <button type="button" className="pw-toggle" onClick={() => setShowPw((s) => !s)} aria-label={showPw ? 'Hide password' : 'Show password'}>{showPw ? 'Hide' : 'Show'}</button>
            </div>
            {fieldErrors.password && <span className="field-error" id="login-password-error">{fieldErrors.password}</span>}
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
