import { useState, type FormEvent } from 'react'
import { useCreateStaffMember, useSetStaffActive, useStaff, useStaffPerformance } from './hooks'
import { RangeTabs } from '../reports/RangeTabs'
import type { ReportRange } from '../reports/hooks'

export default function StaffPage() {
  const staff = useStaff()
  const [range, setRange] = useState<ReportRange>('7days')
  const performance = useStaffPerformance(range)
  const create = useCreateStaffMember()
  const toggle = useSetStaffActive()
  const [name, setName] = useState('')
  const [role, setRole] = useState('')
  const [rate, setRate] = useState('')
  const [message, setMessage] = useState('')
  const inputClass = 'mt-1 w-full rounded-md border border-gray-300 px-3 py-2'
  function submit(event: FormEvent) {
    event.preventDefault()
    if (create.isPending) return
    create.mutate({ name, role_label: role, commission_rate: rate === '' ? null : Number(rate) }, {
      onSuccess: () => { setName(''); setRole(''); setRate(''); setMessage('Staff member added') },
    })
  }
  return <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
    <h1 className="text-2xl font-semibold text-gray-900">Staff Management</h1>
    <p className="text-sm text-gray-600">Roster records are not linked to login accounts. Roles are display labels, not permissions.</p>
    <section aria-labelledby="performance-heading" className="space-y-4 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 id="performance-heading" className="text-lg font-semibold">Performance</h2>
        <RangeTabs range={range} onChange={setRange} />
      </div>
      <p className="text-sm text-gray-600">All locations, by sale date. Revenue excludes refunds and voids. Commission uses each staff member's current rate.</p>
      {performance.error ? <p role="alert">Failed to load performance: {performance.error.message}</p> : performance.isPending || staff.isPending ? <p role="status">Loading performance...</p> : <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead><tr>{['Staff', 'Sales count', 'Net revenue', 'Commission owed'].map(label => <th key={label} scope="col" className="px-3 py-2">{label}</th>)}</tr></thead>
          <tbody>{staff.data?.filter(member => member.is_active).map(member => {
            const total = performance.data[member.id] ?? { salesCount: 0, revenue: 0 }
            return <tr key={member.id} className="border-t border-gray-200">
              <th scope="row" className="px-3 py-2 font-medium">{member.name}</th>
              <td className="px-3 py-2">{total.salesCount}</td>
              <td className="px-3 py-2">Rs {total.revenue.toFixed(2)}</td>
              <td className="px-3 py-2">Rs {(total.revenue * (member.commission_rate ?? 0)).toFixed(2)}</td>
            </tr>
          })}</tbody>
        </table>
        {!staff.data?.some(member => member.is_active) && <p className="p-3 text-gray-600">No active staff.</p>}
      </div>}
    </section>
    <form onSubmit={submit} className="space-y-4 rounded-lg border border-gray-200 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold">Add Staff</h2>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="text-sm">Name<input required value={name} onChange={e => setName(e.target.value)} className={inputClass} /></label>
        <label className="text-sm">Role label<input value={role} onChange={e => setRole(e.target.value)} placeholder="Cashier" className={inputClass} /></label>
        <label className="text-sm">Commission rate (optional)<input type="number" min="0" max="1" step="0.0001" value={rate} onChange={e => setRate(e.target.value)} className={inputClass} /><span className="text-xs text-gray-500">Fraction: 0.05 = 5%. Range 0 to 1.</span></label>
      </div>
      <button disabled={!name.trim() || create.isPending} className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{create.isPending ? 'Adding...' : 'Add Staff'}</button>
    </form>
    {(staff.error || create.error || toggle.error) && <p role="alert" className="text-sm text-red-600">{(staff.error || create.error || toggle.error)?.message}</p>}
    {message && <p role="status" className="text-sm text-green-700">{message}</p>}
    {staff.isPending && <p role="status">Loading staff...</p>}
    {staff.data?.length === 0 && <p>No staff yet. Add a staff member to open a shift.</p>}
    <ul className="divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white">
      {staff.data?.map(member => <li key={member.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div><p className="font-medium">{member.name}</p><p className="text-sm text-gray-600">{member.role_label || 'No role label'}{member.commission_rate !== null && ` - Commission rate: ${member.commission_rate}`}</p></div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" aria-label={`Active: ${member.name}`} checked={member.is_active} disabled={toggle.isPending} onChange={e => toggle.mutate({ id: member.id, active: e.target.checked })} />Active</label>
      </li>)}
    </ul>
  </div>
}
