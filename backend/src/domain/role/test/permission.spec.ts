import {
	Permission,
	allPermissionsMask,
	hasPermission,
	permissionEntries,
} from '../permission.js'

describe('Permission', () => {
	it('should expose all permissions and their combined mask', () => {
		const entries = permissionEntries()

		expect(entries).toHaveLength(10)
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
		])
		expect(allPermissionsMask()).toBe(1023n)
		expect(hasPermission(allPermissionsMask(), Permission.ManageRoles)).toBe(true)
		expect(hasPermission(Permission.ManageUsers.value, Permission.ManageRoles)).toBe(false)
	})
})
