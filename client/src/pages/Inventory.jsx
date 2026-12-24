import { useEffect, useState } from 'react';
import { api, can } from '../api.js';
import { Modal, Field, PageHead, ErrorBox, Loading, Empty, Badge, ModalActions } from '../ui.jsx';
import { money } from '../format.js';

const CATEGORY_LABEL = { medicine: 'Medicine', supply: 'Supply', equipment: 'Equipment' };

function ItemForm({ item, onClose, onSaved }) {
  const isEdit = !!item;
  const [form, setForm] = useState({
    name: item?.name || '',
    category: item?.category || 'medicine',
    unit: item?.unit || '',
    quantity: item ? String(item.quantity) : '0',
    reorder_level: item ? String(item.reorder_level) : '0',
    unit_price: item ? (item.unit_price_cents / 100).toFixed(2) : '',
    notes: item?.notes || '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const body = {
      name: form.name,
      category: form.category,
      unit: form.unit,
      quantity: Number(form.quantity || 0),
      reorder_level: Number(form.reorder_level || 0),
      unit_price: Number(form.unit_price || 0),
      notes: form.notes,
    };
    try {
      if (isEdit) await api(`/inventory/${item.id}`, { method: 'PATCH', body });
      else await api('/inventory', { method: 'POST', body });
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={isEdit ? `Edit ${item.name}` : 'Add inventory item'} onClose={onClose} wide>
      <form onSubmit={submit}>
        <ErrorBox message={error} />
        <div className="grid grid-2">
          <Field label="Item name *"><input value={form.name} onChange={set('name')} required autoFocus placeholder="e.g. Paracetamol 500 mg" /></Field>
          <Field label="Category *">
            <select value={form.category} onChange={set('category')}>
              {Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Unit" hint="How the item is counted, e.g. tablets, bottles, boxes.">
            <input value={form.unit} onChange={set('unit')} placeholder="e.g. tablets" />
          </Field>
          <Field label="Quantity in stock *">
            <input type="number" min="0" step="1" value={form.quantity} onChange={set('quantity')} required />
          </Field>
          <Field label="Reorder level" hint="Show a low stock warning at or below this number.">
            <input type="number" min="0" step="1" value={form.reorder_level} onChange={set('reorder_level')} required />
          </Field>
          <Field label="Unit price" hint="Price for one unit, in MWK.">
            <input type="number" min="0" step="0.01" placeholder="0.00" value={form.unit_price} onChange={set('unit_price')} />
          </Field>
          <Field label="Notes" className="span-2">
            <textarea rows={2} value={form.notes} onChange={set('notes')} />
          </Field>
        </div>
        <div className="form-actions">
          <ModalActions onCancel={onClose} busy={busy} submitLabel={isEdit ? 'Save changes' : 'Add item'} />
        </div>
      </form>
    </Modal>
  );
}

function IssueForm({ item, onClose, onSaved }) {
  const [form, setForm] = useState({ quantity: '1', issued_to: '', notes: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`/inventory/${item.id}/issue`, {
        method: 'POST',
        body: { quantity: Number(form.quantity), issued_to: form.issued_to, notes: form.notes },
      });
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Issue ${item.name}`} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox message={error} />
        <p className="muted small-note">
          In stock: <strong>{item.quantity}{item.unit ? ` ${item.unit}` : ''}</strong>. The stock count goes down when you issue.
        </p>
        <Field label="Quantity *">
          <input type="number" min="1" max={item.quantity} step="1" value={form.quantity} onChange={set('quantity')} required autoFocus />
        </Field>
        <Field label="Issued to *" hint="Patient name, ward or staff member.">
          <input value={form.issued_to} onChange={set('issued_to')} required placeholder="e.g. Jane Banda, Ward 2" />
        </Field>
        <Field label="Notes">
          <textarea rows={2} value={form.notes} onChange={set('notes')} />
        </Field>
        <div className="form-actions">
          <ModalActions onCancel={onClose} busy={busy} submitLabel="Issue item" busyLabel="Issuing…" />
        </div>
      </form>
    </Modal>
  );
}

export default function Inventory({ user }) {
  const canWrite = can(user, 'inventory:write');
  const canIssue = can(user, 'inventory:issue');
  const [list, setList] = useState([]);
  const [filters, setFilters] = useState({ q: '', category: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [editing, setEditing] = useState(null); // null | 'new' | item
  const [issuing, setIssuing] = useState(null); // null | item

  const load = async () => {
    setLoading(true);
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) if (v) qs.set(k, v);
    try {
      setList(await api(`/inventory?${qs.toString()}`));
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

  const remove = async (item) => {
    if (!window.confirm(`Delete ${item.name}?`)) return;
    setBusyId(item.id);
    setActionError('');
    try {
      await api(`/inventory/${item.id}`, { method: 'DELETE' });
      await load();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const lowCount = list.filter((i) => i.low_stock).length;

  return (
    <div className="stack">
      <PageHead title="Inventory" subtitle="Medicines, supplies and equipment in stock. Items at or below the reorder level are marked low.">
        {canWrite && (
          <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>+ Add item</button>
        )}
      </PageHead>

      <ErrorBox message={error} />
      <ErrorBox message={actionError} />

      <div className="card">
        <div className="toolbar">
          <input
            className="search"
            type="search"
            placeholder="Search item name, unit or notes…"
            value={filters.q}
            onChange={(e) => setFilters({ ...filters, q: e.target.value })}
          />
          <select className="filter-input" value={filters.category} onChange={(e) => setFilters({ ...filters, category: e.target.value })} aria-label="Filter by category">
            <option value="">All categories</option>
            {Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          {lowCount > 0 && <span className="muted">{lowCount} item{lowCount === 1 ? '' : 's'} need restocking</span>}
        </div>

        {loading ? <Loading /> : list.length === 0 ? (
          <Empty>
            {filters.q || filters.category
              ? 'No items match these filters.'
              : 'No items in stock yet. Add the first medicine or supply to start.'}
          </Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Item</th><th>Category</th><th className="num">In stock</th><th className="num">Reorder level</th><th className="num">Unit price</th><th>Status</th><th></th></tr>
              </thead>
              <tbody>
                {list.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.name}</strong>
                      {item.notes && <div className="sub-text">{item.notes}</div>}
                    </td>
                    <td><Badge tone="info">{CATEGORY_LABEL[item.category] || item.category}</Badge></td>
                    <td className="num">{item.quantity}{item.unit ? ` ${item.unit}` : ''}</td>
                    <td className="num">{item.reorder_level}</td>
                    <td className="num">{money(item.unit_price_cents)}</td>
                    <td>
                      {item.quantity === 0
                        ? <Badge tone="warn">Out of stock</Badge>
                        : item.low_stock
                          ? <Badge tone="warn">Low stock</Badge>
                          : <Badge tone="success">In stock</Badge>}
                    </td>
                    <td className="cell-actions">
                      <div className="row-actions">
                        {canIssue && item.quantity > 0 && (
                          <button type="button" className="btn btn-outline btn-sm" onClick={() => setIssuing(item)}>Issue</button>
                        )}
                        {canWrite && (
                          <>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(item)}>Edit</button>
                            <button type="button" className="btn btn-ghost btn-sm btn-danger-text" disabled={busyId === item.id} onClick={() => remove(item)}>Delete</button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && (
        <ItemForm
          item={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}
      {issuing && (
        <IssueForm
          item={issuing}
          onClose={() => setIssuing(null)}
          onSaved={() => { setIssuing(null); load(); }}
        />
      )}
    </div>
  );
}
