import { useEffect, useState } from 'react';
import { api, can, APPT_STATUS_LABEL } from '../api.js';
import { Modal, Field, PageHead, ErrorBox, Loading, Empty, Badge, ModalActions } from '../ui.jsx';
import { fmtDate, fmtTime, todayInput } from '../format.js';

const TONE = { scheduled: 'info', checked_in: 'warn', completed: 'success', cancelled: 'muted' };
const TRANSITIONS = {
  scheduled: ['scheduled', 'checked_in', 'completed', 'cancelled'],
  checked_in: ['checked_in', 'completed', 'cancelled'],
  completed: ['completed'],
  cancelled: ['cancelled'],
};

function AppointmentForm({ appointment, patients, doctors, defaultPatientId, onClose, onSaved }) {
  const isEdit = !!appointment;
  const [form, setForm] = useState(() => ({
    patient_id: appointment?.patient_id ?? defaultPatientId ?? '',
    doctor_id: appointment?.doctor_id ?? '',
    scheduled_at: appointment ? appointment.scheduled_at.slice(0, 16) : '',
    duration_min: appointment?.duration_min ?? 30,
    reason: appointment?.reason || '',
    notes: appointment?.notes || '',
    status: appointment?.status ?? 'scheduled',
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const body = {
      patient_id: form.patient_id,
      doctor_id: form.doctor_id,
      scheduled_at: form.scheduled_at,
      duration_min: Number(form.duration_min),
      reason: form.reason,
      notes: form.notes,
    };
    if (isEdit && form.status !== appointment.status) body.status = form.status;
    try {
      if (isEdit) await api(`/appointments/${appointment.id}`, { method: 'PATCH', body });
      else await api('/appointments', { method: 'POST', body });
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const statusOptions = isEdit ? TRANSITIONS[appointment.status] || [appointment.status] : [];

  return (
    <Modal title={isEdit ? 'Edit appointment' : 'Book appointment'} onClose={onClose} wide>
      <form onSubmit={submit}>
        <ErrorBox message={error} />
        <div className="grid grid-2">
          <Field label="Patient *">
            <select value={form.patient_id} onChange={set('patient_id')} required disabled={isEdit} autoFocus>
              <option value="">Select a patient…</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>{p.first_name} {p.last_name} ({p.mrn})</option>
              ))}
            </select>
          </Field>
          <Field label="Doctor *">
            <select value={form.doctor_id} onChange={set('doctor_id')} required>
              <option value="">Select a doctor…</option>
              {doctors.map((d) => (
                <option key={d.id} value={d.id}>{d.name}{d.specialty ? ` — ${d.specialty}` : ''}</option>
              ))}
            </select>
          </Field>
          <Field label="Date and time *">
            <input type="datetime-local" value={form.scheduled_at} onChange={set('scheduled_at')} required />
          </Field>
          <Field label="Duration (minutes) *">
            <input type="number" min="5" max="480" step="5" value={form.duration_min} onChange={set('duration_min')} required />
          </Field>
          <Field label="Reason for visit" className="span-2">
            <input value={form.reason} onChange={set('reason')} placeholder="e.g. Fever and headache" />
          </Field>
          {isEdit && (
            <Field label="Status">
              <select value={form.status} onChange={set('status')}>
                {statusOptions.map((s) => <option key={s} value={s}>{APPT_STATUS_LABEL[s]}</option>)}
              </select>
            </Field>
          )}
          <Field label="Notes" className={isEdit ? '' : 'span-2'}>
            <textarea rows={2} value={form.notes} onChange={set('notes')} />
          </Field>
        </div>
        <div className="form-actions">
          <ModalActions onCancel={onClose} busy={busy} submitLabel={isEdit ? 'Save changes' : 'Book appointment'} />
        </div>
      </form>
    </Modal>
  );
}

export default function Appointments({ user, navigate, params }) {
  const canWrite = can(user, 'appointments:write');
  const [list, setList] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [patients, setPatients] = useState([]);
  const [filters, setFilters] = useState({ date: '', status: '', doctor_id: '', q: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [modal, setModal] = useState(null); // null | { appointment } | { appointment: null, patientId }

  const setFilter = (k) => (e) => setFilters({ ...filters, [k]: e.target.value });

  const load = async () => {
    setLoading(true);
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) if (v) qs.set(k, v);
    try {
      setList(await api(`/appointments?${qs.toString()}`));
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
  }, [filters]);

  useEffect(() => {
    api('/doctors').then(setDoctors).catch((e) => setError(e.message));
    api('/patients').then(setPatients).catch((e) => setError(e.message));
    if (params?.get('new') === '1' && canWrite) {
      setModal({ appointment: null, patientId: params.get('patient') || '' });
      navigate('/appointments');
    }
  }, []);

  const act = async (appt, status) => {
    if (status === 'cancelled' && !window.confirm('Cancel this appointment?')) return;
    setBusyId(appt.id);
    setActionError('');
    try {
      await api(`/appointments/${appt.id}`, { method: 'PATCH', body: { status } });
      await load();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="stack">
      <PageHead title="Appointments" subtitle="Book visits, check patients in and track each appointment.">
        {canWrite && (
          <button type="button" className="btn btn-primary" onClick={() => setModal({ appointment: null, patientId: '' })}>+ Book appointment</button>
        )}
      </PageHead>

      <ErrorBox message={error} />
      <ErrorBox message={actionError} />

      <div className="card">
        <div className="toolbar">
          <input className="search" type="search" placeholder="Search patient, MRN or doctor…" value={filters.q} onChange={setFilter('q')} />
          <input type="date" className="filter-input" value={filters.date} onChange={setFilter('date')} aria-label="Filter by date" />
          <select className="filter-input" value={filters.status} onChange={setFilter('status')} aria-label="Filter by status">
            <option value="">All statuses</option>
            {Object.entries(APPT_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select className="filter-input" value={filters.doctor_id} onChange={setFilter('doctor_id')} aria-label="Filter by doctor">
            <option value="">All doctors</option>
            {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setFilters({ date: todayInput(), status: '', doctor_id: '', q: '' })}>Today</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFilters({ date: '', status: '', doctor_id: '', q: '' })}>Clear</button>
        </div>

        {loading ? <Loading /> : list.length === 0 ? (
          <Empty>No appointments match these filters.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>When</th><th>Patient</th><th>Doctor</th><th>Reason</th><th>Status</th><th></th></tr>
              </thead>
              <tbody>
                {list.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <strong>{fmtTime(a.scheduled_at)}</strong>
                      <div className="sub-text">{fmtDate(a.scheduled_at)} · {a.duration_min} min</div>
                    </td>
                    <td>
                      <a className="row-link" href={`#/patients/${a.patient_id}`}>{a.patient_name}</a>
                      <div className="sub-text">{a.patient_mrn}</div>
                    </td>
                    <td>{a.doctor_name}</td>
                    <td>{a.reason || '—'}</td>
                    <td><Badge tone={TONE[a.status]}>{APPT_STATUS_LABEL[a.status]}</Badge></td>
                    <td className="cell-actions">
                      {canWrite && (
                        <div className="row-actions">
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setModal({ appointment: a })}>Edit</button>
                          {a.status === 'scheduled' && (
                            <button type="button" className="btn btn-outline btn-sm" disabled={busyId === a.id} onClick={() => act(a, 'checked_in')}>Check in</button>
                          )}
                          {(a.status === 'scheduled' || a.status === 'checked_in') && (
                            <>
                              <button type="button" className="btn btn-outline btn-sm" disabled={busyId === a.id} onClick={() => act(a, 'completed')}>Complete</button>
                              <button type="button" className="btn btn-ghost btn-sm btn-danger-text" disabled={busyId === a.id} onClick={() => act(a, 'cancelled')}>Cancel</button>
                            </>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modal && (
        <AppointmentForm
          appointment={modal.appointment}
          patients={patients}
          doctors={doctors}
          defaultPatientId={modal.patientId}
          onClose={() => setModal(null)}
          onSaved={() => { setModal(null); load(); }}
        />
      )}
    </div>
  );
}
