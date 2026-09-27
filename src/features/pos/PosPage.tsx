import { useActiveLocation } from '../locations/useActiveLocation'
import { useActiveShift, useStaff } from '../staff/hooks'
import TierPrice from './TierPrice'
import { useGiftCardLookup, type GiftCard } from '../gift-cards/hooks'
import CustomerPicker from '../customers/CustomerPicker'
import { useCustomer, type Customer } from '../customers/hooks'
import ReceiptLoyalty from '../customers/ReceiptLoyalty'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'

import { useTenant } from '../branding/hooks'
import { useBarcodeScanner } from '../../lib/barcodeScanner'
import type { CartLine, HeldOrder, Item, PaymentMethod, PaymentInput, QuoteResult, QuoteLine, Variant } from './hooks'
import {
  useCatalogPrices,
  useCancelHeldOrder,
  useCreateOrder,
  useHeldOrders,
  useHoldOrder,
  useItems,
  useQuoteOrder,
  useResumeOrder,
} from './hooks'

function formatCurrency(amount: number) {
  return `Rs ${amount.toFixed(2)}`
}

function parseAmount(value: string): number {
  const n = Number.parseFloat(value)
  return Number.isFinite(n) ? n : 0
}

function useDebounce<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(t)
  }, [value, delay])
  return debounced
}

interface PaymentLineState {
  id: string
  method: PaymentMethod
  amount: string
  giftCardCode?: string
  giftCard?: GiftCard | null
}

interface ReceiptData {
  orderId: string
  createdAt: string
  cart: CartLine[]
  subtotal: number
  tax: number
  total: number
  orderDiscount: number
  loyaltyDiscount: number
  discountReason: string
  payments: PaymentInput[]
}

export default function PosPage() {
  const { activeLocationId, cashierId } = useActiveLocation()
  const checkoutShift = useActiveShift(activeLocationId)
  const roster = useStaff()
  const ringingStaffId = cashierId === undefined ? checkoutShift.data?.staff_id : cashierId
  const { data: items, isLoading, error: itemsError } = useItems()
  const createOrder = useCreateOrder()
  const holdOrder = useHoldOrder()
  const heldOrders = useHeldOrders()
  const resumeOrder = useResumeOrder()
  const cancelHeld = useCancelHeldOrder()
  const { data: tenant } = useTenant()

  const [customer, setCustomer] = useState<Customer | null>(null)
  const [pointsInput, setPointsInput] = useState('')
  const customerQuery = useCustomer(customer?.id ?? null)
  const pointsRedeemed = pointsInput === '' ? 0 : Number(pointsInput)
  const pointsValid = Number.isSafeInteger(pointsRedeemed) && pointsRedeemed >= 0 && pointsRedeemed <= (customerQuery.data?.loyalty_points ?? 0)
  const changeCustomer = (next: Customer | null) => { setCustomer(next); setPointsInput('') }
  const [cart, setCart] = useState<CartLine[]>([])
  const [orderDiscountInput, setOrderDiscountInput] = useState('')
  const [discountReason, setDiscountReason] = useState('')
  const [isPaymentOpen, setIsPaymentOpen] = useState(false)
  const [payments, setPayments] = useState<PaymentLineState[]>([])
  const [receipt, setReceipt] = useState<ReceiptData | null>(null)
  const [heldOrderId, setHeldOrderId] = useState<string | null>(null)
  const [showHeldDrawer, setShowHeldDrawer] = useState(false)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [variantPickerItem, setVariantPickerItem] = useState<Item | null>(null)

  const tierId = (customerQuery.data ?? customer)?.pricing_tier_id ?? null
  const catalogPrices = useCatalogPrices(items, customer?.id ?? null, tierId)
  const catalogPending = !!tierId && (catalogPrices.isPending || catalogPrices.isFetching)
  const catalogBlocked = !!tierId && (catalogPending || !!catalogPrices.error)

  const debouncedCart = useDebounce(cart, 300)
  const debouncedOrderDiscount = useDebounce(parseAmount(orderDiscountInput), 300)

  const quote = useQuoteOrder(debouncedCart, debouncedOrderDiscount, customer?.id ?? null, Number.isSafeInteger(pointsRedeemed) ? pointsRedeemed : -1)
  const savedHeldOrder = heldOrders.data?.find(order => order.id === heldOrderId)
  const displayQuote: QuoteResult | null = savedHeldOrder ? {
    subtotal: savedHeldOrder.subtotal, tax: savedHeldOrder.tax, total: savedHeldOrder.total,
    order_discount: savedHeldOrder.discount, loyalty_discount: 0, points_redeemed: 0, points_earned: 0, lines: [],
  } : quote.data ?? null
  const quoteReady = !!savedHeldOrder || (cart.length > 0 && cart === debouncedCart
    && parseAmount(orderDiscountInput) === debouncedOrderDiscount && pointsValid
    && !!quote.data && !quote.isFetching && !quote.error)

  const displayCart = cart.map((line, index) => {
    const pricing = heldOrderId ? line.pricing : quoteReady ? displayQuote?.lines[index] : undefined
    return { ...line, unit_price: pricing?.unit_price ?? line.unit_price, pricing }
  })

  const { stockByItemId, variantStockById } = useMemo(() => {
    const itemMap = new Map<string, number>()
    const variantMap = new Map<string, number>()
    items?.forEach((item) => {
      itemMap.set(item.id, item.stock)
      item.variants.forEach((variant) => variantMap.set(variant.id, variant.stock))
    })
    return { stockByItemId: itemMap, variantStockById: variantMap }
  }, [items])

  const addBaseItemToCart = (item: Item) => {
    const stock = stockByItemId.get(item.id) ?? 0
    if (stock <= 0 || heldOrderId || catalogBlocked) return

    setCart((prev) => {
      const existing = prev.find((line) => line.item_id === item.id && !line.variant_id)
      if (existing) {
        return prev.map((line) =>
          line.item_id === item.id && !line.variant_id
            ? { ...line, qty: Math.min(line.qty + 1, stock) }
            : line,
        )
      }
      return [
        ...prev,
        {
          id: crypto.randomUUID(),
          item_id: item.id,
          name: item.name,
          qty: 1,
          unit_price: item.price,
          discount_amount: 0,
        },
      ]
    })
  }

  const addVariantToCart = (item: Item, variant: Variant) => {
    if (variant.stock <= 0 || heldOrderId || catalogBlocked) return

    const variantName = formatVariantName(variant.variant_attributes)
    setCart((prev) => {
      const existing = prev.find((line) => line.variant_id === variant.id)
      if (existing) {
        return prev.map((line) =>
          line.variant_id === variant.id
            ? { ...line, qty: Math.min(line.qty + 1, variant.stock) }
            : line,
        )
      }
      return [
        ...prev,
        {
          id: crypto.randomUUID(),
          item_id: item.id,
          variant_id: variant.id,
          name: item.name,
          variant_name: variantName,
          qty: 1,
          unit_price: item.price + variant.price_delta,
          discount_amount: 0,
        },
      ]
    })
    setVariantPickerItem(null)
  }

  const handleItemClick = (item: Item) => {
    if (heldOrderId || catalogBlocked) return
    if (item.variants.length > 0) {
      setVariantPickerItem(item)
      return
    }
    addBaseItemToCart(item)
  }

  const handleScan = (code: string) => {
      const allItems = items ?? []

      // Variant barcode lookup first — a variant barcode should win over the base item barcode.
      for (const item of allItems) {
        const variant = item.variants.find((v: Variant) => v.barcode === code)
        if (variant) {
          if (variant.stock <= 0) {
            setStatusMessage(`Out of stock: ${item.name} (${formatVariantName(variant.variant_attributes)})`)
            return
          }
          addVariantToCart(item, variant)
          setStatusMessage(null)
          return
        }
      }

      // Base item barcode lookup.
      const item = allItems.find((i: Item) => i.barcode === code)
      if (item) {
        if (item.variants.length > 0) {
          setVariantPickerItem(item)
          setStatusMessage(null)
          return
        }
        if (item.stock <= 0) {
          setStatusMessage(`Out of stock: ${item.name}`)
          return
        }
        addBaseItemToCart(item)
        setStatusMessage(null)
        return
      }

      setStatusMessage(`Unknown barcode: ${code}`)
  }

  useBarcodeScanner(handleScan, !isPaymentOpen && !showHeldDrawer && !variantPickerItem && !heldOrderId && !catalogBlocked)

  const lineStock = (line: CartLine) =>
    line.variant_id ? variantStockById.get(line.variant_id) ?? 0 : stockByItemId.get(line.item_id) ?? 0

  const updateQty = (lineId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((line) => {
          if (line.id !== lineId) return line
          const stock = lineStock(line)
          const nextQty = Math.max(0, Math.min(line.qty + delta, stock))
          return { ...line, qty: nextQty }
        })
        .filter((line) => line.qty > 0),
    )
  }

  const updateLineDiscount = (lineId: string, value: string) => {
    const amount = Math.max(0, parseAmount(value))
    setCart((prev) =>
      prev.map((line) =>
        line.id === lineId ? { ...line, discount_amount: amount } : line,
      ),
    )
  }

  const removeLine = (lineId: string) => {
    setCart((prev) => prev.filter((line) => line.id !== lineId))
  }

  const clearSaleState = () => {
    changeCustomer(null)
    setCart([])
    setOrderDiscountInput('')
    setDiscountReason('')
    setPayments([])
    setIsPaymentOpen(false)
    setHeldOrderId(null)
  }

  const loadHeldOrderIntoCart = (order: HeldOrder) => {
    changeCustomer(order.customers)
    setCart(
      order.order_items.map((oi) => {
        const variantName = oi.item_variants?.variant_attributes
          ? formatVariantName(oi.item_variants.variant_attributes)
          : undefined
        return {
          id: crypto.randomUUID(),
          item_id: oi.item_id,
          variant_id: oi.variant_id ?? undefined,
          name: oi.items?.name ?? 'Unknown item',
          variant_name: variantName,
          qty: Number(oi.qty),
          unit_price: Number(oi.unit_price),
          pricing: oi.modifiers?.pricing,
          discount_amount: Number(oi.discount_amount),
        }
      }),
    )
    setOrderDiscountInput(order.discount ? String(order.discount) : '')
    setDiscountReason(order.discount_reason ?? '')
    setHeldOrderId(order.id)
    setShowHeldDrawer(false)
    setStatusMessage(null)
  }

  const handleHoldOrder = () => {
    if (cart.length === 0 || pointsRedeemed > 0 || !quoteReady) return
    setStatusMessage(null)

    holdOrder.mutate(
      {
        cart,
        orderDiscount: debouncedOrderDiscount,
        discountReason: discountReason || null,
        customerId: customer?.id ?? null,
      },
      {
        onSuccess: () => {
          clearSaleState()
          setStatusMessage('Order held')
        },
      },
    )
  }

  const handleResume = (order: HeldOrder) => {
    if (cart.length > 0 && !window.confirm('Replace the current cart with this held order?')) {
      return
    }
    loadHeldOrderIntoCart(order)
  }

  const handleCancelHeld = (order: HeldOrder) => {
    if (!window.confirm('Cancel this held order? It will be marked as voided.')) return
    cancelHeld.mutate(order.id)
  }

  const openPayment = () => {
    if (cart.length === 0 || !displayQuote || !quoteReady) return
    setIsPaymentOpen(true)
    setPayments([
      { id: crypto.randomUUID(), method: 'cash', amount: displayQuote.total.toFixed(2) },
    ])
    createOrder.reset()
    resumeOrder.reset()
  }

  const closePayment = () => {
    setIsPaymentOpen(false)
  }

  const addPaymentLine = () => {
    setPayments((prev) => [...prev, { id: crypto.randomUUID(), method: 'cash', amount: '' }])
  }

  const removePaymentLine = (id: string) => {
    setPayments((prev) => prev.filter((p) => p.id !== id))
  }

  const updatePayment = (id: string, patch: Partial<PaymentLineState>) => {
    setPayments((prev) =>
      prev.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    )
  }

  // Store the looked-up card on the line; cap an already-entered amount at the balance.
  const handleGiftCardResolved = useCallback((id: string, card: GiftCard | null | undefined) => {
    setPayments((prev) => {
      const line = prev.find((p) => p.id === id)
      if (!line || line.giftCard === card) return prev
      const capped = card && parseAmount(line.amount) > card.balance ? card.balance.toFixed(2) : line.amount
      return prev.map((p) => (p.id === id ? { ...p, giftCard: card, amount: capped } : p))
    })
  }, [])

  const paymentTotal = useMemo(
    () => payments.reduce((sum, p) => sum + parseAmount(p.amount), 0),
    [payments],
  )
  const totalDue = displayQuote?.total ?? 0
  const remaining = totalDue - paymentTotal
  const isBalanced = payments.length > 0 && Math.abs(remaining) <= 0.01
  const giftCardLinesValid = payments.every((p) => {
    if (p.method !== 'gift_card') return true
    const amount = parseAmount(p.amount)
    return !!p.giftCard && p.giftCard.is_active && amount > 0 && amount <= p.giftCard.balance
  })

  const buildReceiptFromQuote = (orderId: string, paymentInputs: PaymentInput[]): ReceiptData => ({
    orderId,
    createdAt: new Date().toLocaleString(),
    cart: displayCart.map(line => ({ ...line })),
    subtotal: displayQuote!.subtotal,
    tax: displayQuote!.tax,
    total: displayQuote!.total,
    orderDiscount: debouncedOrderDiscount,
    loyaltyDiscount: displayQuote!.loyalty_discount,
    discountReason,
    payments: paymentInputs,
  })

  const handleConfirmPayment = () => {
    if (!isBalanced || !displayQuote || !quoteReady) return

    const paymentInputs: PaymentInput[] = payments
      .filter((p) => parseAmount(p.amount) > 0)
      .map((p) => ({
        method: p.method,
        amount: parseAmount(p.amount),
        ...(p.method === 'gift_card' && p.giftCardCode?.trim()
          ? { gift_card_code: p.giftCardCode.trim() }
          : {}),
      }))

    if (heldOrderId) {
      resumeOrder.mutate(
        { orderId: heldOrderId, payments: paymentInputs },
        {
          onSuccess: (orderId) => {
            const order = heldOrders.data?.find((o) => o.id === heldOrderId)
            setReceipt({
              orderId,
              createdAt: order ? new Date(order.created_at).toLocaleString() : new Date().toLocaleString(),
              cart: displayCart.map(line => ({ ...line })),
              subtotal: order?.subtotal ?? displayQuote.subtotal,
              tax: order?.tax ?? displayQuote.tax,
              total: order?.total ?? displayQuote.total,
              orderDiscount: order?.discount ?? debouncedOrderDiscount,
              loyaltyDiscount: 0,
              discountReason: order?.discount_reason ?? discountReason,
              payments: paymentInputs,
            })
            clearSaleState()
          },
        },
      )
      return
    }

    createOrder.mutate(
      {
        cart,
        payments: paymentInputs,
        orderDiscount: debouncedOrderDiscount,
        discountReason: discountReason || null,
        customerId: customer?.id ?? null,
        pointsRedeemed,
      },
      {
        onSuccess: (orderId) => {
          setReceipt(buildReceiptFromQuote(orderId, paymentInputs))
          clearSaleState()
        },
      },
    )
  }

  const handleNewSale = () => {
    setReceipt(null)
    clearSaleState()
  }

  const businessName = tenant?.settings?.display_name || tenant?.name || 'Store'
  const activeMutationError = createOrder.error || holdOrder.error || resumeOrder.error || cancelHeld.error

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
    <div className="flex h-full flex-col gap-4 bg-gray-50 p-4 lg:flex-row print:hidden">
      {/* Items grid */}
      <div className="flex-1">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xl font-semibold text-gray-900">Items</h2>
          <button
            type="button"
            data-testid="held-orders-button"
            onClick={() => setShowHeldDrawer(true)}
            className="relative rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100"
          >
            Held Orders
            {heldOrders.data && heldOrders.data.length > 0 && (
              <span data-testid="held-orders-badge" className="absolute -right-2 -top-2 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-xs text-white">
                {heldOrders.data.length}
              </span>
            )}
          </button>
        </div>

        {!!tierId && catalogPrices.error && <p role="alert" className="mb-3 text-red-600">Tier prices unavailable: {catalogPrices.error.message}</p>}
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
          {items?.map((item) => {
            const hasVariants = item.variants.length > 0
            const stock = hasVariants
              ? item.variants.reduce((sum, v) => sum + v.stock, 0)
              : stockByItemId.get(item.id) ?? 0
            const inCart = cart.find((line) => line.item_id === item.id && !line.variant_id)
            const outOfStock = stock <= 0

            return (
              <button
                key={item.id}
                type="button"
                disabled={outOfStock || !!heldOrderId || catalogBlocked}
                onClick={() => handleItemClick(item)}
                data-testid={`pos-item-${item.id}`}
                className={`rounded-lg border p-4 text-left shadow-sm transition ${
                  outOfStock
                    ? 'cursor-not-allowed border-gray-200 bg-gray-100 text-gray-400'
                    : 'border-gray-200 bg-white hover:border-blue-400 hover:shadow-md'
                }`}
              >
                <p className="font-medium text-gray-900" data-testid="pos-card-name">{item.name}</p>
                <p className="text-sm text-gray-500">{item.categories?.name ?? 'Uncategorized'}</p>
                <p className="mt-2 font-semibold text-gray-900" data-testid="pos-card-price"><TierPrice normalPrice={item.price} price={tierId ? catalogPrices.data?.find(price => price.item_id === item.id && !price.variant_id) : undefined} loading={catalogPending} /></p>
                <p className={`text-sm ${outOfStock ? 'text-red-500' : 'text-green-600'}`} data-testid="pos-card-stock">
                  {hasVariants ? `${item.variants.length} options` : `Stock: ${stock}`}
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

        {heldOrderId && (
          <p className="mb-3 rounded-md bg-blue-50 px-3 py-2 text-sm text-blue-700">
            Resuming held order. Saved prices are locked.
          </p>
        )}

        {cart.length === 0 ? (
          <p className="text-gray-500">Cart is empty.</p>
        ) : (
          <div className="space-y-3">
            {displayCart.map((line) => (
              <div key={line.id} data-testid={"cart-line-" + (line.variant_id ?? line.item_id)} className="flex flex-col gap-2 border-b border-gray-100 pb-3">
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <p className="font-medium text-gray-900">
                      {line.name}
                      {line.variant_name && <span className="ml-1 text-sm text-gray-500">({line.variant_name})</span>}
                    </p>
                    <p className="text-sm text-gray-500"><TierPrice normalPrice={line.unit_price} price={line.pricing} loading={!heldOrderId && !quoteReady} /> each</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!!heldOrderId}
                      onClick={() => updateQty(line.id, -1)}
                      className="rounded-md border border-gray-300 px-2 py-1 text-sm hover:bg-gray-100"
                    >
                      −
                    </button>
                    <span className="w-6 text-center text-sm font-medium">{line.qty}</span>
                    <button
                      type="button"
                      disabled={!!heldOrderId}
                      onClick={() => updateQty(line.id, 1)}
                      className="rounded-md border border-gray-300 px-2 py-1 text-sm hover:bg-gray-100"
                    >
                      +
                    </button>
                  </div>
                  <div className="ml-4 text-right">
                    <p className="text-sm font-medium text-gray-900">
                      {line.pricing ? formatCurrency(line.pricing.line_subtotal) : heldOrderId ? formatCurrency(line.qty * line.unit_price) : 'Updating...'}
                    </p>
                    <button
                      type="button"
                      disabled={!!heldOrderId}
                      onClick={() => removeLine(line.id)}
                      className="text-xs text-red-600 hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                </div>
                <label className="flex items-center gap-2 text-sm text-gray-600">
                  <span className="shrink-0">Line discount</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    disabled={!!heldOrderId}
                    value={line.discount_amount || ''}
                    onChange={(e) => updateLineDiscount(line.id, e.target.value)}
                    className="w-24 rounded-md border border-gray-300 px-2 py-1 text-sm"
                    placeholder="0.00"
                  />
                </label>
              </div>
            ))}
          </div>
        )}

        {cart.length > 0 && (
          <div className="mt-4 space-y-2">
            <label className="block text-sm text-gray-600">
              Order discount
              <input
                type="number"
                min="0"
                step="0.01"
                disabled={!!heldOrderId}
                value={orderDiscountInput}
                onChange={(e) => setOrderDiscountInput(e.target.value)}
                className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                placeholder="0.00"
              />
            </label>
            <label className="block text-sm text-gray-600">
              Discount reason <span className="text-gray-400">(optional)</span>
              <input
                type="text"
                disabled={!!heldOrderId}
                value={discountReason}
                onChange={(e) => setDiscountReason(e.target.value)}
                className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                placeholder="Manager override, loyalty, etc."
              />
            </label>
          </div>
        )}

        <CustomerPicker customer={customer} onChange={changeCustomer} disabled={!!heldOrderId || holdOrder.isPending} />
        {customer && <section className="mt-3 space-y-2 text-sm" aria-label="Loyalty redemption">
          {customerQuery.isPending ? <p>Loading points balance...</p> : customerQuery.error ? <p role="alert" className="text-red-600">{customerQuery.error.message}</p> : <p data-testid="pos-loyalty-balance">Points balance: {customerQuery.data.loyalty_points}</p>}
          {!heldOrderId && <label className="block">Redeem points
            <input type="number" min="0" step="1" max={customerQuery.data?.loyalty_points ?? 0}
              disabled={!customerQuery.data || holdOrder.isPending}
              value={pointsInput} onChange={e => { const value = e.target.value; const number = Number(value); setPointsInput(value === '' ? '' : String(Math.min(Math.max(0, Math.floor(number)), customerQuery.data?.loyalty_points ?? 0))) }}
              className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2" />
          </label>}
          {heldOrderId && <p className="text-gray-500">Points are earned when this held order completes. Redemption is available on new sales.</p>}
          {pointsRedeemed > 0 && <p className="text-gray-500">Complete this sale to redeem points, or clear redemption before holding it.</p>}
          {!heldOrderId && quoteReady && <p>Points to earn: {displayQuote?.points_earned ?? 0}</p>}
        </section>}
        {!heldOrderId && quote.error && <p role="alert" className="mt-2 text-sm text-red-600">{quote.error.message}</p>}

        <div className="mt-6 space-y-2 border-t border-gray-100 pt-4 text-sm">
          <div className="flex justify-between text-gray-600">
            <span>Subtotal</span>
            <span data-testid="cart-subtotal">{displayQuote ? formatCurrency(displayQuote.subtotal) : '—'}</span>
          </div>
          <div className="flex justify-between text-gray-600">
            <span>Tax</span>
            <span data-testid="cart-tax">{displayQuote ? formatCurrency(displayQuote.tax) : '—'}</span>
          </div>
          {debouncedOrderDiscount > 0 && (
            <div className="flex justify-between text-gray-600">
              <span>Discount</span>
              <span>-{formatCurrency(debouncedOrderDiscount)}</span>
            </div>
          )}
          {!!displayQuote?.loyalty_discount && <div className="flex justify-between text-gray-600"><span>Loyalty discount</span><span data-testid="loyalty-discount">-{formatCurrency(displayQuote.loyalty_discount)}</span></div>}
          <div className="flex justify-between text-lg font-semibold text-gray-900">
            <span>Total</span>
            <span data-testid="cart-total">{displayQuote ? formatCurrency(displayQuote.total) : cart.length > 0 ? 'Calculating…' : 'Rs 0.00'}</span>
          </div>
        </div>

        {activeMutationError && (
          <p className="mt-4 text-sm text-red-600" role="alert">
            {activeMutationError.message}
          </p>
        )}

        {statusMessage && (
          <p className="mt-4 text-sm text-green-600" role="status" data-testid="hold-status-message">
            {statusMessage}
          </p>
        )}

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            data-testid="hold-order-button"
            disabled={cart.length === 0 || !!heldOrderId || holdOrder.isPending || pointsRedeemed > 0 || !quoteReady}
            onClick={handleHoldOrder}
            className="flex-1 rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {holdOrder.isPending ? 'Holding…' : 'Hold Order'}
          </button>
          <button
            type="button"
            disabled={cart.length === 0 || !quoteReady || holdOrder.isPending}
            onClick={openPayment}
            className="flex-1 rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-50"
          >
            Complete Sale
          </button>
        </div>
      </aside>

      {/* Payment panel */}
      {isPaymentOpen && displayQuote && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4 print:hidden">
          <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-lg">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-semibold text-gray-900">Payment</h3>
              <button
                type="button"
                onClick={closePayment}
                className="text-sm text-gray-500 hover:text-gray-700"
              >
                Cancel
              </button>
            </div>

            <p className="mb-3 text-sm text-gray-600" data-testid="payment-attribution">{heldOrderId ? 'Held order: original staff and shift attribution retained.' : `Cashier: ${roster.data?.find(member => member.id === ringingStaffId)?.name ?? 'Unassigned'}. ${checkoutShift.isPending ? 'Checking shift...' : checkoutShift.error ? 'Shift lookup failed; retry before confirming.' : checkoutShift.data ? 'Current open shift will be attached.' : 'No open shift; sale will be unassigned to a shift.'}`}</p>
            <div className="mb-4 rounded-md bg-gray-50 p-3 text-center">
              <p className="text-sm text-gray-500">Total due</p>
              <p className="text-2xl font-bold text-gray-900" data-testid="payment-total-due">{formatCurrency(displayQuote.total)}</p>
            </div>

            <div className="space-y-3">
              {payments.map((payment) => (
                <div key={payment.id} className="space-y-2">
                  <div className="flex items-end gap-2">
                    <label className="flex-1 text-sm text-gray-600">
                      Method
                      <select
                        value={payment.method}
                        onChange={(e) => updatePayment(payment.id, { method: e.target.value as PaymentMethod, giftCardCode: undefined, giftCard: undefined })}
                        className="mt-1 block w-full rounded-md border border-gray-300 px-2 py-2 text-sm"
                      >
                        <option value="cash">Cash</option>
                        <option value="card">Card</option>
                        <option value="other">Other</option>
                        <option value="gift_card">Gift card</option>
                      </select>
                    </label>
                    <label className="flex-1 text-sm text-gray-600">
                      Amount
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        max={payment.method === 'gift_card' ? payment.giftCard?.balance : undefined}
                        value={payment.amount}
                        onChange={(e) => {
                          let value = e.target.value
                          if (payment.method === 'gift_card' && payment.giftCard) {
                            value = String(Math.min(parseAmount(value), payment.giftCard.balance))
                          }
                          updatePayment(payment.id, { amount: value })
                        }}
                        className="mt-1 block w-full rounded-md border border-gray-300 px-2 py-2 text-sm"
                        placeholder="0.00"
                      />
                    </label>
                    {payments.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removePaymentLine(payment.id)}
                        className="rounded-md border border-gray-300 px-3 py-2 text-sm text-red-600 hover:bg-gray-100"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  {payment.method === 'gift_card' && (
                    <GiftCardCodeInput
                      code={payment.giftCardCode ?? ''}
                      onCodeChange={(code) => updatePayment(payment.id, { giftCardCode: code, giftCard: undefined })}
                      onResolved={(card) => handleGiftCardResolved(payment.id, card)}
                    />
                  )}
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={addPaymentLine}
              className="mt-3 text-sm text-blue-600 hover:underline"
            >
              Add another payment
            </button>

            <div className="mt-4 rounded-md bg-gray-50 p-3 text-sm">
              <div className="flex justify-between text-gray-600">
                <span>Entered</span>
                <span data-testid="payment-entered">{formatCurrency(paymentTotal)}</span>
              </div>
              <div className="flex justify-between font-medium text-gray-900">
                <span>{remaining >= 0 ? 'Remaining' : 'Overpaid'}</span>
                <span data-testid="payment-remaining">{formatCurrency(Math.abs(remaining))}</span>
              </div>
            </div>

            {(createOrder.error || resumeOrder.error) && (
              <p className="mt-4 text-sm text-red-600" role="alert">
                {createOrder.error?.message || resumeOrder.error?.message}
              </p>
            )}

            <button
              type="button"
              data-testid="confirm-payment"
              disabled={!isBalanced || !giftCardLinesValid || !quoteReady || createOrder.isPending || resumeOrder.isPending}
              onClick={handleConfirmPayment}
              className="mt-4 w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-50"
            >
              {createOrder.isPending || resumeOrder.isPending ? 'Processing…' : 'Confirm Payment'}
            </button>
          </div>
        </div>
      )}

      {/* Held orders drawer */}
      {showHeldDrawer && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50 print:hidden" data-testid="held-orders-drawer">
          <div className="h-full w-full max-w-sm overflow-y-auto bg-white p-4 shadow-lg">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-semibold text-gray-900">Held Orders</h3>
              <button
                type="button"
                onClick={() => setShowHeldDrawer(false)}
                className="text-sm text-gray-500 hover:text-gray-700"
              >
                Close
              </button>
            </div>

            {heldOrders.isLoading ? (
              <p className="text-sm text-gray-500">Loading…</p>
            ) : heldOrders.error ? (
              <p className="text-sm text-red-600">Failed to load held orders</p>
            ) : !heldOrders.data || heldOrders.data.length === 0 ? (
              <p className="text-sm text-gray-500" data-testid="held-orders-empty">No held orders.</p>
            ) : (
              <div className="space-y-3">
                {heldOrders.data.map((order) => (
                  <div key={order.id} className="rounded-md border border-gray-200 p-3" data-testid={`held-order-${order.id}`}>
                    <div className="flex justify-between text-sm">
                      <span className="font-medium text-gray-900">
                        {new Date(order.created_at).toLocaleTimeString()}
                      </span>
                      <span className="font-semibold text-gray-900">{formatCurrency(order.total)}</span>
                    </div>
                    <p className="text-xs text-gray-500">
                      {order.order_items.length} item{order.order_items.length === 1 ? '' : 's'}
                    </p>
                    <div className="mt-2 flex gap-2">
                      <button
                        type="button"
                        data-testid="held-order-resume"
                        onClick={() => handleResume(order)}
                        className="flex-1 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-white hover:bg-primary-dark"
                      >
                        Resume
                      </button>
                      <button
                        type="button"
                        data-testid="held-order-cancel"
                        onClick={() => handleCancelHeld(order)}
                        className="flex-1 rounded-md border border-gray-300 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-gray-100"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Variant picker */}
      {variantPickerItem && (
        <VariantPickerModal
          prices={tierId ? catalogPrices.data : undefined}
          pricingLoading={catalogPending}
          item={variantPickerItem}
          onSelect={(variant) => addVariantToCart(variantPickerItem, variant)}
          onClose={() => setVariantPickerItem(null)}
        />
      )}

      {/* Receipt */}
      {receipt &&
        createPortal(
          <>
            <style>{`
              @media print {
                body > *:not(.receipt-print-root) { display: none !important; }
                .receipt-print-root { display: block !important; position: static !important; background: white !important; }
                .receipt-no-print { display: none !important; }
              }
            `}</style>
            <div className="receipt-print-root fixed inset-0 z-50 flex flex-col items-center overflow-y-auto bg-white p-6 print:static" data-testid="receipt-panel">
              <div className="w-full max-w-sm rounded-lg border border-gray-200 bg-white p-6 shadow-sm print:border-none print:shadow-none">
                <div className="text-center">
                  <h2 className="text-xl font-bold text-gray-900">{businessName}</h2>
                  <p className="text-sm text-gray-500">{receipt.createdAt}</p>
                  <p className="mt-1 text-xs text-gray-400">Order: {receipt.orderId.slice(0, 8)}</p>
                </div>

                <div className="mt-6 space-y-2 border-t border-gray-100 pt-4 text-sm">
                  {receipt.cart.map((line) => {
                    const gross = line.qty * line.unit_price
                    const net = line.pricing?.line_subtotal ?? gross - (line.discount_amount || 0)
                    return (
                      <div key={line.id} className="flex justify-between">
                        <div className="flex-1">
                          <p className="font-medium text-gray-900">{line.name}</p>
                          {line.pricing?.tier_name && <p className="text-xs text-primary">{line.pricing.tier_name} pricing</p>}
                          <p className="text-xs text-gray-500">
                            {line.qty} x {formatCurrency(line.unit_price)}
                            {(line.discount_amount || 0) > 0 && ` − disc ${formatCurrency(line.discount_amount || 0)}`}
                          </p>
                        </div>
                        <span className="text-gray-900">{formatCurrency(net)}</span>
                      </div>
                    )
                  })}
                </div>

                <div className="mt-4 space-y-1 border-t border-gray-100 pt-4 text-sm">
                  <div className="flex justify-between text-gray-600">
                    <span>Subtotal</span>
                    <span>{formatCurrency(receipt.subtotal)}</span>
                  </div>
                  {receipt.orderDiscount > 0 && (
                    <div className="flex justify-between text-gray-600">
                      <span>Order discount {receipt.discountReason ? `(${receipt.discountReason})` : ''}</span>
                      <span>-{formatCurrency(receipt.orderDiscount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-gray-600">
                    <span>Tax</span>
                    <span>{formatCurrency(receipt.tax)}</span>
                  </div>
                  {receipt.loyaltyDiscount > 0 && <div className="flex justify-between text-gray-600"><span>Loyalty discount</span><span>-{formatCurrency(receipt.loyaltyDiscount)}</span></div>}
                  <div className="flex justify-between text-lg font-semibold text-gray-900">
                    <span>Total</span>
                    <span>{formatCurrency(receipt.total)}</span>
                  </div>
                </div>

                <div className="mt-4 space-y-1 border-t border-gray-100 pt-4 text-sm">
                  <p className="font-medium text-gray-900">Payments</p>
                  {receipt.payments.map((p, i) => (
                    <div key={i} className="flex justify-between text-gray-600">
                      <span className="capitalize">{p.method === 'gift_card' ? 'Gift card' : p.method}</span>
                      <span>{formatCurrency(p.amount)}</span>
                    </div>
                  ))}
                </div>

                <ReceiptLoyalty orderId={receipt.orderId} />

                <div className="receipt-no-print mt-6 flex gap-3">
                  <button
                    type="button"
                    data-testid="receipt-print"
                    onClick={() => window.print()}
                    className="flex-1 rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark"
                  >
                    Print
                  </button>
                  <button
                    type="button"
                    data-testid="receipt-new-sale"
                    onClick={handleNewSale}
                    className="flex-1 rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100"
                  >
                    New Sale
                  </button>
                </div>
              </div>
            </div>
          </>,
          document.body,
        )}
    </div>
  )
}

function formatVariantName(attrs: Record<string, string>) {
  return Object.entries(attrs)
    .map(([k, v]) => `${k}: ${v}`)
    .join(', ')
}

// Debounced live lookup of the entered code; reports the resolved card (or null /
// undefined while unresolved) up so the parent can gate Confirm and cap the amount.
function GiftCardCodeInput({
  code,
  onCodeChange,
  onResolved,
}: {
  code: string
  onCodeChange: (code: string) => void
  onResolved: (card: GiftCard | null | undefined) => void
}) {
  const debounced = useDebounce(code.trim(), 300)
  const lookup = useGiftCardLookup(debounced)
  const card = lookup.data ?? null

  useEffect(() => {
    onResolved(debounced && !lookup.isPending ? card : undefined)
  }, [debounced, card, lookup.isPending, onResolved])

  return (
    <div className="space-y-1">
      <label className="block text-sm text-gray-600">
        Gift card code
        <input
          type="text"
          data-testid="gift-card-code-input"
          value={code}
          onChange={(e) => onCodeChange(e.target.value)}
          className="mt-1 block w-full rounded-md border border-gray-300 px-2 py-2 text-sm"
          placeholder="GC-…"
        />
      </label>
      {debounced && lookup.isPending && <p className="text-xs text-gray-500">Looking up card…</p>}
      {debounced && !lookup.isPending && lookup.error && (
        <p className="text-xs text-red-600" role="alert">Lookup failed: {lookup.error.message}</p>
      )}
      {debounced && !lookup.isPending && !lookup.error && !card && (
        <p className="text-xs text-red-600" role="alert">Gift card not found.</p>
      )}
      {card && !card.is_active && <p className="text-xs text-red-600" role="alert">Gift card is inactive.</p>}
      {card && card.is_active && (
        <p className="text-xs text-green-600" data-testid="gift-card-balance">Balance: {formatCurrency(card.balance)}</p>
      )}
    </div>
  )
}

function VariantPickerModal(props: {
  item: Item
  prices?: QuoteLine[]
  pricingLoading: boolean
  onSelect: (variant: Variant) => void
  onClose: () => void
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 print:hidden">
      <div className="w-full max-w-sm rounded-lg bg-white p-6 shadow-lg">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-semibold text-gray-900">{props.item.name}</h3>
          <button type="button" onClick={props.onClose} className="text-sm text-gray-500 hover:text-gray-700">
            Cancel
          </button>
        </div>
        <div className="space-y-2">
          {props.item.variants.map((variant) => {
            const outOfStock = variant.stock <= 0
            return (
              <button
                key={variant.id}
                type="button"
                disabled={outOfStock}
                onClick={() => props.onSelect(variant)}
                className={`flex w-full items-center justify-between rounded-md border p-3 text-left ${
                  outOfStock
                    ? 'cursor-not-allowed border-gray-200 bg-gray-100 text-gray-400'
                    : 'border-gray-200 bg-white hover:border-blue-400'
                }`}
              >
                <span className="font-medium text-gray-900">{formatVariantName(variant.variant_attributes)}</span>
                <span className="text-sm text-gray-600">
                  <TierPrice normalPrice={props.item.price + variant.price_delta} price={props.prices?.find(price => price.variant_id === variant.id)} loading={props.pricingLoading} /> · Stock {variant.stock}
                </span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
