import { Outlet } from 'react-router-dom'

import TopBar from './TopBar'

export default function AppLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-gray-50">
      <TopBar />
      <main className="flex-1">
        <Outlet />
      </main>
    </div>
  )
}
