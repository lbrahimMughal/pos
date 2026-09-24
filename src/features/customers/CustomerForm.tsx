import { useState, type FormEvent } from 'react'
import { useCreateCustomer, useUpdateCustomer, usePricingTiers, type Customer } from './hooks'

export default function CustomerForm({ customer, onCreated, onCancel }: { customer?: Customer; onCreated: (customer: Customer) => void; onCancel: () => void }) {
  const [name, setName] = useState(customer?.name ?? '')
  const [phone, setPhone] = useState(customer?.phone ?? '')
  const [email, setEmail] = useState(customer?.email ?? '')
  const [notes, setNotes] = useState(customer?.notes ?? '')
  const create = useCreateCustomer()
  const update = useUpdateCustomer()
  const tiers = usePricingTiers()
  const [tierId, setTierId] = useState(customer?.pricing_tier_id ?? '')
  const pending = create.isPending || update.isPending
  const error = create.error || update.error
  function submit(event: FormEvent) {
    event.preventDefault()
    if (pending) return
    const input = { name, phone, email, notes, pricing_tier_id: tierId || null }
    if (customer) update.mutate({ ...input, id: customer.id }, { onSuccess: onCreated })
    else create.mutate(input, { onSuccess: onCreated })
  }
  const inputClass = 'mt-1 w-full rounded-md border border-gray-300 px-3 py-2'
  return <form onSubmit={submit} className="space-y-3 rounded-lg border border-gray-200 bg-white p-4">
    <h3 className="font-semibold">{customer ? 'Edit Customer' : 'Add Customer'}</h3>
    <label className="block text-sm">Name<input autoFocus required value={name} onChange={e => setName(e.target.value)} className={inputClass} /></label>
    <label className="block text-sm">Phone<input type="tel" value={phone} onChange={e => setPhone(e.target.value)} className={inputClass} /></label>
    <label className="block text-sm">Email<input type="email" value={email} onChange={e => setEmail(e.target.value)} className={inputClass} /></label>
    <label className="block text-sm">Notes<textarea value={notes} onChange={e => setNotes(e.target.value)} className={inputClass} /></label>
    <label className="block text-sm">Pricing tier<select value={tierId} onChange={e => setTierId(e.target.value)} className={inputClass} disabled={tiers.isPending || !!tiers.error}>
      <option value="">Standard/none</option>{tiers.data?.map(tier => <option key={tier.id} value={tier.id}>{tier.name}</option>)}
    </select></label>
    {tiers.error && <p role="alert" className="text-red-600">{tiers.error.message}</p>}
    {error && <p role="alert" className="text-sm text-red-600">{error.message}</p>}
    <div className="flex gap-3">
      <button disabled={!name.trim() || pending || tiers.isPending || !!tiers.error} className="rounded-md bg-primary px-3 py-2 text-white disabled:opacity-50">{pending ? 'Saving...' : 'Save Customer'}</button>
      <button type="button" disabled={pending} onClick={onCancel} className="rounded-md border px-3 py-2">Cancel</button>
    </div>
  </form>
}
