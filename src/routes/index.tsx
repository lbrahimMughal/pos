import StaffPage from '../features/staff/StaffPage'
import ComingSoonPanel from '../components/ComingSoonPanel'
import { roadmapPages } from './roadmap'
import PricingTiersPage from '../features/customers/PricingTiersPage'
import CustomersPage from '../features/customers/CustomersPage'
import { Navigate, type RouteObject } from 'react-router-dom'

import AppLayout from '../components/AppLayout'
import ProtectedRoute from '../components/ProtectedRoute'
import LoginPage from '../features/auth/LoginPage'
import BrandingPage from '../features/branding/BrandingPage'
import InventoryPage from '../features/inventory/InventoryPage'
import PosPage from '../features/pos/PosPage'
import PurchasingPage from '../features/purchasing/PurchasingPage'
import RefundsPage from '../features/refunds/RefundsPage'
import ReportsPage from '../features/reports/ReportsPage'
import StockTakesPage from '../features/stock-takes/StockTakesPage'
import TransfersPage from '../features/transfers/TransfersPage'

export const routes: RouteObject[] = [
  { path: '/', element: <Navigate to="/pos" replace /> },
  {
    element: <ProtectedRoute><AppLayout /></ProtectedRoute>,
    children: [
      { path: '/staff', element: <StaffPage /> },
      ...roadmapPages.map(({ path, ...content }) => ({ path, element: <ComingSoonPanel {...content} /> })),
      { path: '/pricing-tiers', element: <PricingTiersPage /> },
      { path: '/customers', element: <CustomersPage /> },
      { path: '/pos', element: <PosPage /> },
      { path: '/inventory', element: <InventoryPage /> },
      { path: '/purchasing', element: <PurchasingPage /> },
      { path: '/refunds', element: <RefundsPage /> },
      { path: '/transfers', element: <TransfersPage /> },
      { path: '/stock-takes', element: <StockTakesPage /> },
      { path: '/reports', element: <ReportsPage /> },
      { path: '/settings/branding', element: <BrandingPage /> },
    ],
  },
  { path: '/login', element: <LoginPage /> },
]
