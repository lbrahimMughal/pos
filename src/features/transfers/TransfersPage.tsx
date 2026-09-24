import { useState } from 'react'

import { useActiveLocation } from '../locations/useActiveLocation'
import { useLocations, type Location } from '../locations/hooks'
import { type Item, useItems } from '../pos/hooks'
import {
  type StockTransferDetail,
  type StockTransferLineInput,
  useCancelStockTransfer,
  useCompleteStockTransfer,
  useCreateStockTransfer,
  useStockTransfer,
  useStockTransfers,
} from './hooks'

function formatDate(iso: string) {
  return new Date(iso).toLocaleString()
}

function statusBadgeClass(status: string) {
  switch (status) {
    case 'pending':
      return 'bg-yellow-100 text-yellow-800'
    case 'completed':
      return 'bg-green-100 text-green-800'
    case 'cancelled':
      return 'bg-red-100 text-red-800'
    default:
      return 'bg-gray-100 text-gray-800'
  }
}

export default function TransfersPage() {
  const { activeLocationId } = useActiveLocation()
  const locations = useLocations()
  const transfers = useStockTransfers()
  const createTransfer = useCreateStockTransfer()
  const completeTransfer = useCompleteStockTransfer()
  const cancelTransfer = useCancelStockTransfer()

  const [selectedTransferId, setSelectedTransferId] = useState<string | null>(null)
  const [showNew, setShowNew] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const selectedTransfer = useStockTransfer(selectedTransferId)
  const items = useItems()

  return (
    <div className="mx-auto max-w-5xl p-4">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-gray-900">Stock Transfers</h1>
        <button
          type="button"
          data-testid="new-transfer-button"
          onClick={() => {
            setShowNew(true)
            setSelectedTransferId(null)
          }}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark"
        >
          New Transfer
        </button>
      </div>

      {message && (
        <p className="mb-4 rounded-md bg-green-50 px-3 py-2 text-sm text-green-700" role="status" data-testid="transfers-message">
          {message}
        </p>
      )}

      <TransferList transfers={transfers.data ?? []} onSelect={(id) => { setSelectedTransferId(id); setShowNew(false) }} />

      {showNew && (
        <NewTransferModal
          locations={locations.data ?? []}
          defaultFromId={activeLocationId}
          items={items.data ?? []}
          onClose={() => setShowNew(false)}
          onSubmit={(t) => {
            createTransfer.mutate(t, {
              onSuccess: () => {
                setMessage('Transfer created.')
                setShowNew(false)
              },
            })
          }}
          isPending={createTransfer.isPending}
        />
      )}

      {selectedTransferId && (
        <TransferDetailModal
          transfer={selectedTransfer.data}
          onClose={() => setSelectedTransferId(null)}
          onComplete={() => {
            completeTransfer.mutate(selectedTransferId, {
              onSuccess: () => setMessage('Transfer completed.'),
            })
          }}
          onCancel={() => {
            cancelTransfer.mutate(selectedTransferId, {
              onSuccess: () => setMessage('Transfer cancelled.'),
            })
          }}
          completePending={completeTransfer.isPending}
          cancelPending={cancelTransfer.isPending}
          error={completeTransfer.error || cancelTransfer.error}
        />
      )}
    </div>
  )
}

function TransferList(props: {
  transfers: { id: string; status: string; created_at: string; from_locations: { name: string } | null; to_locations: { name: string } | null; stock_transfer_items: { count: number }[] }[]
  onSelect: (id: string) => void
}) {
  return (
    <section className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
      <h2 className="mb-3 text-lg font-semibold text-gray-900">Transfers</h2>
      {props.transfers.length === 0 ? (
        <p className="text-sm text-gray-500">No transfers yet.</p>
      ) : (
        <div className="space-y-2">
          {props.transfers.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => props.onSelect(t.id)}
              data-testid={`transfer-row-${t.id}`}
              className="w-full rounded-md border border-gray-200 p-3 text-left hover:bg-gray-50"
            >
              <div className="flex items-center justify-between">
                <span className="font-medium text-gray-900">
                  {t.from_locations?.name ?? 'Unknown'} → {t.to_locations?.name ?? 'Unknown'}
                </span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusBadgeClass(t.status)}`}>
                  {t.status}
                </span>
              </div>
              <p className="text-xs text-gray-500">
                {t.stock_transfer_items[0]?.count ?? 0} items · {formatDate(t.created_at)}
              </p>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

function NewTransferModal(props: {
  locations: Location[]
  defaultFromId: string | null
  items: Item[]
  onClose: () => void
  onSubmit: (t: { fromLocationId: string; toLocationId: string; lines: StockTransferLineInput[]; notes?: string | null }) => void
  isPending: boolean
}) {
  const otherLocation = props.locations.find((l) => l.id !== props.defaultFromId)
  const [fromLocationId, setFromLocationId] = useState(props.defaultFromId ?? props.locations[0]?.id ?? '')
  const [toLocationId, setToLocationId] = useState(otherLocation?.id ?? '')
  const [lines, setLines] = useState<StockTransferLineInput[]>([])
  const [notes, setNotes] = useState('')

  const addLine = () => {
    const item = props.items[0]
    setLines((prev) => [...prev, { item_id: item?.id ?? '', qty: 1 }])
  }

  const updateLine = (index: number, patch: Partial<StockTransferLineInput>) => {
    setLines((prev) => prev.map((l, i) => (i === index ? { ...l, ...patch } : l)))
  }

  const removeLine = (index: number) => {
    setLines((prev) => prev.filter((_, i) => i !== index))
  }

  const canSubmit = fromLocationId && toLocationId && fromLocationId !== toLocationId && lines.length > 0 && lines.every((l) => l.item_id && l.qty > 0)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 print:hidden" data-testid="new-transfer-modal">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg bg-white p-6 shadow-lg">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-gray-900">New Stock Transfer</h2>
          <button type="button" onClick={props.onClose} className="text-sm text-gray-500 hover:text-gray-700">
            Close
          </button>
        </div>

        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-sm text-gray-600">
              From location
              <select
                data-testid="transfer-from-select"
                value={fromLocationId}
                onChange={(e) => setFromLocationId(e.target.value)}
                className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
              >
                {props.locations.map((l) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
              </select>
            </label>
            <label className="block text-sm text-gray-600">
              To location
              <select
                data-testid="transfer-to-select"
                value={toLocationId}
                onChange={(e) => setToLocationId(e.target.value)}
                className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
              >
                {props.locations.map((l) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
              </select>
            </label>
          </div>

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
              <div key={i} className="mb-2 flex items-end gap-2 rounded-md border border-gray-200 p-2" data-testid={`transfer-form-line-${i}`}>
                <label className="flex-1 text-xs text-gray-600">
                  Item
                  <select
                    data-testid={`transfer-line-item-${i}`}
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
                    data-testid={`transfer-line-qty-${i}`}
                    min="1"
                    step="1"
                    value={line.qty}
                    onChange={(e) => updateLine(i, { qty: Number.parseFloat(e.target.value) || 0 })}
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
              data-testid="add-transfer-line-button"
              onClick={addLine}
              className="mt-2 text-sm text-blue-600 hover:underline"
            >
              Add line
            </button>
          </div>

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              data-testid="create-transfer-button"
              disabled={!canSubmit || props.isPending}
              onClick={() => props.onSubmit({ fromLocationId, toLocationId, lines, notes: notes || null })}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-50"
            >
              {props.isPending ? 'Creating…' : 'Create Transfer'}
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

function TransferDetailModal(props: {
  transfer: StockTransferDetail | null | undefined
  onClose: () => void
  onComplete: () => void
  onCancel: () => void
  completePending: boolean
  cancelPending: boolean
  error: Error | null
}) {
  if (!props.transfer) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 print:hidden">
        <div className="rounded-lg bg-white p-6 shadow-lg">Loading…</div>
      </div>
    )
  }

  const isPending = props.transfer.status === 'pending'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 print:hidden" data-testid="transfer-detail-modal">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg bg-white p-6 shadow-lg">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">Stock Transfer</h2>
            <p className="text-xs text-gray-500">
              {props.transfer.from_locations?.name ?? 'Unknown'} → {props.transfer.to_locations?.name ?? 'Unknown'}
            </p>
          </div>
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusBadgeClass(props.transfer.status)}`} data-testid="transfer-detail-status">
            {props.transfer.status}
          </span>
        </div>

        <table className="mb-4 w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-left text-gray-500">
              <th className="pb-2 font-medium">Item</th>
              <th className="pb-2 font-medium">Quantity</th>
            </tr>
          </thead>
          <tbody>
            {props.transfer.stock_transfer_items.map((line) => (
              <tr key={line.id} className="border-b border-gray-50">
                <td className="py-2 font-medium text-gray-900">{line.items?.name ?? 'Unknown'}</td>
                <td className="py-2 text-gray-600" data-testid={`transfer-line-qty-${line.id}`}>{Number(line.qty)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {props.error && (
          <p className="mb-3 text-sm text-red-600" role="alert" data-testid="transfer-detail-error">
            {props.error.message}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          {isPending && (
            <>
              <button
                type="button"
                data-testid="complete-transfer-button"
                disabled={props.completePending}
                onClick={props.onComplete}
                className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-50"
              >
                {props.completePending ? 'Completing…' : 'Complete Transfer'}
              </button>
              <button
                type="button"
                data-testid="cancel-transfer-button"
                disabled={props.cancelPending}
                onClick={props.onCancel}
                className="rounded-md border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {props.cancelPending ? 'Cancelling…' : 'Cancel Transfer'}
              </button>
            </>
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
