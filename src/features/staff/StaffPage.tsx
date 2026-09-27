import { useState, type FormEvent } from 'react'
import { useCreateStaffMember, useSetStaffActive, useStaff } from './hooks'

export default function StaffPage() {
  const staff = useStaff()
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
    <p className="text-sm text-gray-600">Roster records are not linked to login accounts. Roles are display labels, not permissions. Commission rates are stored only; commission calculations are not yet connected.</p>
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
