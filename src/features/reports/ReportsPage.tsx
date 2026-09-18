import { useState } from 'react'
import { Link } from 'react-router-dom'

import { useLowStockCount, useSalesByDay, useSalesSummary, useTopItems, type ReportRange } from './hooks'

const RANGES: { value: ReportRange; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: '7days', label: 'Last 7 Days' },
  { value: '30days', label: 'Last 30 Days' },
]

function formatCurrency(amount: number) {
  return `Rs ${amount.toFixed(2)}`
}

function formatDayLabel(isoDate: string) {
  const [, month, day] = isoDate.split('-')
  return `${Number(month)}/${Number(day)}`
}

export default function ReportsPage() {
  const [range, setRange] = useState<ReportRange>('7days')
  const [topItemsSort, setTopItemsSort] = useState<'quantity' | 'revenue'>('quantity')

  const summary = useSalesSummary(range)
  const topItems = useTopItems(range)
  const salesByDay = useSalesByDay(range)
  const lowStockCount = useLowStockCount()

  const isLoading = summary.isLoading || topItems.isLoading || salesByDay.isLoading
  const error = summary.error ?? topItems.error ?? salesByDay.error

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <p className="text-gray-600">Loading reports…</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex items-center justify-center py-20">
        <p className="text-red-600">Failed to load reports: {error.message}</p>
      </div>
    )
  }

  const hasSales = (summary.data?.orderCount ?? 0) > 0
  const days = salesByDay.data ?? []
  const maxRevenue = Math.max(...days.map((d) => d.revenue), 0)
  const visibleTopItems = topItemsSort === 'quantity' ? (topItems.data?.byQuantity ?? []) : (topItems.data?.byRevenue ?? [])
  const labelInterval = range === '30days' ? 5 : 1

  return (
    <div className="bg-gray-50 p-6">
      <div className="mx-auto max-w-6xl">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-2xl font-semibold text-gray-900">Reports</h1>
          <div className="flex overflow-hidden rounded-md border border-gray-300" data-testid="range-selector">
            {RANGES.map((r) => (
              <button
                key={r.value}
                type="button"
                onClick={() => setRange(r.value)}
                data-testid={`range-${r.value}`}
                className={`px-4 py-2 text-sm font-medium ${
                  range === r.value
                    ? 'bg-primary text-white'
                    : 'bg-white text-gray-700 hover:bg-gray-100'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        {(lowStockCount.data ?? 0) > 0 && (
          <div
            data-testid="low-stock-banner"
            className="mb-6 flex items-center justify-between rounded-lg border border-red-200 bg-red-50 px-4 py-3"
          >
            <p className="text-sm font-medium text-red-700">
              {lowStockCount.data} {lowStockCount.data === 1 ? 'item is' : 'items are'} low on stock
            </p>
            <Link to="/inventory" className="text-sm font-medium text-red-700 underline hover:text-red-800">
              Review inventory
            </Link>
          </div>
        )}

        <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-lg border border-gray-200 bg-white p-6 shadow-sm" data-testid="stat-total-revenue">
            <p className="text-sm text-gray-600">Total Revenue</p>
            <p className="mt-1 text-3xl font-semibold text-gray-900">
              {formatCurrency(summary.data?.totalRevenue ?? 0)}
            </p>
          </div>
          <div className="rounded-lg border border-gray-200 bg-white p-6 shadow-sm" data-testid="stat-order-count">
            <p className="text-sm text-gray-600">Orders</p>
            <p className="mt-1 text-3xl font-semibold text-gray-900">{summary.data?.orderCount ?? 0}</p>
          </div>
          <div className="rounded-lg border border-gray-200 bg-white p-6 shadow-sm" data-testid="stat-average-order">
            <p className="text-sm text-gray-600">Average Order Value</p>
            <p className="mt-1 text-3xl font-semibold text-gray-900">
              {formatCurrency(summary.data?.averageOrderValue ?? 0)}
            </p>
          </div>
        </div>

        {!hasSales ? (
          <div
            data-testid="empty-state"
            className="rounded-lg border border-gray-200 bg-white p-12 text-center shadow-sm"
          >
            <p className="text-lg font-medium text-gray-900">No sales yet in this period</p>
            <p className="mt-1 text-sm text-gray-600">
              Completed sales for the selected range will appear here.
            </p>
          </div>
        ) : (
          <>
            <div className="mb-6 rounded-lg border border-gray-200 bg-white p-6 shadow-sm">
              <h2 className="mb-4 text-lg font-semibold text-gray-900">Revenue by Day</h2>
              <div className="flex h-48 items-end gap-1 sm:gap-2" data-testid="revenue-chart">
                {days.map((day, i) => {
                  const heightPct = maxRevenue > 0 ? (day.revenue / maxRevenue) * 100 : 0
                  return (
                    <div key={day.date} className="flex min-w-0 flex-1 flex-col items-center justify-end">
                      <div
                        className="w-full rounded-t bg-primary"
                        style={{ height: `${Math.max(heightPct, day.revenue > 0 ? 2 : 0)}%` }}
                        title={`${day.date}: ${formatCurrency(day.revenue)}`}
                        data-testid={`chart-bar-${day.date}`}
                      />
                      <span className="mt-1 h-4 w-full overflow-hidden text-center text-[10px] text-gray-500">
                        {i % labelInterval === 0 ? formatDayLabel(day.date) : ''}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>

            <div className="rounded-lg border border-gray-200 bg-white shadow-sm">
              <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3">
                <h2 className="text-lg font-semibold text-gray-900">Top Items</h2>
                <div className="flex overflow-hidden rounded-md border border-gray-300" data-testid="top-items-sort">
                  <button
                    type="button"
                    onClick={() => setTopItemsSort('quantity')}
                    className={`px-3 py-1 text-xs font-medium ${
                      topItemsSort === 'quantity' ? 'bg-primary text-white' : 'bg-white text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    By Quantity
                  </button>
                  <button
                    type="button"
                    onClick={() => setTopItemsSort('revenue')}
                    className={`px-3 py-1 text-xs font-medium ${
                      topItemsSort === 'revenue' ? 'bg-primary text-white' : 'bg-white text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    By Revenue
                  </button>
                </div>
              </div>
              <table className="w-full text-left text-sm">
                <thead className="bg-gray-100 text-gray-700">
                  <tr>
                    <th className="px-4 py-3 font-medium">Item</th>
                    <th className="px-4 py-3 font-medium">Quantity Sold</th>
                    <th className="px-4 py-3 font-medium">Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {visibleTopItems.map((item) => (
                    <tr key={item.item_id} data-testid={`top-item-${item.item_id}`}>
                      <td className="px-4 py-3 font-medium text-gray-900">{item.name}</td>
                      <td className="px-4 py-3 text-gray-900">{item.totalQty}</td>
                      <td className="px-4 py-3 text-gray-900">{formatCurrency(item.totalRevenue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
