import { useEffect, useState } from 'react';
import { api, can, INVOICE_STATUS_LABEL, PAY_METHODS, PAY_METHOD_LABEL } from '../api.js';
import { Modal, Field, PageHead, ErrorBox, Loading, Empty, Badge, ModalActions, SuccessBox } from '../ui.jsx';
import { fmtDate, fmtDateTime, money, todayInput } from '../format.js';

const TONE = { unpaid: 'warn', partial: 'warn', paid: 'success', void: 'muted' };

function InvoiceForm({ patients, defaultPatientId, onClose, onSaved }) {
  const [form, setForm] = useState({
    patient_id: defaultPatientId || '',
    due_at: '',
    notes: '',
    items: [{ description: 'Consultation', quantity: 1, unit_price: '' }],
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const setTop = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const setItem = (i, k) => (e) => setForm({
    ...form,
    items: form.items.map((it, idx) => (idx === i ? { ...it, [k]: e.target.value } : it)),
  });
  const addItem = () => setForm({ ...form, items: [...form.items, { description: '', quantity: 1, unit_price: '' }] });
  const removeItem = (i) => setForm({ ...form, items: form.items.filter((_, idx) => idx !== i) });

  const total = form.items.reduce((sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.unit_price) || 0), 0);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/invoices', {
        method: 'POST',
        body: {
          patient_id: form.patient_id,
          due_at: form.due_at || null,
          notes: form.notes,
          items: form.items.map((it) => ({
            description: it.description,
            quantity: Number(it.quantity) || 1,
            unit_price: Number(it.unit_price) || 0,
          })),
        },
      });
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="New invoice" onClose={onClose} wide>
      <form onSubmit={submit}>
        <ErrorBox message={error} />
        <div className="grid grid-2">
          <Field label="Patient *">
            <select value={form.patient_id} onChange={setTop('patient_id')} required autoFocus>
              <option value="">Select a patient…</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>{p.first_name} {p.last_name} ({p.mrn})</option>
              ))}
            </select>
          </Field>
          <Field label="Due date" hint="Leave empty for 14 days from today.">
            <input type="date" value={form.due_at} min={todayInput()} onChange={setTop('due_at')} />
          </Field>
        </div>

        <div className="section-title">Invoice lines</div>
        <div className="invoice-items invoice-items-head">
          <span>Description</span><span>Qty</span><span>Unit price</span><span />
        </div>
        {form.items.map((it, i) => (
          <div className="invoice-items" key={i}>
            <input placeholder="e.g. Consultation - General Medicine" value={it.description} onChange={setItem(i, 'description')} aria-label="Description" />
            <input type="number" min="1" step="1" value={it.quantity} onChange={setItem(i, 'quantity')} aria-label="Quantity" />
            <input type="number" min="0" step="0.01" placeholder="0.00" value={it.unit_price} onChange={setItem(i, 'unit_price')} aria-label="Unit price" />
            <button type="button" className="icon-btn" onClick={() => removeItem(i)} disabled={form.items.length === 1} aria-label="Remove line">×</button>
          </div>
        ))}
        <div className="invoice-foot">
          <button type="button" className="btn btn-outline btn-sm" onClick={addItem}>+ Add line</button>
          <span className="invoice-total">Total: <strong>{money(Math.round(total * 100))}</strong></span>
        </div>

        <Field label="Notes">
          <textarea rows={2} value={form.notes} onChange={setTop('notes')} />
        </Field>

        <div className="form-actions">
          <ModalActions onCancel={onClose} busy={busy} submitLabel="Create invoice" />
        </div>
      </form>
    </Modal>
  );
}

function InvoiceView({ invoiceId, canWrite, onChanged, onClose }) {
  const [inv, setInv] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [pay, setPay] = useState({ amount: '', method: 'cash', reference: '' });

  const load = async () => {
    try {
      const data = await api(`/invoices/${invoiceId}`);
      setInv(data);
      setPay((p) => ({ ...p, amount: (data.balance_cents / 100).toFixed(2) }));
      setError('');
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => { load(); }, [invoiceId]);

  const recordPayment = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api(`/invoices/${invoiceId}/payments`, {
        method: 'POST',
        body: { amount: Number(pay.amount), method: pay.method, reference: pay.reference },
      });
      await load();
      setPay((p) => ({ ...p, reference: '' }));
      setMessage('Payment recorded.');
      onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const voidInvoice = async () => {
    if (!window.confirm('Void this invoice? This cannot be undone.')) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api(`/invoices/${invoiceId}/void`, { method: 'POST' });
      await load();
      setMessage('Invoice voided.');
      onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={inv ? `Invoice ${inv.invoice_no}` : 'Invoice'}
      onClose={onClose}
      wide
      footer={<button type="button" className="btn btn-ghost" onClick={onClose}>Close</button>}
    >
      <ErrorBox message={error} />
      <SuccessBox message={message} />
      {!inv ? <Loading /> : (
        <>
          <div className="detail-grid">
            <div><span>Patient</span><strong>{inv.patient_name} ({inv.patient_mrn})</strong></div>
            <div><span>Status</span><strong><Badge tone={TONE[inv.status]}>{INVOICE_STATUS_LABEL[inv.status]}</Badge></strong></div>
            <div><span>Issued</span><strong>{fmtDateTime(inv.issued_at)}</strong></div>
            <div><span>Due date</span><strong>{fmtDate(inv.due_at)}</strong></div>
          </div>
          {inv.notes && <p className="note-box mt-10">{inv.notes}</p>}

          <div className="section-title">Lines</div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Description</th><th className="num">Qty</th><th className="num">Unit price</th><th className="num">Amount</th></tr></thead>
              <tbody>
                {inv.items.map((it) => (
                  <tr key={it.id}>
                    <td>{it.description}</td>
                    <td className="num">{it.quantity}</td>
                    <td className="num">{money(it.unit_price_cents)}</td>
                    <td className="num">{money(it.unit_price_cents * it.quantity)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="totals-box">
            <div className="totals-row"><span>Total</span><span>{money(inv.total_cents)}</span></div>
            <div className="totals-row"><span>Paid</span><span>{money(inv.paid_cents)}</span></div>
            <div className="totals-row total"><span>Balance</span><span>{money(inv.balance_cents)}</span></div>
          </div>

          <div className="section-title">Payments</div>
          {inv.payments.length === 0 ? (
            <Empty>No payments recorded.</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Date</th><th>Method</th><th>Reference</th><th>Received by</th><th className="num">Amount</th></tr></thead>
                <tbody>
                  {inv.payments.map((p) => (
                    <tr key={p.id}>
                      <td>{fmtDateTime(p.paid_at)}</td>
                      <td>{PAY_METHOD_LABEL[p.method] || p.method}</td>
                      <td>{p.reference || '—'}</td>
                      <td>{p.received_by_name || '—'}</td>
                      <td className="num">{money(p.amount_cents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {canWrite && inv.status !== 'void' && inv.balance_cents > 0 && (
            <>
              <div className="section-title">Record a payment</div>
              <form className="pay-form" onSubmit={recordPayment}>
                <Field label="Amount"><input type="number" step="0.01" min="0.01" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} required /></Field>
                <Field label="Method">
                  <select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>
                    {PAY_METHODS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </Field>
                <Field label="Reference"><input value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} placeholder="Optional" /></Field>
                <div className="pay-btn"><button type="submit" className="btn btn-primary" disabled={busy}>{busy && <span className="btn-spinner" aria-hidden="true" />}{busy ? 'Saving…' : 'Take payment'}</button></div>
              </form>
            </>
          )}

          {canWrite && inv.status !== 'void' && inv.paid_cents === 0 && (
            <div className="form-actions">
              <button type="button" className="btn btn-ghost btn-danger-text" disabled={busy} onClick={voidInvoice}>Void invoice</button>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

export default function Billing({ user, navigate, params }) {
  const canWrite = can(user, 'billing:write');
  const [list, setList] = useState([]);
  const [patients, setPatients] = useState([]);
  const [filters, setFilters] = useState({ status: '', q: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null); // null | { create: true, patientId } | { viewId }

  const load = async () => {
    setLoading(true);
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) if (v) qs.set(k, v);
    try {
      setList(await api(`/invoices?${qs.toString()}`));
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
    if (canWrite) {
      api('/patients').then(setPatients).catch((e) => setError(e.message));
      if (params?.get('new') === '1') {
        setModal({ create: true, patientId: params.get('patient') || '' });
        navigate('/billing');
      }
    }
  }, []);

  return (
    <div className="stack">
      <PageHead title="Billing" subtitle="Invoices, payments and outstanding balances.">
        {canWrite && (
          <button type="button" className="btn btn-primary" onClick={() => setModal({ create: true, patientId: '' })}>+ New invoice</button>
        )}
      </PageHead>

      <ErrorBox message={error} />

      <div className="card">
        <div className="toolbar">
          <input className="search" type="search" placeholder="Search invoice number, patient or MRN…" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} />
          <select className="filter-input" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })} aria-label="Filter by status">
            <option value="">All statuses</option>
            {Object.entries(INVOICE_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>

        {loading ? <Loading /> : list.length === 0 ? (
          <Empty>No invoices match these filters.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Invoice</th><th>Patient</th><th>Issued</th><th className="num">Total</th><th className="num">Paid</th><th className="num">Balance</th><th>Status</th><th></th></tr>
              </thead>
              <tbody>
                {list.map((inv) => (
                  <tr key={inv.id} className="clickable" onClick={() => setModal({ viewId: inv.id })}>
                    <td><strong>{inv.invoice_no}</strong></td>
                    <td>{inv.patient_name}<div className="sub-text">{inv.patient_mrn}</div></td>
                    <td>{fmtDate(inv.issued_at)}</td>
                    <td className="num">{money(inv.total_cents)}</td>
                    <td className="num">{money(inv.paid_cents)}</td>
                    <td className="num"><strong>{money(inv.balance_cents)}</strong></td>
                    <td><Badge tone={TONE[inv.status]}>{INVOICE_STATUS_LABEL[inv.status]}</Badge></td>
                    <td className="cell-actions">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={(e) => { e.stopPropagation(); setModal({ viewId: inv.id }); }}>View</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modal?.create && (
        <InvoiceForm
          patients={patients}
          defaultPatientId={modal.patientId}
          onClose={() => setModal(null)}
          onSaved={() => { setModal(null); load(); }}
        />
      )}
      {modal?.viewId && (
        <InvoiceView
          invoiceId={modal.viewId}
          canWrite={canWrite}
          onChanged={load}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}
