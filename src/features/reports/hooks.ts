import { useQuery } from '@tanstack/react-query'

import { DEMO_TENANT_ID, LOW_STOCK_THRESHOLD } from '../../lib/constants'
import { supabase } from '../../lib/supabase'

export type ReportRange = 'today' | '7days' | '30days'

export interface SalesSummary {
  totalRevenue: number
  orderCount: number
  averageOrderValue: number
}

export interface TopItem {
  item_id: string
  name: string
  totalQty: number
  totalRevenue: number
}

export interface TopItemsResult {
  byQuantity: TopItem[]
  byRevenue: TopItem[]
}

export interface DailyRevenue {
  date: string // YYYY-MM-DD, local time
  revenue: number
}

// Start of the reporting range in local time: start of today, or N days back inclusive of today.
export function rangeStart(range: ReportRange): Date {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  if (range === '7days') start.setDate(start.getDate() - 6)
  if (range === '30days') start.setDate(start.getDate() - 29)
  return start
}

function localDateKey(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

const REPORTS_QUERY_KEY = ['reports', DEMO_TENANT_ID]

export function useSalesSummary(range: ReportRange) {
  return useQuery<SalesSummary>({
    queryKey: [...REPORTS_QUERY_KEY, 'summary', range],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('orders')
        .select('total')
        .eq('tenant_id', DEMO_TENANT_ID)
        .eq('status', 'completed')
        .gte('created_at', rangeStart(range).toISOString())

      if (error) throw error

      const orderCount = data?.length ?? 0
      const totalRevenue = (data ?? []).reduce((sum, row) => sum + Number(row.total), 0)
      return {
        totalRevenue,
        orderCount,
        averageOrderValue: orderCount > 0 ? totalRevenue / orderCount : 0,
      }
    },
    staleTime: 30_000,
  })
}

export function useTopItems(range: ReportRange) {
  return useQuery<TopItemsResult>({
    queryKey: [...REPORTS_QUERY_KEY, 'top-items', range],
    queryFn: async () => {
      // Embedded joins: PostgREST can't group here, so group in JS like the inventory hooks do.
      const { data, error } = await supabase
        .from('order_items')
        .select('item_id, qty, unit_price, items(name), orders!inner(tenant_id, status, created_at)')
        .eq('orders.tenant_id', DEMO_TENANT_ID)
        .eq('orders.status', 'completed')
        .gte('orders.created_at', rangeStart(range).toISOString())

      if (error) throw error

      type Row = {
        item_id: string
        qty: number
        unit_price: number
        items: { name: string } | null
      }

      const byItem = new Map<string, TopItem>()
      for (const row of (data ?? []) as unknown as Row[]) {
        const existing = byItem.get(row.item_id) ?? {
          item_id: row.item_id,
          name: row.items?.name ?? 'Unknown item',
          totalQty: 0,
          totalRevenue: 0,
        }
        existing.totalQty += Number(row.qty)
        existing.totalRevenue += Number(row.qty) * Number(row.unit_price)
        byItem.set(row.item_id, existing)
      }

      const all = [...byItem.values()]
      return {
        byQuantity: [...all].sort((a, b) => b.totalQty - a.totalQty).slice(0, 5),
        byRevenue: [...all].sort((a, b) => b.totalRevenue - a.totalRevenue).slice(0, 5),
      }
    },
    staleTime: 30_000,
  })
}

export function useSalesByDay(range: ReportRange) {
  return useQuery<DailyRevenue[]>({
    queryKey: [...REPORTS_QUERY_KEY, 'sales-by-day', range],
    queryFn: async () => {
      const start = rangeStart(range)
      const { data, error } = await supabase
        .from('orders')
        .select('total, created_at')
        .eq('tenant_id', DEMO_TENANT_ID)
        .eq('status', 'completed')
        .gte('created_at', start.toISOString())

      if (error) throw error

      const revenueByDate = new Map<string, number>()
      for (const row of data ?? []) {
        const key = localDateKey(new Date(row.created_at as string))
        revenueByDate.set(key, (revenueByDate.get(key) ?? 0) + Number(row.total))
      }

      // Fill every day in the range so the chart renders a continuous axis, including zero days.
      const today = new Date()
      const days: DailyRevenue[] = []
      for (const d = new Date(start); d <= today; d.setDate(d.getDate() + 1)) {
        const key = localDateKey(d)
        days.push({ date: key, revenue: revenueByDate.get(key) ?? 0 })
      }
      return days
    },
    staleTime: 30_000,
  })
}

export function useLowStockCount() {
  return useQuery<number>({
    queryKey: [...REPORTS_QUERY_KEY, 'low-stock-count'],
    queryFn: async () => {
      const [{ data: items, error: itemsError }, { data: stockRows, error: stockError }] = await Promise.all([
        supabase
          .from('items')
          .select('id, track_stock')
          .eq('tenant_id', DEMO_TENANT_ID)
          .eq('track_stock', true),
        supabase.from('item_stock_levels').select('item_id, qty').eq('tenant_id', DEMO_TENANT_ID),
      ])

      if (itemsError) throw itemsError
      if (stockError) throw stockError

      const stockByItem = new Map<string, number>()
      stockRows?.forEach((row) => {
        stockByItem.set(row.item_id, (stockByItem.get(row.item_id) ?? 0) + Number(row.qty))
      })

      // Same predicate as the inventory screen: no ledger rows means stock 0.
      return (items ?? []).filter(
        (item) => (stockByItem.get(item.id) ?? 0) < LOW_STOCK_THRESHOLD,
      ).length
    },
    staleTime: 30_000,
  })
}
