import { Link } from 'react-router-dom'
import { useState } from 'react'
import CustomerForm from './CustomerForm'
import { useCustomers, useCustomerOrderHistory, useCustomer, useCustomerLoyaltyHistory, usePricingTiers, type Customer } from './hooks'
import { useCustomerStoreCredit } from '../gift-cards/hooks'

export default function CustomersPage() {
  const [search, setSearch] = useState('')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<Customer | null>(null)
  const tiers = usePricingTiers()
  const [selected, setSelected] = useState<Customer | null>(null)
  const customers = useCustomers(search)
  const currentCustomer = useCustomer(selected?.id ?? null)
  const loyalty = useCustomerLoyaltyHistory(selected?.id ?? null)
  const storeCredit = useCustomerStoreCredit(selected?.id ?? null)
  const history = useCustomerOrderHistory(selected?.id ?? null)
  return <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
    <div className="flex items-center justify-between"><h1 className="text-2xl font-semibold">Customers</h1><button onClick={() => { setAdding(true); setEditing(null) }} className="rounded-md bg-primary px-4 py-2 text-white">Add Customer</button></div>
    <Link to="/pricing-tiers" className="text-primary underline">Manage pricing tiers</Link>
    {editing && <CustomerForm key={editing.id} customer={editing} onCancel={() => setEditing(null)} onCreated={c => { setSelected(c); setEditing(null) }} />}
    {adding && <CustomerForm onCancel={() => setAdding(false)} onCreated={c => { setSelected(c); setSearch(''); setAdding(false) }} />}
    <div className="grid gap-6 md:grid-cols-2">
      <section className="space-y-3">
        <label className="block text-sm">Search customers<input value={search} onChange={e => setSearch(e.target.value)} placeholder="Name or phone" className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2" /></label>
        {customers.isPending && <p role="status">Loading customers...</p>}
        {customers.error && <p role="alert" className="text-red-600">{customers.error.message}</p>}
        {customers.data?.length === 0 && <p className="text-gray-500">No customers found.</p>}
        <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white">{customers.data?.map(c => <li key={c.id}><button onClick={() => setSelected(c)} aria-pressed={selected?.id === c.id} className="w-full p-4 text-left hover:bg-gray-50"><span className="block font-medium">{c.name}</span><span className="text-sm text-gray-500">{c.phone || 'No phone'}</span></button></li>)}</ul>
      </section>
      <section className="rounded-lg border border-gray-200 bg-white p-4" aria-label="Customer detail">
        {!selected ? <p className="text-gray-500">Select a customer to view order history.</p> : <>
          <h2 className="text-xl font-semibold">{selected.name}</h2>
          <p>Pricing tier: {tiers.data?.find(tier => tier.id === (currentCustomer.data ?? selected).pricing_tier_id)?.name ?? 'Standard/none'}</p>
          <button onClick={() => { setEditing(currentCustomer.data ?? selected); setAdding(false) }} className="mt-2 text-primary underline">Edit Customer</button>
          <p className="text-sm text-gray-600">{selected.phone}</p><p className="text-sm text-gray-600">{selected.email}</p>
          {selected.notes && <p className="mt-2 whitespace-pre-wrap text-sm">{selected.notes}</p>}
          <h3 className="mt-6 font-semibold">Loyalty</h3>
          {currentCustomer.isPending ? <p>Loading balance...</p> : currentCustomer.error ? <p role="alert">{currentCustomer.error.message}</p> : <p data-testid="customer-loyalty-balance">Points balance: {currentCustomer.data.loyalty_points}</p>}
          {loyalty.isPending && <p role="status">Loading loyalty history...</p>}
          {loyalty.error && <p role="alert" className="text-red-600">{loyalty.error.message}</p>}
          {loyalty.data?.length === 0 && <p className="text-sm text-gray-500">No loyalty entries yet.</p>}
          <ul className="divide-y divide-gray-100">{loyalty.data?.map(entry => <li key={entry.id} className="py-2 text-sm">
            <p><span className="capitalize">{entry.reason_type}</span>: {entry.delta_points > 0 ? '+' : ''}{entry.delta_points} points</p>
            <p>{new Date(entry.created_at).toLocaleString()}</p>
            {entry.reference_id && (entry.reason_type === 'adjustment'
              ? <p className="break-all">Reference: {entry.reference_id}</p>
              : <a className="break-all text-primary underline" href={'#customer-order-' + entry.reference_id}>Order: {entry.reference_id}</a>)}
          </li>)}</ul>
          <h3 className="mt-6 font-semibold">Store credit</h3>
          {storeCredit.isPending ? <p role="status">Loading store credit...</p> : storeCredit.error ? <p role="alert" className="text-red-600">{storeCredit.error.message}</p> : storeCredit.data ? (
            <p data-testid="customer-store-credit-balance">Store credit balance: Rs {Number(storeCredit.data.balance).toFixed(2)}</p>
          ) : <p className="text-sm text-gray-500">No store credit account.</p>}
          <h3 className="mt-6 font-semibold">Order history</h3>
          {history.isPending && <p role="status">Loading orders...</p>}
          {history.error && <p role="alert" className="text-red-600">{history.error.message}</p>}
          {history.data?.length === 0 && <p className="mt-2 text-gray-500">No orders yet.</p>}
          <ul className="divide-y divide-gray-100">{history.data?.map(order => <li key={order.id} id={"customer-order-" + order.id} className="py-3 text-sm">
            <p className="break-all font-medium">{order.id}</p>
            <p>{new Date(order.created_at).toLocaleString()}</p>
            <div className="flex justify-between"><span>{order.status.replaceAll('_', ' ')}</span><span>Rs {Number(order.total).toFixed(2)}</span></div>
          </li>)}</ul>
        </>}
      </section>
    </div>
  </div>
}
