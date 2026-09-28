import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { DEMO_TENANT_ID } from '../../lib/constants'
import { supabase } from '../../lib/supabase'
import { rangeStart, type ReportRange } from '../reports/hooks'

export const STAFF_PERFORMANCE_KEY = ['staff-performance', DEMO_TENANT_ID]

export function useStaffPerformance(range: ReportRange) {
  return useQuery({
    queryKey: [...STAFF_PERFORMANCE_KEY, range],
    staleTime: 0,
    refetchOnMount: 'always',
    refetchInterval: 15000,
    queryFn: async () => {
      const totals: Record<string, { salesCount: number; revenue: number }> = {}
      const start = rangeStart(range).toISOString()
      const end = new Date().toISOString()
      // Fetch every page; PostgREST otherwise silently caps sales at 1000.
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await supabase.from('orders')
          .select('id, staff_id, total, refunds(total_refunded)')
          .eq('tenant_id', DEMO_TENANT_ID)
          .in('status', ['completed', 'partially_refunded'])
          .not('staff_id', 'is', null)
          .gte('created_at', start).lte('created_at', end)
          .order('id').range(offset, offset + 499)
        if (error) throw error
        for (const order of data) {
          const net = Math.max(0, Number(order.total) - order.refunds.reduce((sum, refund) => sum + Number(refund.total_refunded), 0))
          const total = totals[order.staff_id] ??= { salesCount: 0, revenue: 0 }
          total.salesCount += 1
          total.revenue += net
        }
        if (data.length < 500) break
      }
      return totals
    },
  })
}

export interface StaffMember {
  id: string
  user_profile_id: string | null
  name: string
  role_label: string | null
  commission_rate: number | null
  is_active: boolean
}
export interface Shift {
  id: string
  location_id: string
  staff_id: string
  status: 'open' | 'closed'
  opening_float: number
  expected_cash: number | null
  counted_cash: number | null
  variance: number | null
  closed_at: string | null
  notes: string | null
}
const staffKey = ['staff', DEMO_TENANT_ID]
const shiftKey = ['active-shift', DEMO_TENANT_ID]
export function useStaff() {
  return useQuery<StaffMember[]>({ queryKey: staffKey, queryFn: async () => {
    const { data, error } = await supabase.from('staff').select('*').eq('tenant_id', DEMO_TENANT_ID).order('name')
    if (error) throw error
    return data as StaffMember[]
  } })
}
export function useCreateStaffMember() {
  const client = useQueryClient()
  return useMutation({ mutationFn: async (input: Pick<StaffMember, 'name' | 'role_label' | 'commission_rate'>) => {
    if (!input.name.trim()) throw new Error('Name is required')
    const { error } = await supabase.from('staff').insert({ ...input, name: input.name.trim(), role_label: input.role_label?.trim() || null, tenant_id: DEMO_TENANT_ID })
    if (error) throw error
  }, onSuccess: () => client.invalidateQueries({ queryKey: staffKey }) })
}
export function useSetStaffActive() {
  const client = useQueryClient()
  return useMutation({ mutationFn: async ({ id, active }: { id: string; active: boolean }) => {
    const { error } = await supabase.from('staff').update({ is_active: active }).eq('tenant_id', DEMO_TENANT_ID).eq('id', id).select('id').single()
    if (error) throw error
  }, onSuccess: () => client.invalidateQueries({ queryKey: staffKey }) })
}
export function useActiveShift(locationId: string | null) {
  return useQuery<Shift | null>({ queryKey: [...shiftKey, locationId], enabled: !!locationId, refetchInterval: 15000, queryFn: async () => {
    const { data, error } = await supabase.from('shifts').select('*').eq('tenant_id', DEMO_TENANT_ID).eq('location_id', locationId!).eq('status', 'open').maybeSingle()
    if (error) throw error
    return data as Shift | null
  } })
}
export function useOpenShift() {
  const client = useQueryClient()
  return useMutation({ mutationFn: async ({ locationId, staffId, openingFloat }: { locationId: string; staffId: string; openingFloat: number }) => {
    const { data, error } = await supabase.rpc('open_shift', { p_tenant_id: DEMO_TENANT_ID, p_location_id: locationId, p_staff_id: staffId, p_opening_float: openingFloat })
    if (error) throw new Error(error.code === '23505' ? 'A shift is already open at this location. Refresh the shift status.' : error.message)
    return data as string
  }, onSettled: () => client.invalidateQueries({ queryKey: shiftKey }) })
}
export function useCloseShift() {
  const client = useQueryClient()
  return useMutation({ mutationFn: async ({ shiftId, countedCash, notes }: { shiftId: string; countedCash: number; notes: string }) => {
    const { data, error } = await supabase.rpc('close_shift', { p_shift_id: shiftId, p_counted_cash: countedCash, p_notes: notes })
    if (error) throw error
    return data as Shift
  }, onSettled: () => client.invalidateQueries({ queryKey: shiftKey }) })
}

export interface ShiftCloseQuote {
  opening_float: number
  cash_sales: number
  cash_refunds: number
  expected_cash: number
  variance: number | null
}
export function useShiftCloseQuote(shiftId: string | null, countedCash: number | null) {
  return useQuery<ShiftCloseQuote>({
    queryKey: ['shift-close', DEMO_TENANT_ID, shiftId, countedCash], enabled: !!shiftId, refetchInterval: 5000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('quote_shift_close', { p_shift_id: shiftId, p_counted_cash: countedCash })
      if (error) throw error
      return data as ShiftCloseQuote
    },
  })
}
