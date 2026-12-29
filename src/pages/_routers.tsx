import { createBrowserRouter, Navigate } from 'react-router'

import { AppLayout } from '@/rhcloud/layout/app-layout'
import { RhShell } from '@/rhcloud/layout/rh-shell'
import AccountPage from '@/rhcloud/pages/account-page'
import HomePage from '@/rhcloud/pages/home-page'
import LoginPage from '@/rhcloud/pages/login-page'
import NodesPage from '@/rhcloud/pages/nodes-page'
import RegisterPage from '@/rhcloud/pages/register-page'
import SettingsPage from '@/rhcloud/pages/settings-page'
import StorePage from '@/rhcloud/pages/store-page'

// RHCloud replaces the Clash Verge pages with its own screens.
export const router = createBrowserRouter([
  {
    path: '/',
    Component: RhShell,
    children: [
      { path: 'login', Component: LoginPage },
      { path: 'register', element: <RegisterPage key="register" /> },
      { path: 'reset-password', element: <RegisterPage key="reset" reset /> },
      {
        Component: AppLayout,
        children: [
          { index: true, Component: HomePage },
          { path: 'nodes', Component: NodesPage },
          { path: 'store', Component: StorePage },
          { path: 'account', Component: AccountPage },
          { path: 'settings', Component: SettingsPage },
          { path: '*', element: <Navigate to="/" replace /> },
        ],
      },
    ],
  },
])
