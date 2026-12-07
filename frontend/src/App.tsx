import { CatalogPage } from './pages/catalog/catalog.page'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './shared/auth/auth.context'
import { DashboardLayout } from './pages/dashboard/dashboard.layout'
import { DashboardOverview } from './pages/dashboard/dashboard.page'
import { EmployeesPage } from './pages/employees/employees.page'
import { LoginPage } from './pages/login/login.page'
import { RolesPage } from './pages/roles/roles.page'
import { UsersPage } from './pages/users/users.page'
import { PartiesPage } from './pages/parties/parties.page'
import { RentalsPage } from './pages/rentals/rentals.page'
import { ReturnsPage } from './pages/returns/returns.page'
import { OperationsPage } from './pages/operations/operations.page'
import { PermissionRoute, ProtectedRoute, PublicRoute } from './app/route-guards'
import { DASHBOARD_ROUTE_SEGMENTS, ROUTE_PERMISSIONS, ROUTES } from './app/routes'

function AppRoutes() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<PublicRoute />}>
          <Route path={ROUTES.login} element={<LoginPage />} />
        </Route>
        <Route element={<ProtectedRoute />}>
          <Route element={<DashboardLayout />} path={ROUTES.dashboard}>
            <Route index element={<DashboardOverview />} />
            <Route element={<PermissionRoute permission={ROUTE_PERMISSIONS.categories} />}>
              <Route path={DASHBOARD_ROUTE_SEGMENTS.categories} element={<CatalogPage kind="categories" />} />
            </Route>
            <Route element={<PermissionRoute permission={ROUTE_PERMISSIONS.equipments} />}>
              <Route path={DASHBOARD_ROUTE_SEGMENTS.equipments} element={<CatalogPage kind="equipments" />} />
            </Route>
            <Route element={<PermissionRoute permission={ROUTE_PERMISSIONS.promotions} />}>
              <Route path={DASHBOARD_ROUTE_SEGMENTS.promotions} element={<CatalogPage kind="promotions" />} />
            </Route>
            <Route element={<PermissionRoute permission={ROUTE_PERMISSIONS.rentals} />}>
              <Route path={DASHBOARD_ROUTE_SEGMENTS.rentals} element={<RentalsPage />} />
            </Route>
            <Route element={<PermissionRoute permission={ROUTE_PERMISSIONS.returns} />}>
              <Route path={DASHBOARD_ROUTE_SEGMENTS.returns} element={<ReturnsPage />} />
            </Route>
            <Route element={<PermissionRoute permission={ROUTE_PERMISSIONS.operations} />}>
              <Route path={DASHBOARD_ROUTE_SEGMENTS.operations} element={<OperationsPage />} />
            </Route>
            <Route element={<PermissionRoute permission={ROUTE_PERMISSIONS.customers} />}>
              <Route element={<PartiesPage key="customers" kind="customers" />} path={DASHBOARD_ROUTE_SEGMENTS.customers} />
            </Route>
            <Route element={<PermissionRoute permission={ROUTE_PERMISSIONS.suppliers} />}>
              <Route element={<PartiesPage key="suppliers" kind="suppliers" />} path={DASHBOARD_ROUTE_SEGMENTS.suppliers} />
            </Route>
            <Route element={<PermissionRoute permission={ROUTE_PERMISSIONS.users} />}>
              <Route element={<UsersPage />} path={DASHBOARD_ROUTE_SEGMENTS.users} />
            </Route>
            <Route element={<PermissionRoute permission={ROUTE_PERMISSIONS.employees} />}>
              <Route element={<EmployeesPage />} path={DASHBOARD_ROUTE_SEGMENTS.employees} />
            </Route>
            <Route element={<PermissionRoute permission={ROUTE_PERMISSIONS.roles} />}>
              <Route element={<RolesPage />} path={DASHBOARD_ROUTE_SEGMENTS.roles} />
            </Route>
          </Route>
        </Route>
        <Route element={<Navigate replace to={ROUTES.login} />} path="*" />
      </Routes>
    </BrowserRouter>
  )
}

export function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  )
}
