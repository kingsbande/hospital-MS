import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Modal, Field, PageHead, ErrorBox, Loading, Empty, Badge, ModalActions } from '../ui.jsx';
import { fmtDate } from '../format.js';

function HospitalForm({ onClose, onSaved }) {
  const [form, setForm] = useState({
    name: '', code: '', address: '', phone: '', email: '',
    admin_name: '', admin_email: '', admin_password: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    if (form.admin_password.length < 8) return setError('The administrator password must be at least 8 characters.');
    setBusy(true);
    setError('');
    try {
      await api('/hospitals', { method: 'POST', body: form });
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Add hospital" onClose={onClose} wide>
      <form onSubmit={submit}>
        <ErrorBox message={error} />
        <div className="section-title">Hospital details</div>
        <div className="grid grid-2">
          <Field label="Hospital name *"><input value={form.name} onChange={set('name')} required autoFocus placeholder="e.g. Riverside Medical Centre" /></Field>
          <Field label="Hospital code" hint="Leave empty to make one from the name."><input value={form.code} onChange={set('code')} placeholder="e.g. RMC" /></Field>
          <Field label="Phone"><input value={form.phone} onChange={set('phone')} /></Field>
          <Field label="Email"><input type="email" value={form.email} onChange={set('email')} /></Field>
          <Field label="Address" className="span-2"><input value={form.address} onChange={set('address')} /></Field>
        </div>

        <div className="section-title">First hospital administrator</div>
        <p className="muted small-note">This person can sign in right away, add doctors, nurses and receptionists, and run this hospital.</p>
        <div className="grid grid-2">
          <Field label="Full name *"><input value={form.admin_name} onChange={set('admin_name')} required /></Field>
          <Field label="Email *"><input type="email" value={form.admin_email} onChange={set('admin_email')} required /></Field>
          <Field label="Password *" hint="At least 8 characters." className="span-2">
            <input type="password" value={form.admin_password} onChange={set('admin_password')} required minLength={8} autoComplete="new-password" />
          </Field>
        </div>

        <div className="form-actions">
          <ModalActions onCancel={onClose} busy={busy} submitLabel="Create hospital" />
        </div>
      </form>
    </Modal>
  );
}

function AdminForm({ hospital, onClose, onSaved }) {
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    if (form.password.length < 8) return setError('The password must be at least 8 characters.');
    setBusy(true);
    setError('');
    try {
      await api(`/hospitals/${hospital.id}/admins`, { method: 'POST', body: form });
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Add administrator — ${hospital.name}`} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox message={error} />
        <Field label="Full name *"><input value={form.name} onChange={set('name')} required autoFocus /></Field>
        <Field label="Email *"><input type="email" value={form.email} onChange={set('email')} required /></Field>
        <Field label="Password *" hint="At least 8 characters.">
          <input type="password" value={form.password} onChange={set('password')} required minLength={8} autoComplete="new-password" />
        </Field>
        <div className="form-actions">
          <ModalActions onCancel={onClose} busy={busy} submitLabel="Add administrator" />
        </div>
      </form>
    </Modal>
  );
}

export default function Hospitals() {
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [modal, setModal] = useState(null); // null | 'new' | { adminFor: hospital }

  const load = async () => {
    setLoading(true);
    try {
      setList(await api('/hospitals'));
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const toggle = async (h) => {
    if (h.active && !window.confirm(`Deactivate ${h.name}? Staff at this hospital will not be able to sign in.`)) return;
    setBusyId(h.id);
    setActionError('');
    try {
      await api(`/hospitals/${h.id}`, { method: 'PATCH', body: { active: !h.active } });
      await load();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const activeCount = list.filter((h) => h.active).length;
  const staffTotal = list.reduce((sum, h) => sum + h.staff_count, 0);
  const patientTotal = list.reduce((sum, h) => sum + h.patient_count, 0);
  const cards = [
    { label: 'Hospitals', value: list.length, sub: `${activeCount} active`, tone: 'teal' },
    { label: 'Staff accounts', value: staffTotal, sub: 'across all hospitals', tone: 'blue' },
    { label: 'Patients', value: patientTotal, sub: 'across all hospitals', tone: 'green' },
  ];

  return (
    <div className="stack">
      <PageHead title="Hospitals" subtitle="Create hospitals and their first administrator. Each hospital has its own staff, patients and records.">
        <button type="button" className="btn btn-primary" onClick={() => setModal('new')}>+ Add hospital</button>
      </PageHead>

      <ErrorBox message={error} />
      <ErrorBox message={actionError} />

      <div className="stat-grid stat-grid-3">
        {cards.map((c) => (
          <div key={c.label} className={`stat-card tone-${c.tone}`}>
            <span className="stat-label">{c.label}</span>
            <strong className="stat-value">{c.value}</strong>
            <span className="stat-sub">{c.sub}</span>
          </div>
        ))}
      </div>

      <div className="card">
        {loading ? <Loading /> : list.length === 0 ? (
          <Empty>No hospitals yet. Add the first hospital to get started.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Hospital</th><th>Contact</th><th>Administrators</th><th className="num">Staff</th><th className="num">Patients</th><th>Status</th><th>Created</th><th></th></tr>
              </thead>
              <tbody>
                {list.map((h) => (
                  <tr key={h.id}>
                    <td><strong>{h.name}</strong><div className="sub-text">{h.code}</div></td>
                    <td>
                      {h.email || h.phone ? (
                        <>
                          {h.email && <div>{h.email}</div>}
                          {h.phone && <div className="sub-text">{h.phone}</div>}
                        </>
                      ) : '—'}
                    </td>
                    <td>
                      {h.admins.length === 0 ? '—' : h.admins.map((a) => (
                        <div key={a.id} className="admin-line">
                          <span>{a.name}</span>
                          {!a.active && <Badge tone="muted">Inactive</Badge>}
                          <div className="sub-text">{a.email}</div>
                        </div>
                      ))}
                    </td>
                    <td className="num">{h.staff_count}</td>
                    <td className="num">{h.patient_count}</td>
                    <td>{h.active ? <Badge tone="success">Active</Badge> : <Badge tone="muted">Inactive</Badge>}</td>
                    <td>{fmtDate(h.created_at)}</td>
                    <td className="cell-actions">
                      <div className="row-actions">
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setModal({ adminFor: h })}>Add admin</button>
                        <button type="button" className="btn btn-ghost btn-sm" disabled={busyId === h.id} onClick={() => toggle(h)}>
                          {h.active ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modal === 'new' && (
        <HospitalForm onClose={() => setModal(null)} onSaved={() => { setModal(null); load(); }} />
      )}
      {modal?.adminFor && (
        <AdminForm hospital={modal.adminFor} onClose={() => setModal(null)} onSaved={() => { setModal(null); load(); }} />
      )}
    </div>
  );
}
