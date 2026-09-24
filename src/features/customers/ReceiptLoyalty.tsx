import { useOrderLoyalty } from './hooks'

export default function ReceiptLoyalty({ orderId }: { orderId: string }) {
  const loyalty = useOrderLoyalty(orderId)
  if (loyalty.isPending) return <p role="status">Loading loyalty receipt...</p>
  if (loyalty.error) return <div role="alert">Loyalty receipt unavailable. <button type="button" onClick={() => loyalty.refetch()}>Retry</button></div>
  const earned = loyalty.data.filter(row => row.reason_type === 'earned').reduce((sum, row) => sum + row.delta_points, 0)
  const redeemed = -loyalty.data.filter(row => row.reason_type === 'redeemed').reduce((sum, row) => sum + row.delta_points, 0)
  return <div className="mt-4 border-t border-gray-100 pt-4 text-sm" data-testid="receipt-loyalty">
    <p>Points earned: {earned}</p><p>Points redeemed: {redeemed}</p>
  </div>
}
