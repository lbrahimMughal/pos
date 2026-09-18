import { Navigate, type RouteObject } from 'react-router-dom'

import AppLayout from '../components/AppLayout'
import LoginPage from '../features/auth/LoginPage'
import BrandingPage from '../features/branding/BrandingPage'
import InventoryPage from '../features/inventory/InventoryPage'
import PosPage from '../features/pos/PosPage'
import ReportsPage from '../features/reports/ReportsPage'

export const routes: RouteObject[] = [
  { path: '/', element: <Navigate to="/pos" replace /> },
  {
    element: <AppLayout />,
    children: [
      { path: '/pos', element: <PosPage /> },
      { path: '/inventory', element: <InventoryPage /> },
      { path: '/reports', element: <ReportsPage /> },
      { path: '/settings/branding', element: <BrandingPage /> },
    ],
  },
  { path: '/login', element: <LoginPage /> },
]
