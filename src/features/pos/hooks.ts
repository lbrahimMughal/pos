import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { DEMO_TENANT_ID } from '../../lib/constants'
import { supabase } from '../../lib/supabase'

export interface Item {
  id: string
  name: string
  price: number
  is_active: boolean
  categories: { name: string } | null
  stock: number
}

export interface CartLine {
  item_id: string
  name: string
  qty: number
  unit_price: number
}

export interface OrderTotals {
  subtotal: number
  tax: number
  discount: number
  total: number
}

export function useItems() {
  return useQuery<Item[]>({
    queryKey: ['items', DEMO_TENANT_ID],
    queryFn: async () => {
      const [{ data: items, error: itemsError }, { data: ledger, error: ledgerError }] = await Promise.all([
        supabase
          .from('items')
          .select('*, categories(name)')
          .eq('tenant_id', DEMO_TENANT_ID)
          .eq('is_active', true)
          .order('name'),
        supabase
          .from('stock_ledger')
          .select('item_id, delta_qty')
          .eq('tenant_id', DEMO_TENANT_ID),
      ])

      if (itemsError) throw itemsError
      if (ledgerError) throw ledgerError

      const stockByItem = new Map<string, number>()
      ledger?.forEach((row) => {
        stockByItem.set(row.item_id, (stockByItem.get(row.item_id) ?? 0) + Number(row.delta_qty))
      })

      return (items ?? []).map((item) => ({
        ...item,
        stock: stockByItem.get(item.id) ?? 0,
      })) as Item[]
    },
    staleTime: 30_000,
  })
}

export function useCreateOrder() {
  const queryClient = useQueryClient()

  return useMutation<
    string,
    Error,
    { cart: Pick<CartLine, 'item_id' | 'qty' | 'unit_price'>[] } & OrderTotals
  >({
    mutationFn: async ({ cart, subtotal, tax, discount, total }) => {
      const { data, error } = await supabase.rpc('create_sale_order', {
        p_tenant_id: DEMO_TENANT_ID,
        p_cart: cart as unknown as Record<string, unknown>[],
        p_subtotal: subtotal,
        p_tax: tax,
        p_discount: discount,
        p_total: total,
      })

      if (error) throw error
      return data as string
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['items', DEMO_TENANT_ID] })
    },
  })
}
