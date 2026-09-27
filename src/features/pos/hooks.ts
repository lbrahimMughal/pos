import { STAFF_PERFORMANCE_KEY, useActiveShift } from '../staff/hooks'
import { CUSTOMER_HISTORY_KEY, LOYALTY_HISTORY_KEY, type Customer } from '../customers/hooks'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useActiveLocation } from '../locations/useActiveLocation'
import { DEMO_TENANT_ID } from '../../lib/constants'
import { supabase } from '../../lib/supabase'

export interface Variant {
  id: string
  item_id: string
  variant_attributes: Record<string, string>
  sku: string | null
  barcode: string | null
  price_delta: number
  is_active: boolean
  stock: number
}

export interface Item {
  id: string
  name: string
  price: number
  barcode: string | null
  is_active: boolean
  categories: { name: string } | null
  stock: number
  variants: Variant[]
}

export interface CartLine {
  pricing?: QuoteLine
  id: string
  item_id: string
  variant_id?: string
  name: string
  variant_name?: string
  qty: number
  unit_price: number
  discount_amount?: number
}

export type PaymentMethod = 'cash' | 'card' | 'other' | 'gift_card'

export interface PaymentInput {
  method: PaymentMethod
  amount: number
  gift_card_code?: string
}

export interface CreateOrderInput {
  pointsRedeemed?: number
  customerId?: string | null
  cart: Array<{
    item_id: string
    variant_id?: string
    qty: number
    unit_price: number
    discount_amount?: number
  }>
  payments: PaymentInput[]
  orderDiscount?: number
  discountReason?: string | null
}

export type HoldOrderInput = Omit<CreateOrderInput, 'payments' | 'pointsRedeemed'>

export interface QuoteLine {
  variant_id: string | null
  unit_price: number
  list_unit_price: number
  qty: number
  discount_amount: number
  pricing_tier_id: string | null
  tier_name: string | null
  override_type: 'percent_off' | 'fixed_price' | null
  override_value: number | null
  item_id: string
  line_subtotal: number
  tax_rate: number
  line_tax: number
}

export interface QuoteResult {
  points_earned: number
  points_redeemed: number
  loyalty_discount: number
  order_discount: number
  subtotal: number
  tax: number
  total: number
  lines: QuoteLine[]
}

export interface HeldOrderItem {
  modifiers: { pricing?: QuoteLine } | null
  id: string
  order_id: string
  item_id: string
  variant_id: string | null
  qty: number
  unit_price: number
  discount_amount: number
  items: { name: string } | null
  item_variants: { variant_attributes: Record<string, string> } | null
}

export interface HeldOrder {
  customer_id: string | null
  customers: Customer | null
  id: string
  status: string
  subtotal: number
  tax: number
  discount: number
  total: number
  discount_reason: string | null
  created_at: string
  order_items: HeldOrderItem[]
}

const HELD_ORDERS_KEY = ['held-orders', DEMO_TENANT_ID]

export function useItems() {
  const { activeLocationId } = useActiveLocation()

  return useQuery<Item[]>({
    queryKey: ['items', DEMO_TENANT_ID, activeLocationId],
    queryFn: async () => {
      if (!activeLocationId) throw new Error('No active location selected')

      const [
        { data: items, error: itemsError },
        { data: variants, error: variantsError },
        { data: stockRows, error: stockError },
      ] = await Promise.all([
        supabase
          .from('items')
          .select('*, categories(name)')
          .eq('tenant_id', DEMO_TENANT_ID)
          .eq('is_active', true)
          .order('name'),
        supabase
          .from('item_variants')
          .select('*')
          .eq('tenant_id', DEMO_TENANT_ID)
          .eq('is_active', true)
          .order('created_at', { ascending: true }),
        supabase
          .from('item_stock_levels')
          .select('item_id, variant_id, qty')
          .eq('tenant_id', DEMO_TENANT_ID)
          .eq('location_id', activeLocationId),
      ])

      if (itemsError) throw itemsError
      if (variantsError) throw variantsError
      if (stockError) throw stockError

      const baseStock = new Map<string, number>()
      const variantStock = new Map<string, number>()
      stockRows?.forEach((row) => {
        const qty = Number(row.qty)
        if (row.variant_id === null) {
          baseStock.set(row.item_id, qty)
        } else {
          variantStock.set(row.variant_id, qty)
        }
      })

      const variantsByItem = new Map<string, Variant[]>()
      variants?.forEach((v) => {
        const list = variantsByItem.get(v.item_id) ?? []
        list.push({
          ...v,
          variant_attributes: (v.variant_attributes ?? {}) as Record<string, string>,
          stock: variantStock.get(v.id) ?? 0,
        })
        variantsByItem.set(v.item_id, list)
      })

      return (items ?? []).map((item) => ({
        ...item,
        stock: baseStock.get(item.id) ?? 0,
        variants: variantsByItem.get(item.id) ?? [],
      })) as Item[]
    },
    enabled: !!activeLocationId,
    staleTime: 30_000,
  })
}

export function useQuoteOrder(cart: CartLine[], orderDiscount: number, customerId: string | null = null, pointsRedeemed = 0) {
  return useQuery<QuoteResult>({
    queryKey: ['quote', DEMO_TENANT_ID, JSON.stringify(cart), orderDiscount, customerId, pointsRedeemed],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('quote_sale_order', {
        p_tenant_id: DEMO_TENANT_ID,
        p_cart: cart.map((line) => ({
          item_id: line.item_id,
          variant_id: line.variant_id,
          qty: line.qty,
          unit_price: line.unit_price,
          discount_amount: line.discount_amount ?? 0,
        })),
        p_order_discount: orderDiscount,
        p_customer_id: customerId,
        p_points_redeemed: pointsRedeemed,
      })

      if (error) throw error
      return data as QuoteResult
    },
    enabled: cart.length > 0,
    staleTime: 0,
  })
}

export function useCreateOrder() {
  const queryClient = useQueryClient()
  const { activeLocationId, cashierId } = useActiveLocation()
  const activeShift = useActiveShift(activeLocationId)

  return useMutation<string, Error, CreateOrderInput>({
    mutationFn: async ({ cart, payments, orderDiscount = 0, discountReason = null, customerId = null, pointsRedeemed = 0 }) => {
      const locationId = activeLocationId
      if (!locationId) throw new Error('No active location selected')
      const fresh = await activeShift.refetch()
      if (fresh.error) throw fresh.error
      const shiftId = fresh.data?.id ?? null
      const staffId = cashierId === undefined ? fresh.data?.staff_id ?? null : cashierId

      const { data, error } = await supabase.rpc('create_sale_order', {
        p_tenant_id: DEMO_TENANT_ID,
        p_location_id: locationId,
        p_staff_id: staffId,
        p_shift_id: shiftId,
        p_cart: cart.map((line) => ({
          item_id: line.item_id,
          variant_id: line.variant_id,
          qty: line.qty,
          unit_price: line.unit_price,
          discount_amount: line.discount_amount ?? 0,
        })) as Record<string, unknown>[],
        p_order_discount: orderDiscount,
        p_discount_reason: discountReason,
        p_customer_id: customerId,
        p_points_redeemed: pointsRedeemed,
        p_payments: payments as unknown as Record<string, unknown>[],
      })

      if (error) throw error
      return data as string
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: STAFF_PERFORMANCE_KEY })
      queryClient.invalidateQueries({ queryKey: ['shift-close'] })
      queryClient.invalidateQueries({ queryKey: CUSTOMER_HISTORY_KEY })
      queryClient.invalidateQueries({ queryKey: LOYALTY_HISTORY_KEY })
      queryClient.invalidateQueries({ queryKey: ['customers', DEMO_TENANT_ID] })
      queryClient.invalidateQueries({ queryKey: ['customer', DEMO_TENANT_ID] })
      queryClient.invalidateQueries({ queryKey: ['items', DEMO_TENANT_ID] })
    },
  })
}

export function useHoldOrder() {
  const queryClient = useQueryClient()
  const { activeLocationId, cashierId } = useActiveLocation()
  const activeShift = useActiveShift(activeLocationId)

  return useMutation<string, Error, HoldOrderInput>({
    mutationFn: async ({ cart, orderDiscount = 0, discountReason = null, customerId = null }) => {
      const locationId = activeLocationId
      if (!locationId) throw new Error('No active location selected')
      const fresh = await activeShift.refetch()
      if (fresh.error) throw fresh.error
      const shiftId = fresh.data?.id ?? null
      const staffId = cashierId === undefined ? fresh.data?.staff_id ?? null : cashierId

      const { data, error } = await supabase.rpc('hold_order', {
        p_tenant_id: DEMO_TENANT_ID,
        p_location_id: locationId,
        p_staff_id: staffId,
        p_shift_id: shiftId,
        p_cart: cart.map((line) => ({
          item_id: line.item_id,
          variant_id: line.variant_id,
          qty: line.qty,
          unit_price: line.unit_price,
          discount_amount: line.discount_amount ?? 0,
        })) as Record<string, unknown>[],
        p_order_discount: orderDiscount,
        p_discount_reason: discountReason,
        p_customer_id: customerId,
      })

      if (error) throw error
      return data as string
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['shift-close'] })
      queryClient.invalidateQueries({ queryKey: CUSTOMER_HISTORY_KEY })
      queryClient.invalidateQueries({ queryKey: LOYALTY_HISTORY_KEY })
      queryClient.invalidateQueries({ queryKey: ['customers', DEMO_TENANT_ID] })
      queryClient.invalidateQueries({ queryKey: ['customer', DEMO_TENANT_ID] })
      queryClient.invalidateQueries({ queryKey: HELD_ORDERS_KEY })
    },
  })
}

export function useHeldOrders() {
  return useQuery<HeldOrder[]>({
    queryKey: HELD_ORDERS_KEY,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('orders')
        .select('*, customers!orders_customer_id_fkey(*), order_items(*, items(name), item_variants(variant_attributes))')
        .eq('tenant_id', DEMO_TENANT_ID)
        .eq('status', 'held')
        .order('created_at', { ascending: false })

      if (error) throw error
      return (data ?? []) as HeldOrder[]
    },
  })
}

export function useResumeOrder() {
  const queryClient = useQueryClient()

  return useMutation<string, Error, { orderId: string; payments: PaymentInput[] }>({
    mutationFn: async ({ orderId, payments }) => {
      const { data, error } = await supabase.rpc('resume_and_complete_held_order', {
        p_order_id: orderId,
        p_payments: payments as unknown as Record<string, unknown>[],
      })

      if (error) throw error
      return data as string
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: STAFF_PERFORMANCE_KEY })
      queryClient.invalidateQueries({ queryKey: ['shift-close'] })
      queryClient.invalidateQueries({ queryKey: CUSTOMER_HISTORY_KEY })
      queryClient.invalidateQueries({ queryKey: LOYALTY_HISTORY_KEY })
      queryClient.invalidateQueries({ queryKey: ['customers', DEMO_TENANT_ID] })
      queryClient.invalidateQueries({ queryKey: ['customer', DEMO_TENANT_ID] })
      queryClient.invalidateQueries({ queryKey: HELD_ORDERS_KEY })
      queryClient.invalidateQueries({ queryKey: ['items', DEMO_TENANT_ID] })
    },
  })
}

export function useCancelHeldOrder() {
  const queryClient = useQueryClient()

  return useMutation<void, Error, string>({
    mutationFn: async (orderId) => {
      const { error } = await supabase.rpc('cancel_held_order', { p_order_id: orderId })
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['shift-close'] })
      queryClient.invalidateQueries({ queryKey: CUSTOMER_HISTORY_KEY })
      queryClient.invalidateQueries({ queryKey: LOYALTY_HISTORY_KEY })
      queryClient.invalidateQueries({ queryKey: ['customers', DEMO_TENANT_ID] })
      queryClient.invalidateQueries({ queryKey: ['customer', DEMO_TENANT_ID] })
      queryClient.invalidateQueries({ queryKey: HELD_ORDERS_KEY })
    },
  })
}

// Item-card display uses the same server pricing function as checkout.
export function useCatalogPrices(items: Item[] | undefined, customerId: string | null, tierId: string | null) {
  const catalog = (items ?? []).flatMap(item => [
    { item_id: item.id, qty: 1 },
    ...item.variants.map(variant => ({ item_id: item.id, variant_id: variant.id, qty: 1 })),
  ])
  return useQuery<QuoteLine[]>({
    queryKey: ['catalog-prices', DEMO_TENANT_ID, customerId, tierId, catalog],
    enabled: !!customerId && !!tierId && catalog.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('quote_sale_order', {
        p_tenant_id: DEMO_TENANT_ID, p_customer_id: customerId, p_cart: catalog,
        p_order_discount: 0, p_points_redeemed: 0,
      })
      if (error) throw error
      return (data as QuoteResult).lines
    },
  })
}
