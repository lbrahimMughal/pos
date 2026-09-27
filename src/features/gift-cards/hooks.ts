import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { DEMO_TENANT_ID } from '../../lib/constants'
import { supabase } from '../../lib/supabase'

export interface GiftCard {
  id: string
  tenant_id: string
  customer_id: string | null
  code: string | null
  balance: number
  is_active: boolean
  created_at: string
}

export const GIFT_CARDS_KEY = ['gift-cards', DEMO_TENANT_ID]

export function useGiftCardLookup(code: string) {
  const term = code.trim()
  return useQuery<GiftCard | null>({
    queryKey: [...GIFT_CARDS_KEY, 'lookup', term],
    enabled: term.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('gift_cards')
        .select('*')
        .eq('tenant_id', DEMO_TENANT_ID)
        .eq('code', term)
        .maybeSingle()
      if (error) throw error
      return (data ?? null) as GiftCard | null
    },
  })
}

export function useIssueGiftCard() {
  const queryClient = useQueryClient()
  return useMutation<string, Error, { amount: number; customerId?: string | null; code?: string | null }>({
    mutationFn: async ({ amount, customerId = null, code = null }) => {
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter an amount greater than zero')
      const { data, error } = await supabase.rpc('issue_gift_card', {
        p_tenant_id: DEMO_TENANT_ID,
        p_amount: amount,
        p_customer_id: customerId,
        p_code: code,
      })
      if (error) throw error
      return data as string
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: GIFT_CARDS_KEY })
    },
  })
}

// The customer's store-credit account (gift_cards row with code = null), if one exists.
export function useCustomerStoreCredit(customerId: string | null) {
  return useQuery<GiftCard | null>({
    queryKey: [...GIFT_CARDS_KEY, 'store-credit', customerId],
    enabled: !!customerId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('gift_cards')
        .select('*')
        .eq('tenant_id', DEMO_TENANT_ID)
        .eq('customer_id', customerId!)
        .is('code', null)
        .maybeSingle()
      if (error) throw error
      return (data ?? null) as GiftCard | null
    },
  })
}
