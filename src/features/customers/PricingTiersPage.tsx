import { useState, type FormEvent } from 'react'
import { usePricingTiers, useCreatePricingTier, useTierOverrides, useSetTierOverride, useRemoveTierOverride, usePricingItems, type TierOverride } from './hooks'

export default function PricingTiersPage() {
  const tiers = usePricingTiers()
  const items = usePricingItems()
  const create = useCreatePricingTier()
  const save = useSetTierOverride()
  const remove = useRemoveTierOverride()
  const [name, setName] = useState('')
  const [tierId, setTierId] = useState('')
  const [itemId, setItemId] = useState('')
  const [type, setType] = useState<TierOverride['override_type']>('percent_off')
  const [value, setValue] = useState('')
  const [message, setMessage] = useState('')
  const overrides = useTierOverrides(tierId || null)
  const inputClass = 'mt-1 w-full rounded-md border border-gray-300 px-3 py-2'
  function setOverride(event: FormEvent) {
    event.preventDefault()
    if (!tierId || !itemId || value === '' || save.isPending) return
    save.mutate({ pricing_tier_id: tierId, item_id: itemId, override_type: type, override_value: Number(value) }, { onSuccess: () => setMessage('Override saved') })
  }
  const error = tiers.error || items.error || overrides.error || create.error || save.error || remove.error
  return <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
    <h1 className="text-2xl font-semibold">Pricing tiers</h1>
    <p className="text-sm text-gray-600">Item overrides apply before manual line discounts. Percentage discounts include variant price differences; fixed prices replace the entire unit price.</p>
    {error && <p role="alert" className="text-red-600">{error.message}</p>}
    <form onSubmit={e => { e.preventDefault(); if (!create.isPending) create.mutate(name, { onSuccess: tier => { setTierId(tier.id); setName(''); setItemId(''); setValue(''); setMessage('Tier created') } }) }} className="flex flex-wrap items-end gap-3">
      <label className="flex-1 text-sm">Tier name<input required value={name} onChange={e => setName(e.target.value)} className={inputClass} placeholder="Wholesale" /></label>
      <button disabled={!name.trim() || create.isPending} className="rounded-md bg-primary px-4 py-2 text-white disabled:opacity-50">Create tier</button>
    </form>
    <label className="block text-sm">Manage tier<select value={tierId} onChange={e => { setTierId(e.target.value); setItemId(''); setValue(''); setMessage(''); save.reset(); remove.reset() }} className={inputClass} disabled={save.isPending || remove.isPending}>
      <option value="">Choose a tier</option>{tiers.data?.map(tier => <option key={tier.id} value={tier.id}>{tier.name}</option>)}
    </select></label>
    {(tiers.isPending || items.isPending) && <p role="status">Loading pricing setup...</p>}
    {tierId && <>
      <form onSubmit={setOverride} className="grid items-end gap-3 rounded-lg border border-gray-200 bg-white p-4 sm:grid-cols-3">
        <label className="text-sm">Item<select required value={itemId} onChange={e => { setItemId(e.target.value); const existing = overrides.data?.find(row => row.item_id === e.target.value); setType(existing?.override_type ?? 'percent_off'); setValue(existing ? String(existing.override_value) : ''); setMessage('') }} className={inputClass}>
          <option value="">Choose an item</option>{items.data?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <label className="text-sm">Override type<select value={type} onChange={e => setType(e.target.value as TierOverride['override_type'])} className={inputClass}><option value="percent_off">Percent off</option><option value="fixed_price">Fixed price</option></select></label>
        <label className="text-sm">{type === 'percent_off' ? 'Discount percentage' : 'Fixed price (Rs)'}<input required type="number" min="0" max={type === 'percent_off' ? 100 : undefined} step="0.01" value={value} onChange={e => setValue(e.target.value)} className={inputClass} /></label>
        <button disabled={!itemId || value === '' || save.isPending || !!items.error || !!overrides.error} className="rounded-md bg-primary px-4 py-2 text-white disabled:opacity-50">Save override</button>
      </form>
      {overrides.isPending && <p role="status">Loading overrides...</p>}
      {overrides.data?.length === 0 && <p>No overrides. Items use their normal prices.</p>}
      <ul className="divide-y divide-gray-200 rounded-lg bg-white">{overrides.data?.map(row => <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div><p className="font-medium">{items.data?.find(item => item.id === row.item_id)?.name ?? row.item_id}</p><p className="text-sm text-gray-600">{row.override_type === 'percent_off' ? row.override_value + '% off' : 'Fixed Rs ' + Number(row.override_value).toFixed(2)}</p></div>
        <div className="flex gap-3"><button onClick={() => { setItemId(row.item_id); setType(row.override_type); setValue(String(row.override_value)); setMessage('') }} className="text-primary underline">Edit override</button><button disabled={remove.isPending} onClick={() => remove.mutate(row.id, { onSuccess: () => { setMessage('Override removed; normal price restored'); setItemId(''); setValue('') } })} className="text-red-600 underline">Remove override</button></div>
      </li>)}</ul>
    </>}
    {message && <p role="status" className="text-green-700">{message}</p>}
  </div>
}
