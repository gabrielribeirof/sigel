import {
  Permission,
  PermissionRequirement,
  type PermissionBit,
} from '../shared/auth/permissions'

const ROUTE_SEGMENTS = {
  users: 'users',
  employees: 'employees',
  roles: 'roles',
  categories: 'categories',
  equipments: 'equipments',
  promotions: 'promotions',
  operations: 'operations',
  customers: 'customers',
  suppliers: 'suppliers',
  rentals: 'rentals',
  returns: 'returns',
} as const

export const ROUTES = {
  login: '/login',
  dashboard: '/dashboard',
  users: `/dashboard/${ROUTE_SEGMENTS.users}`,
  employees: `/dashboard/${ROUTE_SEGMENTS.employees}`,
  roles: `/dashboard/${ROUTE_SEGMENTS.roles}`,
  categories: `/dashboard/${ROUTE_SEGMENTS.categories}`,
  equipments: `/dashboard/${ROUTE_SEGMENTS.equipments}`,
  promotions: `/dashboard/${ROUTE_SEGMENTS.promotions}`,
  customers: `/dashboard/${ROUTE_SEGMENTS.customers}`,
  suppliers: `/dashboard/${ROUTE_SEGMENTS.suppliers}`,
  rentals: `/dashboard/${ROUTE_SEGMENTS.rentals}`,
  returns: `/dashboard/${ROUTE_SEGMENTS.returns}`,
  operations: `/dashboard/${ROUTE_SEGMENTS.operations}`,
} as const

export const DASHBOARD_ROUTE_SEGMENTS = ROUTE_SEGMENTS

export const ROUTE_PERMISSIONS = {
  employees: PermissionRequirement.any(
    Permission.ManageEmployees,
    Permission.ManageUsers,
    Permission.ReadEmployees,
  ),
  users: Permission.ManageUsers,
  roles: PermissionRequirement.any(Permission.ManageRoles, Permission.ManageUsers),
  rentals: Permission.RegisterRentals,
  returns: Permission.RegisterReturns,
  categories: PermissionRequirement.any(Permission.ManageCatalog, Permission.ManageCategories),
  equipments: PermissionRequirement.any(Permission.ManageCatalog, Permission.ManageEquipments),
  promotions: PermissionRequirement.any(Permission.ManageCatalog, Permission.ManagePromotions),
  customers: Permission.ManageCustomers,
  suppliers: Permission.ManageSuppliers,
  operations: PermissionRequirement.any(
    Permission.ManageAcquisitionRequests,
    Permission.EvaluateAcquisitionRequests,
    Permission.ManageStockEntries,
    Permission.ReadReports,
    Permission.ReadFinancialTitles,
    Permission.SettleReceivables,
    Permission.SettlePayables,
  ),
} as const

export type NavItem = {
  path: string
  label: string
  end: boolean
  permission?: PermissionRequirement | PermissionBit
}

export const NAV_ITEMS: readonly NavItem[] = [
  { path: ROUTES.dashboard, label: 'Visão geral', end: true },
  { path: ROUTES.employees, label: 'Funcionários', end: false, permission: ROUTE_PERMISSIONS.employees },
  { path: ROUTES.users, label: 'Usuários', end: false, permission: ROUTE_PERMISSIONS.users },
  { path: ROUTES.roles, label: 'Perfis', end: false, permission: ROUTE_PERMISSIONS.roles },
  { path: ROUTES.customers, label: 'Clientes', end: false, permission: ROUTE_PERMISSIONS.customers },
  { path: ROUTES.suppliers, label: 'Fornecedores', end: false, permission: ROUTE_PERMISSIONS.suppliers },
  { path: ROUTES.rentals, label: 'Locações', end: false, permission: ROUTE_PERMISSIONS.rentals },
  { path: ROUTES.returns, label: 'Devolução e vistoria', end: false, permission: ROUTE_PERMISSIONS.returns },
  { path: ROUTES.categories, label: 'Categorias', end: false, permission: ROUTE_PERMISSIONS.categories },
  { path: ROUTES.equipments, label: 'Equipamentos', end: false, permission: ROUTE_PERMISSIONS.equipments },
  { path: ROUTES.promotions, label: 'Pacotes promocionais', end: false, permission: ROUTE_PERMISSIONS.promotions },
  { path: ROUTES.operations, label: 'Operações e relatórios', end: false, permission: ROUTE_PERMISSIONS.operations },
]
