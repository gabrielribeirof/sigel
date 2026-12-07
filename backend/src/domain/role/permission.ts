import { PermissionBit } from './permission-bit.js'

export { PermissionBit }

export const Permission = {
	ManageUsers: PermissionBit.create(1n << 0n),
	ManageEmployees: PermissionBit.create(1n << 1n),
	ManageRoles: PermissionBit.create(1n << 2n),
	ManageCategories: PermissionBit.create(1n << 3n),
	ManageEquipments: PermissionBit.create(1n << 4n),
	ManagePromotions: PermissionBit.create(1n << 5n),
	ManageCustomers: PermissionBit.create(1n << 6n),
	ManageSuppliers: PermissionBit.create(1n << 7n),
	RegisterRentals: PermissionBit.create(1n << 8n),
	RegisterReturns: PermissionBit.create(1n << 9n),
	ReadEmployees: PermissionBit.create(1n << 10n),
	ManageCatalog: PermissionBit.create(1n << 11n),
	ManageAcquisitionRequests: PermissionBit.create(1n << 12n),
	EvaluateAcquisitionRequests: PermissionBit.create(1n << 13n),
	ManageStockEntries: PermissionBit.create(1n << 14n),
	ReadReports: PermissionBit.create(1n << 15n),
	ReadFinancialTitles: PermissionBit.create(1n << 16n),
	SettleReceivables: PermissionBit.create(1n << 17n),
	SettlePayables: PermissionBit.create(1n << 18n),
} as const

export type PermissionKey = keyof typeof Permission

export const PermissionKeyName: Record<PermissionKey, string> = {
	ManageUsers: 'Gerenciar usuários',
	ManageEmployees: 'Gerenciar funcionários',
	ManageRoles: 'Gerenciar perfis',
	ManageCategories: 'Gerenciar categorias',
	ManageEquipments: 'Gerenciar equipamentos',
	ManagePromotions: 'Gerenciar pacotes promocionais',
	ManageCustomers: 'Gerenciar clientes',
	ManageSuppliers: 'Gerenciar fornecedores',
	RegisterRentals: 'Registrar locações',
	RegisterReturns: 'Registrar devoluções e vistorias',
	ReadEmployees: 'Consultar funcionários',
	ManageCatalog: 'Gerenciar catálogo (categorias, equipamentos e promoções)',
	ManageAcquisitionRequests: 'Registrar solicitações de aquisição',
	EvaluateAcquisitionRequests: 'Avaliar solicitações de aquisição',
	ManageStockEntries: 'Registrar entradas de estoque',
	ReadReports: 'Consultar relatórios',
	ReadFinancialTitles: 'Consultar títulos financeiros',
	SettleReceivables: 'Quitar contas a receber',
	SettlePayables: 'Quitar contas a pagar',
}

export const allPermissionsMask = (): bigint =>
	Object.values(Permission).reduce((mask, bit) => mask | bit.value, 0n)

export const hasPermission = (mask: bigint, permission: PermissionBit): boolean =>
	(mask & permission.value) === permission.value

export const permissionEntries = (): Array<{
	key: PermissionKey
	keyName: string
	bit: PermissionBit
}> =>
	Object.entries(Permission).map(([key, bit]) => ({
		key: key as PermissionKey,
		keyName: PermissionKeyName[key as PermissionKey],
		bit,
	}))
