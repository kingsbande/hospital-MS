import { useEffect, useState } from 'react';
import { api, ROLE_LABEL } from '../api.js';
import { PageHead, ErrorBox, Loading, Empty, Badge } from '../ui.jsx';
import { fmtDateTime } from '../format.js';

const CATEGORIES = [
  ['', 'All activity'],
  ['auth', 'Sign in and passwords'],
  ['staff', 'Staff accounts'],
  ['patient', 'Patients'],
  ['appointment', 'Appointments'],
  ['visit', 'Clinical records'],
  ['invoice', 'Billing'],
  ['inventory', 'Inventory'],
  ['hospital', 'Hospital details'],
];

const ACTION_LABEL = {
  'auth.login': 'Signed in',
  'auth.password': 'Password changed',
  'hospital.create': 'Hospital created',
  'hospital.update': 'Hospital updated',
  'hospital.activate': 'Hospital activated',
  'hospital.deactivate': 'Hospital deactivated',
  'hospital.admin.create': 'Administrator added',
  'staff.create': 'Staff added',
  'staff.update': 'Staff updated',
  'patient.create': 'Patient registered',
  'patient.update': 'Patient updated',
  'patient.archive': 'Patient archived',
  'patient.restore': 'Patient restored',
  'appointment.create': 'Appointment booked',
  'appointment.update': 'Appointment updated',
  'appointment.status': 'Appointment status',
  'visit.create': 'Visit recorded',
  'visit.update': 'Visit updated',
  'invoice.create': 'Invoice created',
  'invoice.payment': 'Payment taken',
  'invoice.void': 'Invoice voided',
  'inventory.create': 'Item added',
  'inventory.update': 'Item updated',
  'inventory.delete': 'Item deleted',
  'inventory.issue': 'Stock issued',
};

function monthLabel(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

function ActivityTrail() {
  const [filters, setFilters] = useState({ q: '', category: '' });
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) if (v) qs.set(k, v);
    try {
      setLogs(await api(`/audit-logs?${qs.toString()}`));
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

  return (
    <>
      <ErrorBox message={error} />
      <div className="card">
        <div className="toolbar">
          <input
            className="search"
            type="search"
            placeholder="Search user, activity or details…"
            value={filters.q}
            onChange={(e) => setFilters({ ...filters, q: e.target.value })}
          />
          <select className="filter-input" value={filters.category} onChange={(e) => setFilters({ ...filters, category: e.target.value })} aria-label="Filter by type of activity">
            {CATEGORIES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>

        {loading ? <Loading /> : logs.length === 0 ? (
          <Empty>{filters.q || filters.category ? 'No activity matches these filters.' : 'No activity recorded yet.'}</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>When</th><th>User</th><th>Activity</th><th>Details</th></tr>
              </thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td>{fmtDateTime(l.created_at)}</td>
                    <td>
                      <strong>{l.user_name || 'System'}</strong>
                      <div className="sub-text">{ROLE_LABEL[l.user_role] || l.user_role || ''}</div>
                    </td>
                    <td><Badge tone="neutral">{ACTION_LABEL[l.action] || l.action}</Badge></td>
                    <td>{l.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

function StockUsage() {
  const [months, setMonths] = useState(null);
  const [month, setMonth] = useState('');
  const [issues, setIssues] = useState([]);
  const [issuesLoading, setIssuesLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api('/inventory/usage')
      .then((data) => {
        setMonths(data);
        if (data.length) setMonth(data[0].month);
      })
      .catch((err) => {
        setError(err.message);
        setMonths([]);
      });
  }, []);

  useEffect(() => {
    if (!month) return;
    setIssuesLoading(true);
    api(`/inventory/issues?month=${encodeURIComponent(month)}`)
      .then(setIssues)
      .catch((err) => setError(err.message))
      .finally(() => setIssuesLoading(false));
  }, [month]);

  if (months === null) return <div className="card"><Loading /></div>;

  const current = months.find((m) => m.month === month);

  return (
    <>
      <ErrorBox message={error} />
      {months.length === 0 ? (
        <div className="card">
          <Empty>No stock has been issued yet. Use the Issue button on the Inventory page to record stock given out.</Empty>
        </div>
      ) : (
        <>
          <div className="card">
            <div className="toolbar">
              <label className="check">
                Month
                <select className="filter-input" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Choose a month">
                  {months.map((m) => <option key={m.month} value={m.month}>{monthLabel(m.month)}</option>)}
                </select>
              </label>
              {current && (
                <span className="muted">
                  {current.quantity_total} unit{current.quantity_total === 1 ? '' : 's'} issued in {current.issue_count} issue{current.issue_count === 1 ? '' : 's'}
                </span>
              )}
            </div>
            {current && (
              <div className="usage-grid">
                <div>
                  <div className="section-title">Items used</div>
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>Item</th><th className="num">Issued</th></tr></thead>
                      <tbody>
                        {current.items.map((it) => (
                          <tr key={`${it.name}||${it.unit || ''}`}>
                            <td><strong>{it.name}</strong></td>
                            <td className="num">{it.quantity}{it.unit ? ` ${it.unit}` : ''}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div>
                  <div className="section-title">Issued by</div>
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>Staff member</th><th className="num">Issues</th></tr></thead>
                      <tbody>
                        {current.issuers.map((p) => (
                          <tr key={p.name}>
                            <td><strong>{p.name}</strong></td>
                            <td className="num">{p.count}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-head">
              <h2>Issue records</h2>
              <span className="muted">{month ? monthLabel(month) : ''}</span>
            </div>
            {issuesLoading ? <Loading /> : issues.length === 0 ? <Empty>No issues in this month.</Empty> : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>Date and time</th><th>Item</th><th className="num">Qty</th><th>Issued to</th><th>Issued by</th><th>Notes</th></tr>
                  </thead>
                  <tbody>
                    {issues.map((it) => (
                      <tr key={it.id}>
                        <td>{fmtDateTime(it.issued_at)}</td>
                        <td><strong>{it.item_name}</strong></td>
                        <td className="num">{it.quantity}{it.unit ? ` ${it.unit}` : ''}</td>
                        <td>{it.issued_to}</td>
                        <td>{it.issued_by_name || '—'}</td>
                        <td>{it.notes || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}

export default function Audit() {
  const [tab, setTab] = useState('trail');

  return (
    <div className="stack">
      <PageHead title="Audit trail" subtitle="Track who did what, and see how stock was used and issued each month." />

      <div className="tabs">
        <button type="button" className={`tab ${tab === 'trail' ? 'active' : ''}`} onClick={() => setTab('trail')}>Audit trail</button>
        <button type="button" className={`tab ${tab === 'usage' ? 'active' : ''}`} onClick={() => setTab('usage')}>Monthly stock usage</button>
      </div>

      {tab === 'trail' ? <ActivityTrail /> : <StockUsage />}
    </div>
  );
}
