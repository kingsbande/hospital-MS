import { useEffect, useState } from 'react';
import { api, can } from '../api.js';
import { Modal, Field, PageHead, ErrorBox, Loading, Empty, ModalActions } from '../ui.jsx';
import { fmtDate, todayInput } from '../format.js';

const VITALS = [
  { key: 'temperature', label: 'Temperature', unit: '°C', step: '0.1' },
  { key: 'bp_systolic', label: 'BP systolic', unit: 'mmHg', step: '1' },
  { key: 'bp_diastolic', label: 'BP diastolic', unit: 'mmHg', step: '1' },
  { key: 'pulse', label: 'Pulse', unit: 'bpm', step: '1' },
  { key: 'resp_rate', label: 'Respiratory rate', unit: '/min', step: '1' },
  { key: 'weight', label: 'Weight', unit: 'kg', step: '0.1' },
  { key: 'height', label: 'Height', unit: 'cm', step: '0.1' },
  { key: 'spo2', label: 'SpO₂', unit: '%', step: '1' },
];

const EMPTY_RX = { medication: '', dosage: '', frequency: '', duration: '', instructions: '' };

function visitToForm(visit, user, defaultPatientId) {
  const form = {
    patient_id: visit?.patient_id ?? defaultPatientId ?? '',
    doctor_id: visit?.doctor_id ?? (user.role === 'doctor' ? user.id : ''),
    visit_date: visit?.visit_date ?? todayInput(),
    chief_complaint: visit?.chief_complaint ?? '',
    diagnosis: visit?.diagnosis ?? '',
    notes: visit?.notes ?? '',
    vitals: {},
    prescriptions: visit
      ? visit.prescriptions.map((r) => ({
          medication: r.medication || '', dosage: r.dosage || '', frequency: r.frequency || '',
          duration: r.duration || '', instructions: r.instructions || '',
        }))
      : [],
  };
  for (const v of VITALS) {
    form.vitals[v.key] = visit && visit[v.key] !== null && visit[v.key] !== undefined ? String(visit[v.key]) : '';
  }
  return form;
}

function VisitForm({ visit, patients, doctors, defaultPatientId, user, onClose, onSaved }) {
  const isEdit = !!visit;
  const [form, setForm] = useState(() => visitToForm(visit, user, defaultPatientId));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const setTop = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const setVital = (k) => (e) => setForm({ ...form, vitals: { ...form.vitals, [k]: e.target.value } });
  const setRx = (i, k) => (e) => setForm({
    ...form,
    prescriptions: form.prescriptions.map((r, idx) => (idx === i ? { ...r, [k]: e.target.value } : r)),
  });
  const addRx = () => setForm({ ...form, prescriptions: [...form.prescriptions, { ...EMPTY_RX }] });
  const removeRx = (i) => setForm({ ...form, prescriptions: form.prescriptions.filter((_, idx) => idx !== i) });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const body = {
      visit_date: form.visit_date,
      chief_complaint: form.chief_complaint,
      diagnosis: form.diagnosis,
      notes: form.notes,
      prescriptions: form.prescriptions.filter((r) => r.medication.trim() !== ''),
      ...form.vitals,
    };
    if (!isEdit) {
      body.patient_id = form.patient_id;
      body.doctor_id = form.doctor_id;
    }
    try {
      if (isEdit) await api(`/visits/${visit.id}`, { method: 'PATCH', body });
      else await api('/visits', { method: 'POST', body });
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={isEdit ? 'Edit visit record' : 'New visit record'} onClose={onClose} wide>
      <form onSubmit={submit}>
        <ErrorBox message={error} />
        <div className="grid grid-2">
          <Field label="Patient *">
            <select value={form.patient_id} onChange={setTop('patient_id')} required disabled={isEdit} autoFocus>
              <option value="">Select a patient…</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>{p.first_name} {p.last_name} ({p.mrn})</option>
              ))}
            </select>
          </Field>
          <Field label="Doctor *">
            <select value={form.doctor_id} onChange={setTop('doctor_id')} required disabled={isEdit}>
              <option value="">Select a doctor…</option>
              {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}{d.specialty ? ` — ${d.specialty}` : ''}</option>)}
            </select>
          </Field>
          <Field label="Visit date *">
            <input type="date" value={form.visit_date} onChange={setTop('visit_date')} required max={todayInput()} />
          </Field>
          <Field label="Chief complaint" className="span-3">
            <input value={form.chief_complaint} onChange={setTop('chief_complaint')} placeholder="What the patient came in for" />
          </Field>
        </div>

        <div className="section-title">Vitals</div>
        <div className="grid grid-4">
          {VITALS.map((v) => (
            <Field key={v.key} label={v.label} hint={v.unit}>
              <input type="number" min="0" step={v.step} value={form.vitals[v.key]} onChange={setVital(v.key)} />
            </Field>
          ))}
        </div>

        <div className="grid grid-2">
          <Field label="Diagnosis">
            <input value={form.diagnosis} onChange={setTop('diagnosis')} placeholder="e.g. Upper respiratory tract infection" />
          </Field>
          <Field label="Clinical notes">
            <textarea rows={2} value={form.notes} onChange={setTop('notes')} placeholder="Advice, follow-up plan, referral…" />
          </Field>
        </div>

        <div className="section-title">Prescriptions</div>
        {form.prescriptions.length === 0 && <p className="muted small-note">No medicines added. Use the button below to add a prescription.</p>}
        {form.prescriptions.length > 0 && (
          <div className="rx-head">
            <span>Medication</span><span>Dosage</span><span>Frequency</span><span>Duration</span><span>Instructions</span><span />
          </div>
        )}
        {form.prescriptions.map((r, i) => (
          <div className="rx-row" key={i}>
            <input placeholder="e.g. Paracetamol" value={r.medication} onChange={setRx(i, 'medication')} aria-label="Medication" />
            <input placeholder="e.g. 500 mg" value={r.dosage} onChange={setRx(i, 'dosage')} aria-label="Dosage" />
            <input placeholder="e.g. 3 times daily" value={r.frequency} onChange={setRx(i, 'frequency')} aria-label="Frequency" />
            <input placeholder="e.g. 3 days" value={r.duration} onChange={setRx(i, 'duration')} aria-label="Duration" />
            <input placeholder="e.g. After meals" value={r.instructions} onChange={setRx(i, 'instructions')} aria-label="Instructions" />
            <button type="button" className="icon-btn" onClick={() => removeRx(i)} aria-label="Remove medicine">×</button>
          </div>
        ))}
        <button type="button" className="btn btn-outline btn-sm" onClick={addRx}>+ Add medicine</button>

        <div className="form-actions">
          <ModalActions onCancel={onClose} busy={busy} submitLabel={isEdit ? 'Save changes' : 'Save visit record'} />
        </div>
      </form>
    </Modal>
  );
}

function VisitView({ visit, canWrite, onEdit, onClose }) {
  return (
    <Modal
      title={`Visit record — ${fmtDate(visit.visit_date)}`}
      onClose={onClose}
      wide
      footer={
        <>
          {canWrite && <button type="button" className="btn btn-primary" onClick={onEdit}>Edit record</button>}
          <button type="button" className="btn btn-ghost" onClick={onClose}>Close</button>
        </>
      }
    >
      <p className="visit-sub">
        <strong>{visit.patient_name}</strong> ({visit.patient_mrn}) · {visit.doctor_name}
        {visit.appointment_id ? ' · linked to an appointment' : ''}
      </p>

      <div className="section-title">Vitals</div>
      <div className="vitals-grid">
        {VITALS.map((v) => (
          <div className="vital" key={v.key}>
            <span>{v.label}</span>
            <strong>{visit[v.key] !== null && visit[v.key] !== undefined ? visit[v.key] : '—'}{visit[v.key] !== null && visit[v.key] !== undefined ? <small>{v.unit}</small> : null}</strong>
          </div>
        ))}
      </div>

      <div className="grid grid-2">
        <div>
          <div className="section-title">Chief complaint</div>
          <div className="note-box">{visit.chief_complaint || '—'}</div>
        </div>
        <div>
          <div className="section-title">Diagnosis</div>
          <div className="note-box">{visit.diagnosis || '—'}</div>
        </div>
      </div>

      {visit.notes && (
        <>
          <div className="section-title">Clinical notes</div>
          <div className="note-box">{visit.notes}</div>
        </>
      )}

      <div className="section-title">Prescriptions</div>
      {visit.prescriptions.length === 0 ? (
        <Empty>No prescriptions on this visit.</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Medication</th><th>Dosage</th><th>Frequency</th><th>Duration</th><th>Instructions</th></tr></thead>
            <tbody>
              {visit.prescriptions.map((r) => (
                <tr key={r.id}>
                  <td><strong>{r.medication}</strong></td>
                  <td>{r.dosage || '—'}</td>
                  <td>{r.frequency || '—'}</td>
                  <td>{r.duration || '—'}</td>
                  <td>{r.instructions || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

export default function Clinical({ user, navigate, params }) {
  const canWrite = can(user, 'clinical:write');
  const [list, setList] = useState([]);
  const [q, setQ] = useState('');
  const [patients, setPatients] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [viewer, setViewer] = useState(null);
  const [form, setForm] = useState(null); // null | { visit, patientId }

  const load = async () => {
    setLoading(true);
    try {
      setList(await api(`/visits?q=${encodeURIComponent(q)}`));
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
  }, [q]);

  useEffect(() => {
    api('/doctors').then(setDoctors).catch((e) => setError(e.message));
    api('/patients').then(setPatients).catch((e) => setError(e.message));
    if (canWrite) {
      const pid = params?.get('patient');
      if (params?.get('new') === '1' || (pid && can(user, 'clinical:write'))) {
        if (params?.get('new') === '1') {
          setForm({ visit: null, patientId: pid || '' });
          navigate('/clinical');
        }
      }
    }
  }, []);

  const openView = async (id) => {
    setActionError('');
    try {
      setViewer(await api(`/visits/${id}`));
    } catch (err) {
      setActionError(err.message);
    }
  };

  return (
    <div className="stack">
      <PageHead title="Clinical records" subtitle="Visits, vitals, diagnoses and prescriptions.">
        {canWrite && (
          <button type="button" className="btn btn-primary" onClick={() => setForm({ visit: null, patientId: '' })}>+ New visit record</button>
        )}
      </PageHead>

      <ErrorBox message={error} />
      <ErrorBox message={actionError} />

      <div className="card">
        <div className="toolbar">
          <input className="search" type="search" placeholder="Search patient, diagnosis or complaint…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>

        {loading ? <Loading /> : list.length === 0 ? (
          <Empty>{q ? 'No visits match your search.' : 'No visit records yet.'}</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Date</th><th>Patient</th><th>Doctor</th><th>Chief complaint</th><th>Diagnosis</th><th></th></tr>
              </thead>
              <tbody>
                {list.map((v) => (
                  <tr key={v.id} className="clickable" onClick={() => openView(v.id)}>
                    <td>{fmtDate(v.visit_date)}</td>
                    <td><strong>{v.patient_name}</strong><div className="sub-text">{v.patient_mrn}</div></td>
                    <td>{v.doctor_name}</td>
                    <td>{v.chief_complaint || '—'}</td>
                    <td>{v.diagnosis || '—'}</td>
                    <td className="cell-actions">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={(e) => { e.stopPropagation(); openView(v.id); }}>View</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {viewer && (
        <VisitView
          visit={viewer}
          canWrite={canWrite}
          onClose={() => setViewer(null)}
          onEdit={() => {
            const v = viewer;
            setViewer(null);
            setForm({ visit: v, patientId: v.patient_id });
          }}
        />
      )}

      {form && (
        <VisitForm
          visit={form.visit}
          patientId={form.patientId}
          defaultPatientId={form.patientId}
          patients={patients}
          doctors={doctors}
          user={user}
          onClose={() => setForm(null)}
          onSaved={() => { setForm(null); load(); }}
        />
      )}
    </div>
  );
}
