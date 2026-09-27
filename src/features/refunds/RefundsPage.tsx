import { useActiveLocation } from '../locations/useActiveLocation'
import { useActiveShift } from '../staff/hooks'
import { useState } from 'react'

import type { OrderItemRow } from './hooks'
import {
  refundedQtyForItem,
  useOrderLookup,
  useRefundOrderItems,
  useVoidOrder,
} from './hooks'

function formatCurrency(amount: number) {
  return `Rs ${amount.toFixed(2)}`
}

function parseQty(value: string): number {
  const n = Number.parseFloat(value)
  return Number.isFinite(n) && n >= 0 ? n : 0
}

function perUnitNet(item: OrderItemRow): number {
  const gross = Number(item.qty) * Number(item.unit_price)
  const net = gross - Number(item.discount_amount)
  if (Number(item.qty) <= 0) return Number(item.unit_price)
  return net / Number(item.qty)
}

export default function RefundsPage() {
  const { activeLocationId, activeLocation } = useActiveLocation()
  const processingShift = useActiveShift(activeLocationId)
  const [searchId, setSearchId] = useState('')
  const [queryId, setQueryId] = useState('')
  const [refundInputs, setRefundInputs] = useState<Record<string, string>>({})
  const [voidReason, setVoidReason] = useState('')
  const [refundReason, setRefundReason] = useState('')
  const [issueAsStoreCredit, setIssueAsStoreCredit] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [showVoidConfirm, setShowVoidConfirm] = useState(false)

  const { data: order, isFetching, error } = useOrderLookup(queryId)
  const voidOrder = useVoidOrder()
  const refundOrder = useRefundOrderItems()

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    setMessage(null)
    setRefundInputs({})
    setQueryId(searchId.trim())
  }

  const updateRefundInput = (itemId: string, value: string) => {
    setRefundInputs((prev) => ({ ...prev, [itemId]: value }))
  }

  const refundLines = order
    ? order.order_items
        .map((item) => ({
          item,
          qty: parseQty(refundInputs[item.id] || ''),
        }))
        .filter(({ qty }) => qty > 0)
    : []

  const refundTotal = refundLines.reduce(
    (sum, { item, qty }) => sum + qty * perUnitNet(item),
    0,
  )

  const handleVoid = () => {
    if (!order) return
    setMessage(null)
    voidOrder.mutate(
      { orderId: order.id, reason: voidReason || null },
      {
        onSuccess: () => {
          setMessage('Order voided.')
          setShowVoidConfirm(false)
          setVoidReason('')
        },
      },
    )
  }

  const handleRefund = () => {
    if (!order || refundLines.length === 0) return
    setMessage(null)
    refundOrder.mutate(
      {
        orderId: order.id,
        lines: refundLines.map(({ item, qty }) => ({
          order_item_id: item.id,
          qty_refunded: qty,
        })),
        reason: refundReason || null,
        issueAsStoreCredit,
      },
      {
        onSuccess: () => {
          setMessage(issueAsStoreCredit ? 'Refund processed as store credit.' : 'Refund processed.')
          setRefundInputs({})
          setRefundReason('')
          setIssueAsStoreCredit(false)
        },
      },
    )
  }

  const canAct = order && (order.status === 'completed' || order.status === 'partially_refunded')

  return (
    <div className="mx-auto max-w-4xl p-4">
      <h1 className="mb-4 text-2xl font-semibold text-gray-900">Refunds & Voids</h1>

      <p className="mb-4 text-sm text-gray-600">Processing location: {activeLocation?.name ?? 'None'}. {processingShift.isPending ? 'Checking shift...' : processingShift.error ? 'Shift lookup failed. Retry before processing.' : processingShift.data ? "Refunds and voids use this location's open shift; the order must belong to this location." : 'No open shift; refunds and voids will have no shift attribution.'}</p>
      <form onSubmit={handleSearch} className="mb-6 flex gap-2">
        <input
          type="text"
          data-testid="order-search-input"
          value={searchId}
          onChange={(e) => setSearchId(e.target.value)}
          placeholder="Enter order ID (UUID)"
          className="flex-1 rounded-md border border-gray-300 px-3 py-2 text-sm"
        />
        <button
          type="submit"
          data-testid="order-search-button"
          disabled={searchId.trim().length !== 36 || isFetching}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-50"
        >
          Search
        </button>
      </form>

      {message && (
        <p className="mb-4 rounded-md bg-green-50 px-3 py-2 text-sm text-green-700" role="status">
          {message}
        </p>
      )}

      {error && (
        <p className="mb-4 text-sm text-red-600" role="alert">
          {error.message}
        </p>
      )}

      {queryId && !isFetching && !order && (
        <p className="text-gray-500">Order not found.</p>
      )}

      {order && (
        <div className="space-y-4 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm text-gray-500">Order</p>
              <p className="font-mono text-sm text-gray-900">{order.id}</p>
            </div>
            <div className="text-right">
              <p className="text-sm text-gray-500">Status</p>
              <span
                data-testid="order-status-badge"
                className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                  order.status === 'completed'
                    ? 'bg-green-100 text-green-800'
                    : order.status === 'partially_refunded'
                      ? 'bg-yellow-100 text-yellow-800'
                      : order.status === 'refunded'
                        ? 'bg-gray-100 text-gray-800'
                        : order.status === 'voided'
                          ? 'bg-red-100 text-red-800'
                          : 'bg-gray-100 text-gray-800'
                }`}
              >
                {order.status}
              </span>
            </div>
          </div>

          <div className="border-t border-gray-100 pt-4">
            <h2 className="mb-2 text-sm font-semibold text-gray-900">Line items</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-100 text-left text-gray-500">
                    <th className="pb-2 font-medium">Item</th>
                    <th className="pb-2 font-medium">Price</th>
                    <th className="pb-2 font-medium">Qty sold</th>
                    <th className="pb-2 font-medium">Already refunded</th>
                    <th className="pb-2 font-medium">Refund qty</th>
                  </tr>
                </thead>
                <tbody>
                  {order.order_items.map((item) => {
                    const already = refundedQtyForItem(order, item.id)
                    const remaining = Number(item.qty) - already
                    return (
                      <tr key={item.id} className="border-b border-gray-50">
                        <td className="py-2 font-medium text-gray-900">{item.items?.name ?? 'Unknown'}</td>
                        <td className="py-2 text-gray-600">{formatCurrency(Number(item.unit_price))}</td>
                        <td className="py-2 text-gray-600">{Number(item.qty)}</td>
                        <td className="py-2 text-gray-600">{already}</td>
                        <td className="py-2">
                          {canAct && remaining > 0 ? (
                            <input
                              type="number"
                              data-testid={`refund-qty-${item.id}`}
                              min="0"
                              max={remaining}
                              step="1"
                              value={refundInputs[item.id] || ''}
                              onChange={(e) => updateRefundInput(item.id, e.target.value)}
                              className="w-20 rounded-md border border-gray-300 px-2 py-1 text-sm"
                              placeholder="0"
                            />
                          ) : (
                            <span className="text-gray-400">—</span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between border-t border-gray-100 pt-4">
            <div className="text-sm text-gray-600">
              <span className="font-medium text-gray-900">Original total:</span> {formatCurrency(Number(order.total))}
            </div>
            {refundLines.length > 0 && (
              <div className="text-sm text-gray-900">
                Refund total: <span className="font-semibold">{formatCurrency(refundTotal)}</span>
              </div>
            )}
          </div>

          {order.status === 'completed' && (
            <div className="border-t border-gray-100 pt-4">
              {!showVoidConfirm ? (
                <button
                  type="button"
                  data-testid="void-order-button"
                  onClick={() => setShowVoidConfirm(true)}
                  disabled={voidOrder.isPending}
                  className="rounded-md border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Void Entire Order
                </button>
              ) : (
                <div className="space-y-2 rounded-md bg-red-50 p-3">
                  <p className="text-sm font-medium text-red-800">Void this entire order?</p>
                  <input
                    type="text"
                    value={voidReason}
                    onChange={(e) => setVoidReason(e.target.value)}
                    placeholder="Reason (optional)"
                    className="w-full rounded-md border border-red-200 px-3 py-2 text-sm"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      data-testid="confirm-void-button"
                      onClick={handleVoid}
                      disabled={voidOrder.isPending}
                      className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {voidOrder.isPending ? 'Voiding…' : 'Confirm Void'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowVoidConfirm(false)}
                      className="rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {canAct && (
            <div className="border-t border-gray-100 pt-4">
              <label className="block text-sm text-gray-600">
                Refund reason <span className="text-gray-400">(optional)</span>
                <input
                  type="text"
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                  placeholder="Customer return, defective, etc."
                />
              </label>
              <div className="mt-3">
                <label className="flex items-center gap-2 text-sm text-gray-700">
                  <input
                    type="checkbox"
                    data-testid="store-credit-toggle"
                    checked={issueAsStoreCredit}
                    disabled={!order.customer_id}
                    onChange={(e) => setIssueAsStoreCredit(e.target.checked)}
                    className="h-4 w-4 rounded border-gray-300 disabled:cursor-not-allowed"
                  />
                  Issue as store credit instead of cash refund
                </label>
                {!order.customer_id && (
                  <p className="mt-1 text-xs text-gray-500">
                    Store credit requires a customer attached to the order.
                  </p>
                )}
              </div>
              <button
                type="button"
                data-testid="process-refund-button"
                onClick={handleRefund}
                disabled={refundLines.length === 0 || refundOrder.isPending}
                className="mt-3 rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-50"
              >
                {refundOrder.isPending ? 'Processing…' : 'Process Refund'}
              </button>
            </div>
          )}

          {(voidOrder.error || refundOrder.error) && (
            <p className="text-sm text-red-600" role="alert" data-testid="refund-error">
              {voidOrder.error?.message || refundOrder.error?.message}
            </p>
          )}

          {order.status === 'voided' && (
            <p className="text-sm text-gray-500">This order has been voided. No further actions available.</p>
          )}

          {order.status === 'refunded' && (
            <p className="text-sm text-gray-500">This order has been fully refunded. No further actions available.</p>
          )}
        </div>
      )}
    </div>
  )
}
