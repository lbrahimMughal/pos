import { useState } from 'react'

import { useActiveLocation } from '../locations/useActiveLocation'
import { useLocations, type Location } from '../locations/hooks'
import { type Item, useItems } from '../pos/hooks'
import {
  type PurchaseOrderDetail,
  type PurchaseOrderLineInput,
  type ReceiptLineInput,
  type Supplier,
  useCancelPurchaseOrder,
  useCreatePurchaseOrder,
  useCreateSupplier,
  useMarkOrdered,
  usePurchaseOrder,
  usePurchaseOrders,
  useReceivePurchaseOrderItems,
  useSuppliers,
} from './hooks'

function formatDate(iso: string) {
  return new Date(iso).toLocaleString()
}

function statusBadgeClass(status: string) {
  switch (status) {
    case 'draft':
      return 'bg-gray-100 text-gray-800'
    case 'ordered':
      return 'bg-blue-100 text-blue-800'
    case 'partially_received':
      return 'bg-yellow-100 text-yellow-800'
    case 'received':
      return 'bg-green-100 text-green-800'
    case 'cancelled':
      return 'bg-red-100 text-red-800'
    default:
      return 'bg-gray-100 text-gray-800'
  }
}

export default function PurchasingPage() {
  const suppliers = useSuppliers()
  const locations = useLocations()
  const { activeLocationId } = useActiveLocation()
  const purchaseOrders = usePurchaseOrders()
  const createSupplier = useCreateSupplier()
  const createPO = useCreatePurchaseOrder()
  const markOrdered = useMarkOrdered()
  const receiveItems = useReceivePurchaseOrderItems()
  const cancelPO = useCancelPurchaseOrder()

  const [selectedPoId, setSelectedPoId] = useState<string | null>(null)
  const [showNewPo, setShowNewPo] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const selectedPO = usePurchaseOrder(selectedPoId)
  const items = useItems()

  const defaultLocationId = activeLocationId ?? locations.data?.[0]?.id

  return (
    <div className="mx-auto max-w-5xl p-4">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-gray-900">Purchasing</h1>
        <button
          type="button"
          data-testid="new-po-button"
          onClick={() => {
            setShowNewPo(true)
            setSelectedPoId(null)
          }}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark"
        >
          New Purchase Order
        </button>
      </div>

      {message && (
        <p className="mb-4 rounded-md bg-green-50 px-3 py-2 text-sm text-green-700" role="status" data-testid="purchasing-message">
          {message}
        </p>
      )}

      <SupplierSection
        suppliers={suppliers.data ?? []}
        onCreate={(s) => {
          createSupplier.mutate(s, { onSuccess: () => setMessage('Supplier added.') })
        }}
        isPending={createSupplier.isPending}
      />

      <POList orders={purchaseOrders.data ?? []} onSelect={(id) => { setSelectedPoId(id); setShowNewPo(false) }} />

      {showNewPo && (
        <NewPOModal
          suppliers={suppliers.data ?? []}
          locations={locations.data ?? []}
          defaultLocationId={defaultLocationId}
          items={items.data ?? []}
          onClose={() => setShowNewPo(false)}
          onSubmit={(po) => {
            createPO.mutate(po, {
              onSuccess: () => {
                setMessage('Purchase order created.')
                setShowNewPo(false)
              },
            })
          }}
          isPending={createPO.isPending}
        />
      )}

      {selectedPoId && (
        <PODetailModal
          po={selectedPO.data}
          onClose={() => setSelectedPoId(null)}
          onMarkOrdered={() => {
            markOrdered.mutate(selectedPoId, {
              onSuccess: () => setMessage('Purchase order marked as ordered.'),
            })
          }}
          onReceive={(receipts) => {
            receiveItems.mutate(
              { poId: selectedPoId, receipts },
              { onSuccess: () => setMessage('Items received.') },
            )
          }}
          onCancel={() => {
            cancelPO.mutate(selectedPoId, {
              onSuccess: () => setMessage('Purchase order cancelled.'),
            })
          }}
          markPending={markOrdered.isPending}
          receivePending={receiveItems.isPending}
          cancelPending={cancelPO.isPending}
          error={markOrdered.error || receiveItems.error || cancelPO.error}
        />
      )}
    </div>
  )
}

function SupplierSection(props: {
  suppliers: Supplier[]
  onCreate: (s: Omit<Supplier, 'id' | 'tenant_id' | 'created_at'>) => void
  isPending: boolean
}) {
  const [form, setForm] = useState({ name: '', contact_name: '', phone: '', email: '', notes: '' })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.name.trim()) return
    props.onCreate({
      name: form.name,
      contact_name: form.contact_name || null,
      phone: form.phone || null,
      email: form.email || null,
      notes: form.notes || null,
    })
    setForm({ name: '', contact_name: '', phone: '', email: '', notes: '' })
  }

  return (
    <section className="mb-6 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
      <h2 className="mb-3 text-lg font-semibold text-gray-900">Suppliers</h2>
      <ul className="mb-3 space-y-1">
        {props.suppliers.map((s) => (
          <li key={s.id} className="text-sm text-gray-700">
            <span className="font-medium">{s.name}</span>
            {s.contact_name && <span className="text-gray-500"> — {s.contact_name}</span>}
          </li>
        ))}
        {props.suppliers.length === 0 && <li className="text-sm text-gray-500">No suppliers yet.</li>}
      </ul>
      <form onSubmit={handleSubmit} className="space-y-2">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input
            type="text"
            data-testid="supplier-name-input"
            placeholder="Supplier name *"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            className="rounded-md border border-gray-300 px-3 py-2 text-sm"
            required
          />
          <input
            type="text"
            placeholder="Contact name"
            value={form.contact_name}
            onChange={(e) => setForm((f) => ({ ...f, contact_name: e.target.value }))}
            className="rounded-md border border-gray-300 px-3 py-2 text-sm"
          />
          <input
            type="text"
            placeholder="Phone"
            value={form.phone}
            onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
            className="rounded-md border border-gray-300 px-3 py-2 text-sm"
          />
          <input
            type="email"
            placeholder="Email"
            value={form.email}
            onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
            className="rounded-md border border-gray-300 px-3 py-2 text-sm"
          />
        </div>
        <textarea
          placeholder="Notes"
          value={form.notes}
          onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
          className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
          rows={2}
        />
        <button
          type="submit"
          data-testid="add-supplier-button"
          disabled={props.isPending}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-50"
        >
          Add Supplier
        </button>
      </form>
    </section>
  )
}

function POList(props: {
  orders: { id: string; status: string; created_at: string; suppliers: { name: string } | null; purchase_order_items: { count: number }[] }[]
  onSelect: (id: string) => void
}) {
  return (
    <section className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
      <h2 className="mb-3 text-lg font-semibold text-gray-900">Purchase Orders</h2>
      {props.orders.length === 0 ? (
        <p className="text-sm text-gray-500">No purchase orders yet.</p>
      ) : (
        <div className="space-y-2">
          {props.orders.map((po) => (
            <button
              key={po.id}
              type="button"
              onClick={() => props.onSelect(po.id)}
              data-testid={`po-row-${po.id}`}
              className="w-full rounded-md border border-gray-200 p-3 text-left hover:bg-gray-50"
            >
              <div className="flex items-center justify-between">
                <span className="font-medium text-gray-900">{po.suppliers?.name ?? 'Unknown supplier'}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusBadgeClass(po.status)}`}>
                  {po.status}
                </span>
              </div>
              <p className="text-xs text-gray-500">
                {po.purchase_order_items[0]?.count ?? 0} items · {formatDate(po.created_at)}
              </p>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

function NewPOModal(props: {
  suppliers: Supplier[]
  locations: Location[]
  defaultLocationId: string | undefined
  items: Item[]
  onClose: () => void
  onSubmit: (po: { locationId: string; supplierId: string; lines: PurchaseOrderLineInput[]; notes?: string | null }) => void
  isPending: boolean
}) {
  const [supplierId, setSupplierId] = useState('')
  const [locationId, setLocationId] = useState(props.defaultLocationId ?? props.locations[0]?.id ?? '')
  const [lines, setLines] = useState<PurchaseOrderLineInput[]>([])
  const [notes, setNotes] = useState('')

  const addLine = () => {
    const item = props.items[0]
    setLines((prev) => [...prev, { item_id: item?.id ?? '', qty_ordered: 1, unit_cost: 0 }])
  }

  const updateLine = (index: number, patch: Partial<PurchaseOrderLineInput>) => {
    setLines((prev) => prev.map((l, i) => (i === index ? { ...l, ...patch } : l)))
  }

  const removeLine = (index: number) => {
    setLines((prev) => prev.filter((_, i) => i !== index))
  }

  const canSubmit = supplierId && locationId && lines.length > 0 && lines.every((l) => l.item_id && l.qty_ordered > 0 && l.unit_cost >= 0)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 print:hidden" data-testid="new-po-modal">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg bg-white p-6 shadow-lg">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-gray-900">New Purchase Order</h2>
          <button type="button" onClick={props.onClose} className="text-sm text-gray-500 hover:text-gray-700">
            Close
          </button>
        </div>

        <div className="space-y-3">
          <label className="block text-sm text-gray-600">
            Supplier
            <select
              data-testid="po-supplier-select"
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
            >
              <option value="">Select supplier</option>
              {props.suppliers.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </label>

          <label className="block text-sm text-gray-600">
            Location
            <select
              data-testid="po-location-select"
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
              className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
            >
              {props.locations.map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </select>
          </label>

          <label className="block text-sm text-gray-600">
            Notes
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
              rows={2}
            />
          </label>

          <div>
            <h3 className="mb-2 text-sm font-medium text-gray-900">Line items</h3>
            {lines.length === 0 && <p className="text-sm text-gray-500">No lines added.</p>}
            {lines.map((line, i) => (
              <div key={i} className="mb-2 flex items-end gap-2 rounded-md border border-gray-200 p-2" data-testid={`po-form-line-${i}`}>
                <label className="flex-1 text-xs text-gray-600">
                  Item
                  <select
                    data-testid={`po-line-item-${i}`}
                    value={line.item_id}
                    onChange={(e) => updateLine(i, { item_id: e.target.value })}
                    className="mt-1 block w-full rounded-md border border-gray-300 px-2 py-1 text-sm"
                  >
                    {props.items.map((item) => (
                      <option key={item.id} value={item.id}>{item.name}</option>
                    ))}
                  </select>
                </label>
                <label className="w-24 text-xs text-gray-600">
                  Qty
                  <input
                    type="number"
                    data-testid={`po-line-qty-${i}`}
                    min="1"
                    step="1"
                    value={line.qty_ordered}
                    onChange={(e) => updateLine(i, { qty_ordered: Number.parseFloat(e.target.value) || 0 })}
                    className="mt-1 block w-full rounded-md border border-gray-300 px-2 py-1 text-sm"
                  />
                </label>
                <label className="w-28 text-xs text-gray-600">
                  Unit cost
                  <input
                    type="number"
                    data-testid={`po-line-cost-${i}`}
                    min="0"
                    step="0.01"
                    value={line.unit_cost}
                    onChange={(e) => updateLine(i, { unit_cost: Number.parseFloat(e.target.value) || 0 })}
                    className="mt-1 block w-full rounded-md border border-gray-300 px-2 py-1 text-sm"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => removeLine(i)}
                  className="rounded-md border border-gray-300 px-2 py-1 text-sm text-red-600 hover:bg-gray-100"
                >
                  Remove
                </button>
              </div>
            ))}
            <button
              type="button"
              data-testid="add-po-line-button"
              onClick={addLine}
              className="mt-2 text-sm text-blue-600 hover:underline"
            >
              Add line
            </button>
          </div>

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              data-testid="create-po-button"
              disabled={!canSubmit || props.isPending}
              onClick={() => props.onSubmit({ supplierId, locationId, lines, notes: notes || null })}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-50"
            >
              {props.isPending ? 'Creating…' : 'Create Draft PO'}
            </button>
            <button
              type="button"
              onClick={props.onClose}
              className="rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function PODetailModal(props: {
  po: PurchaseOrderDetail | null | undefined
  onClose: () => void
  onMarkOrdered: () => void
  onReceive: (receipts: ReceiptLineInput[]) => void
  onCancel: () => void
  markPending: boolean
  receivePending: boolean
  cancelPending: boolean
  error: Error | null
}) {
  const [receiptInputs, setReceiptInputs] = useState<Record<string, string>>({})

  if (!props.po) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 print:hidden">
        <div className="rounded-lg bg-white p-6 shadow-lg">Loading…</div>
      </div>
    )
  }

  const remaining = (line: typeof props.po.purchase_order_items[0]) => Number(line.qty_ordered) - Number(line.qty_received)
  const receiptQty = (line: typeof props.po.purchase_order_items[0]) => {
    const input = receiptInputs[line.id]
    const fallback = remaining(line) > 0 ? String(remaining(line)) : ''
    return Number.parseFloat(input ?? fallback) || 0
  }

  const receiptLines = props.po.purchase_order_items
    .map((line) => ({
      line,
      qty: receiptQty(line),
    }))
    .filter(({ qty }) => qty > 0)

  const handleReceive = () => {
    props.onReceive(receiptLines.map(({ line, qty }) => ({ purchase_order_item_id: line.id, qty_received_now: qty })))
    setReceiptInputs({})
  }

  const canCancel = props.po.status === 'draft' || props.po.status === 'ordered'
  const canReceive = props.po.status === 'draft' || props.po.status === 'ordered' || props.po.status === 'partially_received'
  const canMarkOrdered = props.po.status === 'draft'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 print:hidden" data-testid="po-detail-modal">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg bg-white p-6 shadow-lg">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">Purchase Order</h2>
            <p className="text-xs text-gray-500">{props.po.suppliers?.name ?? 'Unknown'} · {props.po.locations?.name ?? 'Unknown'}</p>
          </div>
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusBadgeClass(props.po.status)}`} data-testid="po-detail-status">
            {props.po.status}
          </span>
        </div>

        <table className="mb-4 w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-left text-gray-500">
              <th className="pb-2 font-medium">Item</th>
              <th className="pb-2 font-medium">Ordered</th>
              <th className="pb-2 font-medium">Received</th>
              <th className="pb-2 font-medium">Receive now</th>
            </tr>
          </thead>
          <tbody>
            {props.po.purchase_order_items.map((line) => (
              <tr key={line.id} className="border-b border-gray-50">
                <td className="py-2 font-medium text-gray-900">{line.items?.name ?? 'Unknown'}</td>
                <td className="py-2 text-gray-600">{Number(line.qty_ordered)}</td>
                <td className="py-2 text-gray-600" data-testid={`po-line-received-${line.id}`}>{Number(line.qty_received)}</td>
                <td className="py-2">
                  {canReceive && remaining(line) > 0 ? (
                    <input
                      type="number"
                      data-testid={`receive-qty-${line.id}`}
                      min="0"
                      max={remaining(line)}
                      step="1"
                      value={receiptInputs[line.id] ?? (remaining(line) > 0 ? String(remaining(line)) : '')}
                      onChange={(e) => setReceiptInputs((prev) => ({ ...prev, [line.id]: e.target.value }))}
                      className="w-20 rounded-md border border-gray-300 px-2 py-1 text-sm"
                      placeholder="0"
                    />
                  ) : (
                    <span className="text-gray-400">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {props.error && (
          <p className="mb-3 text-sm text-red-600" role="alert" data-testid="po-detail-error">
            {props.error.message}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          {canMarkOrdered && (
            <button
              type="button"
              data-testid="mark-ordered-button"
              disabled={props.markPending}
              onClick={props.onMarkOrdered}
              className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {props.markPending ? 'Saving…' : 'Mark as Ordered'}
            </button>
          )}
          {canReceive && props.po.purchase_order_items.some((l) => remaining(l) > 0) && (
            <button
              type="button"
              data-testid="receive-items-button"
              disabled={receiptLines.length === 0 || props.receivePending}
              onClick={handleReceive}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-50"
            >
              {props.receivePending ? 'Receiving…' : 'Process Receipt'}
            </button>
          )}
          {canCancel && (
            <button
              type="button"
              data-testid="cancel-po-button"
              disabled={props.cancelPending}
              onClick={props.onCancel}
              className="rounded-md border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {props.cancelPending ? 'Cancelling…' : 'Cancel PO'}
            </button>
          )}
          <button
            type="button"
            onClick={props.onClose}
            className="rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  )
}
