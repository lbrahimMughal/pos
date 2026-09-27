import { useState } from 'react'

import CustomerPicker from '../customers/CustomerPicker'
import { useIssueGiftCard } from './hooks'
import type { Customer } from '../customers/hooks'

function formatCurrency(amount: number) {
  return `Rs ${amount.toFixed(2)}`
}

// Unambiguous alphabet: no 0/O, 1/I/L.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

function generateGiftCardCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  let suffix = ''
  for (const byte of bytes) suffix += CODE_ALPHABET[byte % CODE_ALPHABET.length]
  return `GC-${suffix}`
}

export default function SellGiftCardModal({ onClose }: { onClose: () => void }) {
  const [amountInput, setAmountInput] = useState('')
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [issuedCode, setIssuedCode] = useState<string | null>(null)
  const [issuedAmount, setIssuedAmount] = useState(0)
  const issueGiftCard = useIssueGiftCard()

  const amount = Number.parseFloat(amountInput)
  const amountValid = Number.isFinite(amount) && amount > 0

  const handleIssue = () => {
    if (!amountValid) return
    const code = generateGiftCardCode()
    issueGiftCard.mutate(
      { amount, customerId: customer?.id ?? null, code },
      {
        onSuccess: () => {
          setIssuedCode(code)
          setIssuedAmount(amount)
        },
      },
    )
  }

  const handleReset = () => {
    setAmountInput('')
    setCustomer(null)
    setIssuedCode(null)
    issueGiftCard.reset()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 print:hidden">
      <div className="w-full max-w-sm rounded-lg bg-white p-6 shadow-lg">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-semibold text-gray-900">Sell Gift Card</h3>
          <button type="button" onClick={onClose} className="text-sm text-gray-500 hover:text-gray-700">
            Close
          </button>
        </div>

        {issuedCode ? (
          <div className="space-y-4">
            <p className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-700" role="status">
              Gift card issued for {formatCurrency(issuedAmount)}.
            </p>
            <div className="rounded-md border border-gray-200 bg-gray-50 p-4 text-center">
              <p className="text-sm text-gray-500">Card code</p>
              <p className="font-mono text-xl font-semibold tracking-wider text-gray-900" data-testid="issued-gift-card-code">
                {issuedCode}
              </p>
            </div>
            <button
              type="button"
              onClick={handleReset}
              className="w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark"
            >
              Sell Another
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <label className="block text-sm text-gray-600">
              Amount
              <input
                type="number"
                min="0"
                step="0.01"
                data-testid="gift-card-amount"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                placeholder="0.00"
              />
            </label>
            <CustomerPicker customer={customer} onChange={setCustomer} disabled={issueGiftCard.isPending} />
            {issueGiftCard.error && (
              <p className="text-sm text-red-600" role="alert">
                {issueGiftCard.error.message}
              </p>
            )}
            <button
              type="button"
              data-testid="issue-gift-card-button"
              disabled={!amountValid || issueGiftCard.isPending}
              onClick={handleIssue}
              className="w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-50"
            >
              {issueGiftCard.isPending ? 'Issuing…' : 'Issue Gift Card'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
