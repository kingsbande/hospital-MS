import { useEffect, useState } from 'react';
import { api, can } from '../api.js';
import { Modal, Field, PageHead, ErrorBox, Loading, Empty, Badge, ModalActions } from '../ui.jsx';
import { age, fmtDate } from '../format.js';

const BLOOD_TYPES = ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const EMPTY = {
  first_name: '', last_name: '', dob: '', gender: '', phone: '', email: '',
  address: '', blood_type: '', allergies: '', next_of_kin_name: '', next_of_kin_phone: '',
};

function patientToForm(p) {
  const out = { ...EMPTY };
  if (p) for (const k of Object.keys(EMPTY)) out[k] = p[k] ?? '';
  return out;
}

export function PatientForm({ patient, onClose, onSaved }) {
  const [form, setForm] = useState(() => patientToForm(patient));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const saved = patient
        ? await api(`/patients/${patient.id}`, { method: 'PATCH', body: form })
        : await api('/patients', { method: 'POST', body: form });
      onSaved(saved);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={patient ? 'Edit patient' : 'Register patient'} onClose={onClose} wide>
      <form onSubmit={submit}>
        <ErrorBox message={error} />
        <div className="grid grid-2">
          <Field label="First name *"><input value={form.first_name} onChange={set('first_name')} required autoFocus /></Field>
          <Field label="Last name *"><input value={form.last_name} onChange={set('last_name')} required /></Field>
          <Field label="Date of birth"><input type="date" value={form.dob} onChange={set('dob')} /></Field>
          <Field label="Gender">
            <select value={form.gender} onChange={set('gender')}>
              <option value="">Not stated</option>
              <option>Female</option>
              <option>Male</option>
              <option>Other</option>
            </select>
          </Field>
          <Field label="Phone"><input value={form.phone} onChange={set('phone')} /></Field>
          <Field label="Email"><input type="email" value={form.email} onChange={set('email')} /></Field>
          <Field label="Blood type">
            <select value={form.blood_type} onChange={set('blood_type')}>
              {BLOOD_TYPES.map((b) => <option key={b} value={b}>{b || 'Unknown'}</option>)}
            </select>
          </Field>
          <Field label="Address"><input value={form.address} onChange={set('address')} /></Field>
          <Field label="Allergies and important alerts" className="span-2">
            <textarea rows={2} value={form.allergies} onChange={set('allergies')} />
          </Field>
          <Field label="Next of kin name"><input value={form.next_of_kin_name} onChange={set('next_of_kin_name')} /></Field>
          <Field label="Next of kin phone"><input value={form.next_of_kin_phone} onChange={set('next_of_kin_phone')} /></Field>
        </div>
        <div className="form-actions">
          <ModalActions onCancel={onClose} busy={busy} submitLabel={patient ? 'Save changes' : 'Register patient'} />
        </div>
      </form>
    </Modal>
  );
}

export default function Patients({ user, navigate, params }) {
  const [list, setList] = useState([]);
  const [q, setQ] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null); // null | 'new' | patient
  const canWrite = can(user, 'patients:write');

  const load = async () => {
    setLoading(true);
    try {
      const rows = await api(`/patients?q=${encodeURIComponent(q)}${showArchived ? '&include_archived=1' : ''}`);
      setList(rows);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [q, showArchived]);

  useEffect(() => {
    if (params?.get('new') === '1' && canWrite) {
      setEditing('new');
      navigate('/patients');
    }
  }, []);

  return (
    <div className="stack">
      <PageHead title="Patients" subtitle="Register, find and manage patient records.">
        {canWrite && (
          <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>+ Register patient</button>
        )}
      </PageHead>

      <ErrorBox message={error} />

      <div className="card">
        <div className="toolbar">
          <input
            className="search"
            type="search"
            placeholder="Search by name, MRN, phone or email…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <label className="check">
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
            Show archived
          </label>
        </div>

        {loading ? (
          <Loading />
        ) : list.length === 0 ? (
          <Empty>{q ? 'No patients match your search.' : 'No patients yet. Register the first patient to start.'}</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Patient</th><th>Age / Gender</th><th>Phone</th><th>Blood</th><th>Registered</th><th></th></tr>
              </thead>
              <tbody>
                {list.map((p) => (
                  <tr key={p.id} className="clickable" onClick={() => navigate(`/patients/${p.id}`)}>
                    <td>
                      <strong>{p.first_name} {p.last_name}</strong>
                      {p.archived ? <span className="ml-6"><Badge tone="muted">Archived</Badge></span> : null}
                      <div className="sub-text">{p.mrn}</div>
                    </td>
                    <td>{age(p.dob)} · {p.gender || '—'}</td>
                    <td>{p.phone || '—'}</td>
                    <td>{p.blood_type || '—'}</td>
                    <td>{fmtDate(p.created_at)}</td>
                    <td className="cell-actions">
                      {canWrite && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={(e) => { e.stopPropagation(); setEditing(p); }}
                        >
                          Edit
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && (
        <PatientForm
          patient={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}
    </div>
  );
}
