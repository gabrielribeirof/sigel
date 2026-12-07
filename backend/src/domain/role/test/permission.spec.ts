import {
	Permission,
	allPermissionsMask,
	hasPermission,
	permissionEntries,
} from '../permission.js'

describe('Permission', () => {
	it('should expose all permissions and their combined mask', () => {
		const entries = permissionEntries()

		expect(entries).toHaveLength(19)
		expect(entries.map(entry => entry.key)).toEqual([
			'ManageUsers',
			'ManageEmployees',
			'ManageRoles',
			'ManageCategories',
			'ManageEquipments',
			'ManagePromotions',
			'ManageCustomers',
			'ManageSuppliers',
			'RegisterRentals',
			'RegisterReturns',
			'ReadEmployees',
			'ManageCatalog',
			'ManageAcquisitionRequests',
			'EvaluateAcquisitionRequests',
			'ManageStockEntries',
			'ReadReports',
			'ReadFinancialTitles',
			'SettleReceivables',
			'SettlePayables',
		])
		expect(entries.map(entry => entry.keyName)).toEqual([
			'Gerenciar usuários',
			'Gerenciar funcionários',
			'Gerenciar perfis',
			'Gerenciar categorias',
			'Gerenciar equipamentos',
			'Gerenciar pacotes promocionais',
			'Gerenciar clientes',
			'Gerenciar fornecedores',
			'Registrar locações',
			'Registrar devoluções e vistorias',
			'Consultar funcionários',
			'Gerenciar catálogo (categorias, equipamentos e promoções)',
			'Registrar solicitações de aquisição',
			'Avaliar solicitações de aquisição',
			'Registrar entradas de estoque',
			'Consultar relatórios',
			'Consultar títulos financeiros',
			'Quitar contas a receber',
			'Quitar contas a pagar',
		])
		expect(allPermissionsMask()).toBe(524287n)
		expect(hasPermission(allPermissionsMask(), Permission.ManageRoles)).toBe(true)
		expect(hasPermission(Permission.ManageUsers.value, Permission.ManageRoles)).toBe(false)
	})
})
