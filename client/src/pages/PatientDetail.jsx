import { useEffect, useState } from 'react';
import { api, can, APPT_STATUS_LABEL, INVOICE_STATUS_LABEL } from '../api.js';
import { Badge, ErrorBox, Loading, Empty } from '../ui.jsx';
import { age, fmtDate, fmtDateTime, money } from '../format.js';
import { PatientForm } from './Patients.jsx';

const APPT_TONE = { scheduled: 'info', checked_in: 'warn', completed: 'success', cancelled: 'muted' };
const INV_TONE = { unpaid: 'warn', partial: 'warn', paid: 'success', void: 'muted' };

export default function PatientDetail({ id, user, navigate }) {
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('overview');
  const [error, setError] = useState('');
  const [editOpen, setEditOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      setData(await api(`/patients/${id}`));
      setError('');
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => { load(); }, [id]);

  if (error && !data) {
    return (
      <div className="stack">
        <ErrorBox message={error} />
        <a className="btn btn-outline" href="#/patients">← Back to patients</a>
      </div>
    );
  }
  if (!data) return <Loading />;

  const { patient: p, appointments, visits, invoices } = data;
  const canWrite = can(user, 'patients:write');

  const toggleArchive = async () => {
    const msg = p.archived ? 'Restore this patient record?' : 'Archive this patient record? The record is kept but hidden from the patient list.';
    if (!window.confirm(msg)) return;
    setBusy(true);
    try {
      await api(`/patients/${p.id}`, { method: 'PATCH', body: { archived: p.archived ? 0 : 1 } });
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const tabs = [
    ['overview', 'Overview'],
    ['appointments', `Appointments (${appointments.length})`],
    ['visits', `Visits (${visits.length})`],
    ['invoices', `Invoices (${invoices.length})`],
  ];

  return (
    <div className="stack">
      <a className="back-link" href="#/patients">← Back to patients</a>

      <ErrorBox message={error} />

      <div className="card patient-head">
        <div className="patient-id">
          <div className="avatar avatar-lg">{`${p.first_name[0] || ''}${p.last_name[0] || ''}`.toUpperCase()}</div>
          <div>
            <h2>{p.first_name} {p.last_name} {p.archived ? <Badge tone="muted">Archived</Badge> : null}</h2>
            <p className="sub-text">{p.mrn} · {age(p.dob)} · {p.gender || 'Gender not stated'}{p.blood_type ? ` · Blood ${p.blood_type}` : ''}</p>
          </div>
        </div>
        <div className="page-actions">
          {can(user, 'appointments:write') && (
            <button type="button" className="btn btn-outline" onClick={() => navigate(`/appointments?patient=${p.id}&new=1`)}>Book appointment</button>
          )}
          {can(user, 'clinical:write') && !p.archived && (
            <button type="button" className="btn btn-outline" onClick={() => navigate(`/clinical?patient=${p.id}&new=1`)}>Record visit</button>
          )}
          {can(user, 'billing:write') && (
            <button type="button" className="btn btn-outline" onClick={() => navigate(`/billing?patient=${p.id}&new=1`)}>New invoice</button>
          )}
          {canWrite && (
            <button type="button" className="btn btn-primary" onClick={() => setEditOpen(true)}>Edit</button>
          )}
          {canWrite && (
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={toggleArchive}>
              {p.archived ? 'Restore' : 'Archive'}
            </button>
          )}
        </div>
      </div>

      <div className="tabs">
        {tabs.map(([key, label]) => (
          <button key={key} type="button" className={`tab ${tab === key ? 'active' : ''}`} onClick={() => setTab(key)}>{label}</button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="card">
          <div className="detail-grid">
            <div><span>Date of birth</span><strong>{fmtDate(p.dob)}</strong></div>
            <div><span>Phone</span><strong>{p.phone || '—'}</strong></div>
            <div><span>Email</span><strong>{p.email || '—'}</strong></div>
            <div><span>Address</span><strong>{p.address || '—'}</strong></div>
            <div><span>Blood type</span><strong>{p.blood_type || 'Unknown'}</strong></div>
            <div><span>Registered</span><strong>{fmtDateTime(p.created_at)}</strong></div>
            <div><span>Next of kin</span><strong>{p.next_of_kin_name || '—'}</strong></div>
            <div><span>Next of kin phone</span><strong>{p.next_of_kin_phone || '—'}</strong></div>
            <div className="span-2">
              <span>Allergies and alerts</span>
              <strong className={p.allergies ? 'alert-text' : ''}>{p.allergies || 'None recorded'}</strong>
            </div>
          </div>
        </div>
      )}

      {tab === 'appointments' && (
        <div className="card">
          {appointments.length === 0 ? <Empty>No appointments for this patient.</Empty> : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Date and time</th><th>Doctor</th><th>Reason</th><th>Status</th></tr></thead>
                <tbody>
                  {appointments.map((a) => (
                    <tr key={a.id}>
                      <td>{fmtDateTime(a.scheduled_at)}</td>
                      <td>{a.doctor_name}</td>
                      <td>{a.reason || '—'}</td>
                      <td><Badge tone={APPT_TONE[a.status]}>{APPT_STATUS_LABEL[a.status]}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'visits' && (
        <div className="card">
          {visits.length === 0 ? <Empty>No clinical visits recorded for this patient.</Empty> : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Date</th><th>Doctor</th><th>Chief complaint</th><th>Diagnosis</th><th>Prescriptions</th></tr></thead>
                <tbody>
                  {visits.map((v) => (
                    <tr key={v.id}>
                      <td>{fmtDate(v.visit_date)}</td>
                      <td>{v.doctor_name}</td>
                      <td>{v.chief_complaint || '—'}</td>
                      <td>{v.diagnosis || '—'}</td>
                      <td>{v.prescription_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'invoices' && (
        <div className="card">
          {invoices.length === 0 ? <Empty>No invoices for this patient.</Empty> : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Invoice</th><th>Issued</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th></tr></thead>
                <tbody>
                  {invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td><strong>{inv.invoice_no}</strong></td>
                      <td>{fmtDate(inv.issued_at)}</td>
                      <td>{money(inv.total_cents)}</td>
                      <td>{money(inv.paid_cents)}</td>
                      <td>{money(inv.balance_cents)}</td>
                      <td><Badge tone={INV_TONE[inv.status]}>{INVOICE_STATUS_LABEL[inv.status]}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {editOpen && (
        <PatientForm
          patient={p}
          onClose={() => setEditOpen(false)}
          onSaved={() => { setEditOpen(false); load(); }}
        />
      )}
    </div>
  );
}
