import type { QuoteLine } from './hooks'

export default function TierPrice({ normalPrice, price, loading }: { normalPrice: number; price?: QuoteLine; loading?: boolean }) {
  if (loading) return <span className="text-sm text-gray-500">Updating price...</span>
  return <>
    <span>Rs {Number(price?.unit_price ?? normalPrice).toFixed(2)}</span>
    {price?.override_type && <span className="block text-xs font-normal text-primary">
      <del className="mr-1 text-gray-400">Rs {Number(price.list_unit_price).toFixed(2)}</del>
      {price.tier_name}: {price.override_type === 'percent_off' ? price.override_value + '% off' : 'fixed price'}
    </span>}
  </>
}
