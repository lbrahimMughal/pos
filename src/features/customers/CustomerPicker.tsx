import { useState } from 'react'
import CustomerForm from './CustomerForm'
import { useCustomers, type Customer } from './hooks'

export default function CustomerPicker({ customer, onChange, disabled }: { customer: Customer | null; onChange: (customer: Customer | null) => void; disabled: boolean }) {
  const [search, setSearch] = useState('')
  const [adding, setAdding] = useState(false)
  const customers = useCustomers(search)
  return <section className="mt-4 space-y-2 border-t border-gray-100 pt-4" aria-label="Sale customer">
    <h3 className="text-sm font-medium">Customer (optional)</h3>
    {customer ? <div className="flex items-center justify-between gap-2 text-sm">
      <span>{customer.name}{customer.phone ? ' - ' + customer.phone : ''}</span>
      {!disabled && <button type="button" onClick={() => onChange(null)} className="text-red-600">Remove customer</button>}
    </div> : <p className="text-sm text-gray-500">Walk-in customer</p>}
    {disabled ? <p className="text-xs text-gray-500">Customer saved with held order.</p> : <>
      <label className="block text-sm">Search customers<input value={search} onChange={e => setSearch(e.target.value)} placeholder="Name or phone" className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2" /></label>
      {customers.isPending && <p role="status" className="text-sm">Loading customers...</p>}
      {customers.error && <p role="alert" className="text-sm text-red-600">{customers.error.message}</p>}
      {search.trim() && <div className="max-h-40 overflow-y-auto">
        {customers.data?.map(c => <button key={c.id} type="button" onClick={() => { onChange(c); setSearch(''); setAdding(false) }} className="block w-full rounded px-2 py-2 text-left text-sm hover:bg-gray-100">{c.name}{c.phone ? ' - ' + c.phone : ''}</button>)}
        {customers.data?.length === 0 && <p className="text-sm text-gray-500">No customers found.</p>}
      </div>}
      {adding ? <CustomerForm onCancel={() => setAdding(false)} onCreated={c => { onChange(c); setAdding(false); setSearch('') }} /> : <button type="button" onClick={() => setAdding(true)} className="text-sm text-primary">Add new customer</button>}
    </>}
  </section>
}
