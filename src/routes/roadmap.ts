export interface RoadmapPage {
  path: string
  label: string
  title: string
  description: string
  features: string[]
  note?: string
  link?: { to: string; label: string }
}

export const roadmapPages: RoadmapPage[] = [
  {
    path: '/staff', label: 'Staff', title: 'Staff Management',
    description: 'Planned tools for running your team and daily shifts.',
    features: ['Shift open/close and cash drawer reconciliation', 'Commission tracking', 'Role-based permissions (pending full account login)'],
  },
  {
    path: '/hardware', label: 'Hardware', title: 'Hardware Setup',
    description: 'Planned connections for your checkout hardware.',
    features: ['Receipt printer configuration', 'Cash drawer setup', 'Card payment terminal integration'],
    link: { to: '/pos', label: 'Barcode scanning is already live. Open POS' },
  },
  {
    path: '/tables', label: 'Tables', title: 'Table & Service Management',
    description: 'Planned service tools tailored to your business type.',
    features: ['Table layout and status', 'Kitchen display routing', 'Appointment scheduling'],
    note: 'This section will adapt to the business: tables for restaurants, appointments for salons. General retail does not need this section.',
  },
  {
    path: '/admin', label: 'Admin', title: 'Business Administration',
    description: 'Planned tools for managing your business account.',
    features: ['Manage multiple locations/branches under one account', 'Subscription and billing', 'Staff accounts and permissions'],
  },
]
