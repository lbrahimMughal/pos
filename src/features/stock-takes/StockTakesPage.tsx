import { useState } from 'react'

import { useActiveLocation } from '../locations/useActiveLocation'
import { useLocations } from '../locations/hooks'
import { useItems, type Item } from '../pos/hooks'
import {
  type StockTakeCountInput,
  type StockTakeDetail,
  useCancelStockTake,
  useCreateStockTake,
  useFinalizeStockTake,
  useStockTake,
  useStockTakes,
  useSubmitCount,
} from './hooks'

function formatDate(iso: string) {
  return new Date(iso).toLocaleString()
}

function statusBadgeClass(status: string) {
  switch (status) {
    case 'draft':
      return 'bg-gray-100 text-gray-800'
    case 'completed':
      return 'bg-green-100 text-green-800'
    case 'cancelled':
      return 'bg-red-100 text-red-800'
    default:
      return 'bg-gray-100 text-gray-800'
  }
}

export default function StockTakesPage() {
  const { activeLocationId } = useActiveLocation()
  const locations = useLocations()
  const items = useItems()
  const takes = useStockTakes()
  const createTake = useCreateStockTake()
  const submitCount = useSubmitCount()
  const finalizeTake = useFinalizeStockTake()
  const cancelTake = useCancelStockTake()

  const [selectedTakeId, setSelectedTakeId] = useState<string | null>(null)
  const [showNew, setShowNew] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [showFinalizePreview, setShowFinalizePreview] = useState(false)

  const selectedTake = useStockTake(selectedTakeId)

  return (
    <div className="mx-auto max-w-5xl p-4">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-gray-900">Stock Takes</h1>
        <button
          type="button"
          data-testid="new-stock-take-button"
          onClick={() => {
            setShowNew(true)
            setSelectedTakeId(null)
          }}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark"
        >
          New Stock Take
        </button>
      </div>

      {message && (
        <p className="mb-4 rounded-md bg-green-50 px-3 py-2 text-sm text-green-700" role="status" data-testid="stock-takes-message">
          {message}
        </p>
      )}

      <TakeList takes={takes.data ?? []} onSelect={(id) => { setSelectedTakeId(id); setShowNew(false) }} />

      {showNew && (
        <NewStockTakeModal
          locations={locations.data ?? []}
          defaultLocationId={activeLocationId ?? locations.data?.[0]?.id}
          items={items.data ?? []}
          onClose={() => setShowNew(false)}
          onSubmit={async (t) => {
            await createTake.mutateAsync(t)
            setMessage('Stock take created.')
            setShowNew(false)
          }}
          isPending={createTake.isPending}
        />
      )}

      {selectedTakeId && (
        <StockTakeDetailModal
          take={selectedTake.data}
          onClose={() => setSelectedTakeId(null)}
          onSubmitCounts={(counts) => {
            submitCount.mutate(
              { takeId: selectedTakeId, counts },
              { onSuccess: () => setMessage('Counts saved.') },
            )
          }}
          onFinalize={() => {
            setShowFinalizePreview(true)
          }}
          onCancel={() => {
            cancelTake.mutate(selectedTakeId, {
              onSuccess: () => {
                setMessage('Stock take cancelled.')
                setSelectedTakeId(null)
              },
            })
          }}
          submitPending={submitCount.isPending}
          finalizePending={finalizeTake.isPending}
          cancelPending={cancelTake.isPending}
          error={submitCount.error || finalizeTake.error || cancelTake.error}
        />
      )}

      {showFinalizePreview && selectedTakeId && selectedTake.data && (
        <FinalizePreviewModal
          take={selectedTake.data}
          onClose={() => setShowFinalizePreview(false)}
          onConfirm={() => {
            finalizeTake.mutate(selectedTakeId, {
              onSuccess: () => {
                setMessage('Stock take finalized.')
                setShowFinalizePreview(false)
              },
            })
          }}
          isPending={finalizeTake.isPending}
        />
      )}
    </div>
  )
}

function TakeList(props: {
  takes: { id: string; status: string; created_at: string; locations: { name: string } | null; stock_take_lines: { count: number }[] }[]
  onSelect: (id: string) => void
}) {
  return (
    <section className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
      <h2 className="mb-3 text-lg font-semibold text-gray-900">Stock Takes</h2>
      {props.takes.length === 0 ? (
        <p className="text-sm text-gray-500">No stock takes yet.</p>
      ) : (
        <div className="space-y-2">
          {props.takes.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => props.onSelect(t.id)}
              data-testid={`stock-take-row-${t.id}`}
              className="w-full rounded-md border border-gray-200 p-3 text-left hover:bg-gray-50"
            >
              <div className="flex items-center justify-between">
                <span className="font-medium text-gray-900">{t.locations?.name ?? 'Unknown location'}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusBadgeClass(t.status)}`} data-testid="stock-take-row-status">
                  {t.status}
                </span>
              </div>
              <p className="text-xs text-gray-500">
                {t.stock_take_lines[0]?.count ?? 0} lines · {formatDate(t.created_at)}
              </p>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

function NewStockTakeModal(props: {
  locations: { id: string; name: string }[]
  defaultLocationId: string | undefined
  items: Item[]
  onClose: () => void
  onSubmit: (t: { locationId: string; items: { item_id: string }[]; notes?: string | null }) => void
  isPending: boolean
}) {
  const [locationId, setLocationId] = useState(() => props.defaultLocationId ?? props.locations[0]?.id ?? '')
  const [selectedItemIds, setSelectedItemIds] = useState<Set<string>>(new Set())
  const [notes, setNotes] = useState('')

  const toggleItem = (id: string) => {
    setSelectedItemIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleAll = () => {
    if (selectedItemIds.size === props.items.length) {
      setSelectedItemIds(new Set())
    } else {
      setSelectedItemIds(new Set(props.items.map((i) => i.id)))
    }
  }

  const canSubmit = locationId && selectedItemIds.size > 0

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 print:hidden" data-testid="new-stock-take-modal">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg bg-white p-6 shadow-lg">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-gray-900">New Stock Take</h2>
          <button type="button" onClick={props.onClose} className="text-sm text-gray-500 hover:text-gray-700">
            Close
          </button>
        </div>

        <div className="space-y-3">
          <label className="block text-sm text-gray-600">
            Location
            <select
              data-testid="stock-take-location-select"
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
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-medium text-gray-900">Items</h3>
              <button
                type="button"
                onClick={toggleAll}
                className="text-xs text-blue-600 hover:underline"
              >
                {selectedItemIds.size === props.items.length ? 'Deselect all' : 'Select all'}
              </button>
            </div>
            <div className="max-h-64 overflow-y-auto rounded-md border border-gray-200">
              {props.items.map((item) => (
                <label key={item.id} className="flex items-center gap-2 border-b border-gray-100 px-3 py-2 text-sm last:border-0 hover:bg-gray-50">
                  <input
                    type="checkbox"
                    checked={selectedItemIds.has(item.id)}
                    onChange={() => toggleItem(item.id)}
                    className="h-4 w-4 rounded border-gray-300"
                  />
                  <span className="flex-1 text-gray-900">{item.name}</span>
                  <span className="text-xs text-gray-500">Stock {item.stock}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              data-testid="create-stock-take-button"
              disabled={!canSubmit || props.isPending}
              onClick={() =>
                props.onSubmit({
                  locationId,
                  items: Array.from(selectedItemIds).map((id) => ({ item_id: id })),
                  notes: notes || null,
                })
              }
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-50"
            >
              {props.isPending ? 'Creating…' : 'Create Draft'}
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

function StockTakeDetailModal(props: {
  take: StockTakeDetail | null | undefined
  onClose: () => void
  onSubmitCounts: (counts: StockTakeCountInput[]) => void
  onFinalize: () => void
  onCancel: () => void
  submitPending: boolean
  finalizePending: boolean
  cancelPending: boolean
  error: Error | null
}) {
  const [inputs, setInputs] = useState<Record<string, string>>({})

  if (!props.take) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 print:hidden">
        <div className="rounded-lg bg-white p-6 shadow-lg">Loading…</div>
      </div>
    )
  }

  const isDraft = props.take.status === 'draft'
  const allCounted = props.take.stock_take_lines.every((line) => {
    const value = inputs[line.id] ?? (line.counted_qty !== null ? String(line.counted_qty) : '')
    return value.trim() !== '' && !Number.isNaN(Number.parseFloat(value))
  })

  const changedCounts: StockTakeCountInput[] = props.take.stock_take_lines
    .map((line) => {
      const value = inputs[line.id] ?? (line.counted_qty !== null ? String(line.counted_qty) : '')
      const qty = Number.parseFloat(value)
      return { stock_take_line_id: line.id, counted_qty: Number.isNaN(qty) ? 0 : qty }
    })
    .filter((c) => !Number.isNaN(c.counted_qty))

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 print:hidden" data-testid="stock-take-detail-modal">
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-lg bg-white p-6 shadow-lg">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">Stock Take</h2>
            <p className="text-xs text-gray-500">{props.take.locations?.name ?? 'Unknown'} · {formatDate(props.take.created_at)}</p>
          </div>
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusBadgeClass(props.take.status)}`} data-testid="stock-take-detail-status">
            {props.take.status}
          </span>
        </div>

        <table className="mb-4 w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-left text-gray-500">
              <th className="pb-2 font-medium">Item</th>
              <th className="pb-2 font-medium">System</th>
              <th className="pb-2 font-medium">Counted</th>
              <th className="pb-2 font-medium">Delta</th>
            </tr>
          </thead>
          <tbody>
            {props.take.stock_take_lines.map((line) => {
              const value = inputs[line.id] ?? (line.counted_qty !== null ? String(line.counted_qty) : '')
              const counted = Number.parseFloat(value)
              const delta = Number.isNaN(counted) ? null : counted - Number(line.system_qty)

              return (
                <tr key={line.id} className="border-b border-gray-50">
                  <td className="py-2 font-medium text-gray-900">{line.items?.name ?? 'Unknown'}</td>
                  <td className="py-2 text-gray-600" data-testid={`line-system-${line.id}`}>{Number(line.system_qty)}</td>
                  <td className="py-2">
                    {isDraft ? (
                      <input
                        type="number"
                        data-testid={`count-input-${line.id}`}
                        min="0"
                        step="1"
                        value={value}
                        onChange={(e) => setInputs((prev) => ({ ...prev, [line.id]: e.target.value }))}
                        className="w-24 rounded-md border border-gray-300 px-2 py-1 text-sm"
                        placeholder="0"
                      />
                    ) : (
                      <span className="text-gray-600">{line.counted_qty !== null ? Number(line.counted_qty) : '—'}</span>
                    )}
                  </td>
                  <td className="py-2 text-gray-600" data-testid={`line-delta-${line.id}`}>
                    {delta === null ? '—' : delta > 0 ? `+${delta}` : delta}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>

        {props.error && (
          <p className="mb-3 text-sm text-red-600" role="alert" data-testid="stock-take-detail-error">
            {props.error.message}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          {isDraft && (
            <>
              <button
                type="button"
                data-testid="save-counts-button"
                disabled={props.submitPending}
                onClick={() => props.onSubmitCounts(changedCounts)}
                className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {props.submitPending ? 'Saving…' : 'Save Counts'}
              </button>
              <button
                type="button"
                data-testid="finalize-button"
                disabled={!allCounted || props.finalizePending}
                onClick={props.onFinalize}
                className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-50"
              >
                {props.finalizePending ? 'Finalizing…' : 'Finalize'}
              </button>
              <button
                type="button"
                data-testid="cancel-take-button"
                disabled={props.cancelPending}
                onClick={props.onCancel}
                className="rounded-md border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {props.cancelPending ? 'Cancelling…' : 'Cancel Take'}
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

function FinalizePreviewModal(props: {
  take: StockTakeDetail
  onClose: () => void
  onConfirm: () => void
  isPending: boolean
}) {
  const discrepancies = props.take.stock_take_lines
    .map((line) => ({
      line,
      delta: Number(line.counted_qty ?? 0) - Number(line.system_qty),
    }))
    .filter(({ delta }) => delta !== 0)

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4 print:hidden" data-testid="finalize-preview-modal">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg bg-white p-6 shadow-lg">
        <h2 className="mb-4 text-lg font-semibold text-gray-900">Finalize Stock Take</h2>
        <p className="mb-4 text-sm text-gray-600">This will write the following adjustment entries to the stock ledger:</p>

        {discrepancies.length === 0 ? (
          <p className="mb-4 text-sm text-gray-500">No discrepancies — no ledger entries will be created.</p>
        ) : (
          <table className="mb-4 w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 text-left text-gray-500">
                <th className="pb-2 font-medium">Item</th>
                <th className="pb-2 font-medium">System</th>
                <th className="pb-2 font-medium">Counted</th>
                <th className="pb-2 font-medium">Adjustment</th>
              </tr>
            </thead>
            <tbody>
              {discrepancies.map(({ line, delta }) => (
                <tr key={line.id} className="border-b border-gray-50">
                  <td className="py-2 font-medium text-gray-900">{line.items?.name ?? 'Unknown'}</td>
                  <td className="py-2 text-gray-600">{Number(line.system_qty)}</td>
                  <td className="py-2 text-gray-600">{Number(line.counted_qty ?? 0)}</td>
                  <td className={`py-2 font-medium ${delta > 0 ? 'text-green-700' : 'text-red-700'}`}>
                    {delta > 0 ? `+${delta}` : delta}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <div className="flex gap-2">
          <button
            type="button"
            data-testid="confirm-finalize-button"
            disabled={props.isPending}
            onClick={props.onConfirm}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-50"
          >
            {props.isPending ? 'Finalizing…' : 'Confirm Finalize'}
          </button>
          <button
            type="button"
            onClick={props.onClose}
            className="rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100"
          >
            Back to Counting
          </button>
        </div>
      </div>
    </div>
  )
}
