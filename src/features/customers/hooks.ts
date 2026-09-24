import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { DEMO_TENANT_ID } from '../../lib/constants'
import { supabase } from '../../lib/supabase'

export interface Customer {
  id: string
  tenant_id: string
  name: string
  phone: string | null
  email: string | null
  notes: string | null
  created_at: string
  pricing_tier_id: string | null
  loyalty_points: number
}
export type CustomerInput = Pick<Customer, 'name' | 'phone' | 'email' | 'notes'> & { pricing_tier_id?: string | null }
export interface CustomerOrder {
  id: string
  status: string
  total: number
  created_at: string
}
export const CUSTOMER_HISTORY_KEY = ['customer-orders', DEMO_TENANT_ID]

export function useCustomers(search = '') {
  const term = search.trim()
  return useQuery<Customer[]>({
    queryKey: ['customers', DEMO_TENANT_ID, term],
    queryFn: async () => {
      let query = supabase.from('customers').select('*').eq('tenant_id', DEMO_TENANT_ID).order('name')
      if (term) {
        // Quote PostgREST values; escape LIKE wildcards so input stays literal.
        const pattern = '%' + term.replace(/[\\%_]/g, '\\$&') + '%'
        const value = JSON.stringify(pattern)
        query = query.or('name.ilike.' + value + ',phone.ilike.' + value)
      }
      const { data, error } = await query
      if (error) throw error
      return data as Customer[]
    },
  })
}

export function useCreateCustomer() {
  const client = useQueryClient()
  return useMutation<Customer, Error, CustomerInput>({
    mutationFn: async (input) => {
      const name = input.name.trim()
      if (!name) throw new Error('Customer name is required')
      const { data, error } = await supabase.from('customers').insert({
        tenant_id: DEMO_TENANT_ID, name,
        pricing_tier_id: input.pricing_tier_id ?? null,
        phone: input.phone?.trim() || null,
        email: input.email?.trim() || null,
        notes: input.notes?.trim() || null,
      }).select('*').single()
      if (error) throw error
      return data as Customer
    },
    onSuccess: () => { client.invalidateQueries({ queryKey: ['customers', DEMO_TENANT_ID] }) },
  })
}

export function useCustomerOrderHistory(customerId: string | null) {
  return useQuery<CustomerOrder[]>({
    queryKey: [...CUSTOMER_HISTORY_KEY, customerId],
    enabled: !!customerId,
    queryFn: async () => {
      const { data, error } = await supabase.from('orders')
        .select('id, status, total, created_at').eq('tenant_id', DEMO_TENANT_ID)
        .eq('customer_id', customerId!).order('created_at', { ascending: false })
      if (error) throw error
      return data as CustomerOrder[]
    },
  })
}

export interface LoyaltyEntry {
  id: string
  delta_points: number
  reason_type: 'earned' | 'redeemed' | 'adjustment'
  reference_id: string | null
  created_at: string
}
export const LOYALTY_HISTORY_KEY = ['loyalty-ledger', DEMO_TENANT_ID]

export function useCustomer(customerId: string | null) {
  return useQuery<Customer>({
    queryKey: ['customer', DEMO_TENANT_ID, customerId],
    enabled: !!customerId,
    queryFn: async () => {
      const { data, error } = await supabase.from('customers').select('*')
        .eq('tenant_id', DEMO_TENANT_ID).eq('id', customerId!).single()
      if (error) throw error
      return data as Customer
    },
  })
}

export function useCustomerLoyaltyHistory(customerId: string | null) {
  return useQuery<LoyaltyEntry[]>({
    queryKey: [...LOYALTY_HISTORY_KEY, 'customer', customerId],
    enabled: !!customerId,
    queryFn: async () => {
      const { data, error } = await supabase.from('loyalty_ledger')
        .select('id, delta_points, reason_type, reference_id, created_at')
        .eq('tenant_id', DEMO_TENANT_ID).eq('customer_id', customerId!)
        .order('created_at', { ascending: false }).order('id')
      if (error) throw error
      return data as LoyaltyEntry[]
    },
  })
}

export function useOrderLoyalty(orderId: string) {
  return useQuery<LoyaltyEntry[]>({
    queryKey: [...LOYALTY_HISTORY_KEY, 'order', orderId],
    queryFn: async () => {
      const { data, error } = await supabase.from('loyalty_ledger')
        .select('id, delta_points, reason_type, reference_id, created_at')
        .eq('tenant_id', DEMO_TENANT_ID).eq('reference_id', orderId)
      if (error) throw error
      return data as LoyaltyEntry[]
    },
  })
}

export interface PricingTier { id: string; tenant_id: string; name: string; created_at: string }
export interface TierOverride {
  id: string
  tenant_id: string
  pricing_tier_id: string
  item_id: string
  override_type: 'percent_off' | 'fixed_price'
  override_value: number
}
export interface PricingItem { id: string; name: string; price: number }

export function usePricingTiers() {
  return useQuery<PricingTier[]>({
    queryKey: ['pricing-tiers', DEMO_TENANT_ID],
    queryFn: async () => {
      const { data, error } = await supabase.from('pricing_tiers').select('*').eq('tenant_id', DEMO_TENANT_ID).order('name')
      if (error) throw error
      return data as PricingTier[]
    },
  })
}
export function useCreatePricingTier() {
  const client = useQueryClient()
  return useMutation<PricingTier, Error, string>({
    mutationFn: async (input) => {
      const name = input.trim()
      if (!name) throw new Error('Tier name is required')
      const { data, error } = await supabase.from('pricing_tiers').insert({ tenant_id: DEMO_TENANT_ID, name }).select('*').single()
      if (error) throw error
      return data as PricingTier
    },
    onSuccess: () => { client.invalidateQueries({ queryKey: ['pricing-tiers', DEMO_TENANT_ID] }) },
  })
}
export function usePricingItems() {
  return useQuery<PricingItem[]>({
    queryKey: ['pricing-items', DEMO_TENANT_ID],
    queryFn: async () => {
      const { data, error } = await supabase.from('items').select('id, name, price').eq('tenant_id', DEMO_TENANT_ID).order('name')
      if (error) throw error
      return data as PricingItem[]
    },
  })
}
export function useTierOverrides(tierId: string | null) {
  return useQuery<TierOverride[]>({
    queryKey: ['tier-overrides', DEMO_TENANT_ID, tierId], enabled: !!tierId,
    queryFn: async () => {
      const { data, error } = await supabase.from('pricing_tier_overrides').select('*')
        .eq('tenant_id', DEMO_TENANT_ID).eq('pricing_tier_id', tierId!).order('item_id')
      if (error) throw error
      return data as TierOverride[]
    },
  })
}
export function useSetTierOverride() {
  const client = useQueryClient()
  return useMutation<void, Error, Pick<TierOverride, 'pricing_tier_id' | 'item_id' | 'override_type' | 'override_value'>>({
    mutationFn: async (input) => {
      if (!Number.isFinite(input.override_value) || input.override_value < 0 || (input.override_type === 'percent_off' && input.override_value > 100)) throw new Error('Enter a valid price or percentage from 0 to 100')
      const { error } = await supabase.from('pricing_tier_overrides').upsert({ ...input, tenant_id: DEMO_TENANT_ID }, { onConflict: 'pricing_tier_id,item_id' })
      if (error) throw error
    },
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['tier-overrides', DEMO_TENANT_ID] })
      client.invalidateQueries({ queryKey: ['catalog-prices', DEMO_TENANT_ID] })
      client.invalidateQueries({ queryKey: ['quote', DEMO_TENANT_ID] })
    },
  })
}
export function useRemoveTierOverride() {
  const client = useQueryClient()
  return useMutation<void, Error, string>({
    mutationFn: async (id) => {
      const { error } = await supabase.from('pricing_tier_overrides').delete().eq('tenant_id', DEMO_TENANT_ID).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['tier-overrides', DEMO_TENANT_ID] })
      client.invalidateQueries({ queryKey: ['catalog-prices', DEMO_TENANT_ID] })
      client.invalidateQueries({ queryKey: ['quote', DEMO_TENANT_ID] })
    },
  })
}
export function useUpdateCustomer() {
  const client = useQueryClient()
  return useMutation<Customer, Error, CustomerInput & { id: string }>({
    mutationFn: async (input) => {
      const name = input.name.trim()
      if (!name) throw new Error('Customer name is required')
      const { data, error } = await supabase.from('customers').update({ name,
        phone: input.phone?.trim() || null, email: input.email?.trim() || null,
        notes: input.notes?.trim() || null, pricing_tier_id: input.pricing_tier_id ?? null,
      }).eq('tenant_id', DEMO_TENANT_ID).eq('id', input.id).select('*').single()
      if (error) throw error
      return data as Customer
    },
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['customers', DEMO_TENANT_ID] })
      client.invalidateQueries({ queryKey: ['customer', DEMO_TENANT_ID] })
      client.invalidateQueries({ queryKey: ['catalog-prices', DEMO_TENANT_ID] })
      client.invalidateQueries({ queryKey: ['quote', DEMO_TENANT_ID] })
    },
  })
}
