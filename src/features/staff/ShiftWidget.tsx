import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useActiveShift, useCloseShift, useOpenShift, useStaff, type Shift } from './hooks'

const money = (value: number) => `Rs ${Number(value).toFixed(2)}`

export default function ShiftWidget({ locationId }: { locationId: string }) {
  const shift = useActiveShift(locationId)
  const staff = useStaff()
  const open = useOpenShift()
  const close = useCloseShift()
  const [editing, setEditing] = useState(false)
  const [editingShiftId, setEditingShiftId] = useState<string | null>(null)
  const [staffId, setStaffId] = useState('')
  const [amount, setAmount] = useState('')
  const [notes, setNotes] = useState('')
  const [closed, setClosed] = useState<Shift | null>(null)
  const pending = open.isPending || close.isPending
  const error = shift.error || staff.error || open.error || close.error
  const active = staff.data?.filter(member => member.is_active) ?? []
  const selectedStaff = staff.data?.find(member => member.id === shift.data?.staff_id)
  const amountValid = amount !== '' && Number.isFinite(Number(amount)) && Number(amount) >= 0 && Number(amount) <= 9999999999.99
  function submit(event: FormEvent) {
    event.preventDefault()
    if (pending || !amountValid || shift.isPending || shift.error || editingShiftId !== (shift.data?.id ?? null)) return
    if (shift.data) close.mutate({ shiftId: shift.data.id, countedCash: Number(amount), notes }, { onSuccess: result => { setClosed(result); setEditing(false); setAmount(''); setNotes('') } })
    else if (active.some(member => member.id === staffId)) open.mutate({ locationId, staffId, openingFloat: Number(amount) }, { onSuccess: () => { setClosed(null); setEditing(false); setAmount('') } })
  }
  return <div className="max-w-full text-sm print:hidden" data-testid="shift-widget">
    <div className="flex flex-wrap items-center gap-2">
      <span>{shift.isPending ? 'Loading shift...' : shift.error ? 'Shift status unavailable' : shift.data ? `Shift open - ${selectedStaff?.name ?? 'Staff member'}` : 'No shift open'}</span>
      <button type="button" disabled={shift.isPending || !!shift.error || pending} onClick={() => { setEditing(!editing); setEditingShiftId(shift.data?.id ?? null); setAmount(''); setNotes(''); open.reset(); close.reset() }} className="rounded-md border border-gray-300 px-2 py-1 disabled:opacity-50" aria-expanded={editing}>{editing ? 'Cancel' : shift.data ? 'Close Shift' : 'Open Shift'}</button>
    </div>
    {error && <p role="alert" className="mt-2 text-red-600">{error.message} <button type="button" onClick={() => { void shift.refetch(); void staff.refetch() }} className="underline">Refresh</button></p>}
    {editing && editingShiftId !== (shift.data?.id ?? null) && <p role="status" className="mt-2 text-gray-600">Shift changed elsewhere. Cancel and reopen this form.</p>}
    {editing && editingShiftId === (shift.data?.id ?? null) && <form key={shift.data?.id ?? 'new'} onSubmit={submit} className="mt-2 max-w-sm space-y-3 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
      <p className="text-xs text-gray-600">Expected cash is opening float only. Sales and refunds are not connected yet; checkout does not require a shift.</p>
      {!shift.data && <label className="block">Staff member<select required value={staffId} onChange={e => setStaffId(e.target.value)} disabled={pending || staff.isPending || !!staff.error} className="mt-1 w-full rounded-md border border-gray-300 p-2"><option value="">Select active staff</option>{active.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>}
      {!shift.data && active.length === 0 && <Link to="/staff" className="block text-primary underline">Add or activate staff</Link>}
      {shift.data && <p>Opening float: {money(shift.data.opening_float)}</p>}
      <label className="block">{shift.data ? 'Counted cash (Rs)' : 'Opening float (Rs)'}<input required type="number" min="0" max="9999999999.99" step="0.01" value={amount} disabled={pending} onChange={e => setAmount(e.target.value)} className="mt-1 w-full rounded-md border border-gray-300 p-2" /></label>
      {shift.data && <label className="block">Notes<textarea value={notes} disabled={pending} onChange={e => setNotes(e.target.value)} className="mt-1 w-full rounded-md border border-gray-300 p-2" /></label>}
      <button disabled={pending || !amountValid || !!shift.error || (!shift.data && !active.some(member => member.id === staffId))} className="rounded-md bg-primary px-3 py-2 text-white disabled:opacity-50">{pending ? 'Saving...' : shift.data ? 'Confirm close' : 'Confirm open'}</button>
    </form>}
    {closed && <div role="status" className="mt-2 rounded-md bg-gray-100 p-3">
      <p>Shift closed. Expected: {money(closed.expected_cash!)}; counted: {money(closed.counted_cash!)}.</p>
      <p>Variance: {money(closed.variance!)} ({closed.variance! < 0 ? 'short' : closed.variance! > 0 ? 'over' : 'balanced'}).</p>
      <p className="text-xs text-gray-600">Opening float only; sales/refunds excluded.</p>
      <button type="button" onClick={() => setClosed(null)} className="mt-1 underline">Dismiss</button>
    </div>}
  </div>
}
