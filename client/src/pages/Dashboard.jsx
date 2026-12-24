import { useEffect, useState } from 'react';
import { api, can, APPT_STATUS_LABEL } from '../api.js';
import { Badge, ErrorBox, Loading, Empty } from '../ui.jsx';
import { fmtTime, fmtDate, money, age } from '../format.js';

const STATUS_TONE = { scheduled: 'info', checked_in: 'warn', completed: 'success', cancelled: 'muted' };

export default function Dashboard({ user, navigate }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api('/dashboard').then(setData).catch((e) => setError(e.message));
  }, []);

  if (error) return <ErrorBox message={error} />;
  if (!data) return <Loading />;

  const billing = can(user, 'billing:read');
  const billingCards = [
    { label: 'Outstanding balance', value: money(data.outstanding_cents || 0), sub: `${data.unpaid_count || 0} open invoice${data.unpaid_count === 1 ? '' : 's'}`, tone: 'amber' },
    { label: 'Revenue this month', value: money(data.revenue_month_cents || 0), sub: `${data.active_doctors} active doctor${data.active_doctors === 1 ? '' : 's'}`, tone: 'green' },
  ];
  const careCards = [
    { label: 'Completed today', value: data.today_by_status.completed, sub: `${data.appointments_today} appointment${data.appointments_today === 1 ? '' : 's'} booked today`, tone: 'amber' },
    { label: 'Active doctors', value: data.active_doctors, sub: 'available for appointments', tone: 'green' },
  ];
  const cards = [
    { label: 'Total patients', value: data.patients_total, sub: `+${data.patients_new_this_month} this month`, tone: 'teal' },
    { label: 'Appointments today', value: data.appointments_today, sub: `${data.today_by_status.scheduled} scheduled · ${data.today_by_status.checked_in} checked in`, tone: 'blue' },
    ...(billing ? billingCards : careCards),
  ];

  return (
    <div className="stack">
      <div className="quick-actions">
        {can(user, 'patients:write') && (
          <button type="button" className="btn btn-primary" onClick={() => navigate('/patients?new=1')}>+ Register patient</button>
        )}
        {can(user, 'appointments:write') && (
          <button type="button" className="btn btn-outline" onClick={() => navigate('/appointments?new=1')}>+ Book appointment</button>
        )}
        {can(user, 'clinical:write') && (
          <button type="button" className="btn btn-outline" onClick={() => navigate('/clinical?new=1')}>+ Record a visit</button>
        )}
        {can(user, 'billing:write') && (
          <button type="button" className="btn btn-outline" onClick={() => navigate('/billing?new=1')}>+ New invoice</button>
        )}
      </div>

      <div className="stat-grid">
        {cards.map((c) => (
          <div key={c.label} className={`stat-card tone-${c.tone}`}>
            <span className="stat-label">{c.label}</span>
            <strong className="stat-value">{c.value}</strong>
            <span className="stat-sub">{c.sub}</span>
          </div>
        ))}
      </div>

      {data.low_stock_items?.length > 0 && (
        <section className="low-stock-card" role="alert">
          <div className="low-stock-head">
            <h2>Low stock warning</h2>
            <a className="link" href="#/inventory">View inventory →</a>
          </div>
          <ul className="low-stock-list">
            {data.low_stock_items.map((item) => (
              <li key={item.id}>
                <span>
                  <strong>{item.name}</strong>
                  <span className="low-stock-qty">
                    {item.quantity}{item.unit ? ` ${item.unit}` : ''} left · reorder at {item.reorder_level}
                  </span>
                </span>
                <Badge tone={item.quantity === 0 ? 'danger' : 'warn'}>{item.quantity === 0 ? 'Out of stock' : 'Low stock'}</Badge>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="dash-grid">
        <section className="card">
          <div className="card-head">
            <h2>Today&apos;s schedule</h2>
            <span className="muted">{fmtDate(data.today)}</span>
          </div>
          {data.today_schedule.length === 0 ? (
            <Empty>No appointments are booked for today.</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Time</th><th>Patient</th><th>Doctor</th><th>Reason</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {data.today_schedule.map((a) => (
                    <tr key={a.id} className="clickable" onClick={() => navigate(`/patients/${a.patient_id}`)}>
                      <td><strong>{fmtTime(a.scheduled_at)}</strong></td>
                      <td>{a.patient_name}<div className="sub-text">{a.patient_mrn}</div></td>
                      <td>{a.doctor_name}</td>
                      <td>{a.reason || '—'}</td>
                      <td><Badge tone={STATUS_TONE[a.status]}>{APPT_STATUS_LABEL[a.status]}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Recently registered</h2>
            <a className="link" href="#/patients">View all</a>
          </div>
          {data.recent_patients.length === 0 ? (
            <Empty>No patients yet.</Empty>
          ) : (
            <ul className="recent-list">
              {data.recent_patients.map((p) => (
                <li key={p.id}>
                  <a href={`#/patients/${p.id}`} className="recent-item">
                    <span className="avatar avatar-sm">{`${p.first_name[0] || ''}${p.last_name[0] || ''}`.toUpperCase()}</span>
                    <span className="recent-text">
                      <strong>{p.first_name} {p.last_name}</strong>
                      <small>{p.mrn} · {age(p.dob)} · {p.gender || 'Gender not stated'}</small>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
