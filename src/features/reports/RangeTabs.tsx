import type { ReportRange } from './hooks'

const RANGES: { value: ReportRange; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: '7days', label: 'Last 7 Days' },
  { value: '30days', label: 'Last 30 Days' },
]

export function RangeTabs({ range, onChange }: { range: ReportRange; onChange: (range: ReportRange) => void }) {
  return (
    <div className="flex overflow-hidden rounded-md border border-gray-300" data-testid="range-selector">
      {RANGES.map((r) => (
        <button
          key={r.value}
          type="button"
          onClick={() => onChange(r.value)}
          data-testid={`range-${r.value}`}
          aria-pressed={range === r.value}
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
  )
}
