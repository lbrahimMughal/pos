import { useMemo, useState } from 'react'

import { TAX_RATE } from '../../lib/constants'
import type { CartLine, Item } from './hooks'
import { useCreateOrder, useItems } from './hooks'

function formatCurrency(amount: number) {
  return `Rs ${amount.toFixed(2)}`
}

export default function PosPage() {
  const { data: items, isLoading, error: itemsError } = useItems()
  const createOrder = useCreateOrder()
  const [cart, setCart] = useState<CartLine[]>([])
  const [success, setSuccess] = useState<string | null>(null)

  const stockByItemId = useMemo(() => {
    const map = new Map<string, number>()
    items?.forEach((item) => map.set(item.id, item.stock))
    return map
  }, [items])

  const addToCart = (item: Item) => {
    const stock = stockByItemId.get(item.id) ?? 0
    if (stock <= 0) return

    setCart((prev) => {
      const existing = prev.find((line) => line.item_id === item.id)
      if (existing) {
        return prev.map((line) =>
          line.item_id === item.id
            ? { ...line, qty: Math.min(line.qty + 1, stock) }
            : line,
        )
      }
      return [
        ...prev,
        {
          item_id: item.id,
          name: item.name,
          qty: 1,
          unit_price: item.price,
        },
      ]
    })
    setSuccess(null)
  }

  const updateQty = (itemId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((line) => {
          if (line.item_id !== itemId) return line
          const stock = stockByItemId.get(itemId) ?? 0
          const nextQty = Math.max(0, Math.min(line.qty + delta, stock))
          return { ...line, qty: nextQty }
        })
        .filter((line) => line.qty > 0),
    )
  }

  const removeLine = (itemId: string) => {
    setCart((prev) => prev.filter((line) => line.item_id !== itemId))
  }

  const { subtotal, tax, discount, total } = useMemo(() => {
    const subtotal = cart.reduce((sum, line) => sum + line.qty * line.unit_price, 0)
    const tax = subtotal * TAX_RATE
    const discount = 0
    const total = subtotal + tax - discount
    return { subtotal, tax, discount, total }
  }, [cart])

  const handleCompleteSale = () => {
    if (cart.length === 0) return
    setSuccess(null)

    createOrder.mutate(
      {
        cart: cart.map(({ item_id, qty, unit_price }) => ({ item_id, qty, unit_price })),
        subtotal,
        tax,
        discount,
        total,
      },
      {
        onSuccess: () => {
          setCart([])
          setSuccess('Sale completed')
        },
      },
    )
  }

  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center py-20">
        <p className="text-gray-600">Loading items…</p>
      </div>
    )
  }

  if (itemsError) {
    return (
      <div className="flex h-full items-center justify-center py-20">
        <p className="text-red-600">Failed to load items: {itemsError.message}</p>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col gap-4 bg-gray-50 p-4 lg:flex-row">
      {/* Items grid */}
      <div className="flex-1">
        <h2 className="mb-4 text-xl font-semibold text-gray-900">Items</h2>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
          {items?.map((item) => {
            const stock = stockByItemId.get(item.id) ?? 0
            const inCart = cart.find((line) => line.item_id === item.id)
            const outOfStock = stock <= 0

            return (
              <button
                key={item.id}
                type="button"
                disabled={outOfStock}
                onClick={() => addToCart(item)}
                data-testid={`pos-item-${item.id}`}
                className={`rounded-lg border p-4 text-left shadow-sm transition ${
                  outOfStock
                    ? 'cursor-not-allowed border-gray-200 bg-gray-100 text-gray-400'
                    : 'border-gray-200 bg-white hover:border-blue-400 hover:shadow-md'
                }`}
              >
                <p className="font-medium text-gray-900" data-testid="pos-card-name">{item.name}</p>
                <p className="text-sm text-gray-500">{item.categories?.name ?? 'Uncategorized'}</p>
                <p className="mt-2 font-semibold text-gray-900" data-testid="pos-card-price">{formatCurrency(item.price)}</p>
                <p className={`text-sm ${outOfStock ? 'text-red-500' : 'text-green-600'}`} data-testid="pos-card-stock">
                  Stock: {stock}
                  {inCart ? ` (${inCart.qty} in cart)` : ''}
                </p>
              </button>
            )
          })}
        </div>
      </div>

      {/* Cart sidebar */}
      <aside className="w-full rounded-lg border border-gray-200 bg-white p-4 shadow-sm lg:w-96">
        <h2 className="mb-4 text-xl font-semibold text-gray-900">Cart</h2>

        {cart.length === 0 ? (
          <p className="text-gray-500">Cart is empty.</p>
        ) : (
          <div className="space-y-3">
            {cart.map((line) => (
              <div key={line.item_id} className="flex items-center justify-between border-b border-gray-100 pb-3">
                <div className="flex-1">
                  <p className="font-medium text-gray-900">{line.name}</p>
                  <p className="text-sm text-gray-500">{formatCurrency(line.unit_price)} each</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => updateQty(line.item_id, -1)}
                    className="rounded-md border border-gray-300 px-2 py-1 text-sm hover:bg-gray-100"
                  >
                    −
                  </button>
                  <span className="w-6 text-center text-sm font-medium">{line.qty}</span>
                  <button
                    type="button"
                    onClick={() => updateQty(line.item_id, 1)}
                    className="rounded-md border border-gray-300 px-2 py-1 text-sm hover:bg-gray-100"
                  >
                    +
                  </button>
                </div>
                <div className="ml-4 text-right">
                  <p className="text-sm font-medium text-gray-900">
                    {formatCurrency(line.qty * line.unit_price)}
                  </p>
                  <button
                    type="button"
                    onClick={() => removeLine(line.item_id)}
                    className="text-xs text-red-600 hover:underline"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="mt-6 space-y-2 border-t border-gray-100 pt-4 text-sm">
          <div className="flex justify-between text-gray-600">
            <span>Subtotal</span>
            <span>{formatCurrency(subtotal)}</span>
          </div>
          <div className="flex justify-between text-gray-600">
            <span>Tax ({(TAX_RATE * 100).toFixed(0)}%)</span>
            <span>{formatCurrency(tax)}</span>
          </div>
          <div className="flex justify-between text-gray-600">
            <span>Discount</span>
            <span>{formatCurrency(discount)}</span>
          </div>
          <div className="flex justify-between text-lg font-semibold text-gray-900">
            <span>Total</span>
            <span>{formatCurrency(total)}</span>
          </div>
        </div>

        {createOrder.error && (
          <p className="mt-4 text-sm text-red-600" role="alert">
            Sale failed: {createOrder.error.message}
          </p>
        )}

        {success && (
          <p className="mt-4 text-sm text-green-600" role="status">
            {success}
          </p>
        )}

        <button
          type="button"
          disabled={cart.length === 0 || createOrder.isPending}
          onClick={handleCompleteSale}
          className="mt-4 w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-50"
        >
          {createOrder.isPending ? 'Processing…' : 'Complete Sale'}
        </button>
      </aside>
    </div>
  )
}
