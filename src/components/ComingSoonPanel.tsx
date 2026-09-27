import { Link } from 'react-router-dom'

interface ComingSoonPanelProps {
  title: string
  description: string
  features: string[]
  note?: string
  link?: { to: string; label: string }
}

export default function ComingSoonPanel({ title, description, features, note, link }: ComingSoonPanelProps) {
  return (
    <div className="mx-auto flex max-w-5xl justify-center p-4 sm:p-6">
      <section className="w-full max-w-2xl rounded-lg border border-gray-200 bg-white p-6 shadow-sm sm:p-8">
        <span className="inline-flex rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold text-primary">Coming Soon</span>
        <h1 className="mt-4 text-2xl font-semibold text-gray-900">{title}</h1>
        <p className="mt-2 text-sm text-gray-600">{description}</p>
        <p className="mt-2 text-sm font-medium text-gray-700">Roadmap preview only. These features are not yet functional.</p>
        <ul className="mt-6 list-disc space-y-3 pl-5 text-sm text-gray-700">
          {features.map(feature => <li key={feature}>{feature}</li>)}
        </ul>
        {note && <p className="mt-6 text-sm text-gray-600">{note}</p>}
        {link && <p className="mt-6 text-sm"><Link to={link.to} className="text-primary underline">{link.label}</Link></p>}
      </section>
    </div>
  )
}
