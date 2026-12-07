import type { RouteObject } from 'react-router';
import { AppShell } from '../components/layout/AppShell';
import { EditExpensePage, NewExpensePage } from '../features/accounting/ExpenseFormPage';
import { ExpensesPage } from '../features/accounting/ExpensesPage';
import { ProfitLossPage } from '../features/accounting/ProfitLossPage';
import { LoginPage } from '../features/auth/LoginPage';
import { RegisterPage } from '../features/auth/RegisterPage';
import { RequireAuth } from '../features/auth/RequireAuth';
import { DashboardPage } from '../features/dashboard/DashboardPage';
import { ImportPage } from '../features/imports/ImportPage';
import { ReportsPage } from '../features/reports/ReportsPage';
import { SaleDetailPage } from '../features/sales/SaleDetailPage';
import { EditSalePage, NewSalePage } from '../features/sales/SaleFormPage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { NotFoundPage, RouteErrorPage } from '../routes/ErrorPages';

export const routes: RouteObject[] = [
  { path: '/login', element: <LoginPage />, errorElement: <RouteErrorPage /> },
  { path: '/register', element: <RegisterPage />, errorElement: <RouteErrorPage /> },
  {
    path: '/',
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    errorElement: <RouteErrorPage />,
    children: [
      {
        errorElement: <RouteErrorPage />,
        children: [
          { index: true, element: <DashboardPage /> },
          { path: 'reports', element: <ReportsPage /> },
          { path: 'sales/new', element: <NewSalePage /> },
          { path: 'sales/:id', element: <SaleDetailPage /> },
          { path: 'sales/:id/edit', element: <EditSalePage /> },
          { path: 'expenses', element: <ExpensesPage /> },
          { path: 'expenses/new', element: <NewExpensePage /> },
          { path: 'expenses/:id', element: <EditExpensePage /> },
          { path: 'profit-loss', element: <ProfitLossPage /> },
          { path: 'imports', element: <ImportPage /> },
          { path: 'settings', element: <SettingsPage /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
];
