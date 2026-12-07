import { RoleController } from '../roles/roles.controller.js'
import { RoleService } from '../../services/role.service.js'
import { InMemoryRoleRepository } from '../../infrastructure/repositories/in-memory/in-memory-role.repository.js'
import type { HttpServer, RouteHandler } from '../../infrastructure/http/http.types.js'
import type { Authorizer } from '../../domain/auth/authorizer.js'
import { ForbiddenError } from '../../shared/errors/app.error.js'
import { Permission } from '../../domain/role/permission.js'
import type { PermissionBit } from '../../domain/role/permission-bit.js'
import { PermissionRequirement } from '../../domain/role/permission-requirement.js'
import { Role } from '../../domain/role/role.js'

class InMemoryHttpServer implements HttpServer {
	public readonly routes = new Map<string, RouteHandler>()

	public register(method: string, path: string, handler: RouteHandler): void {
		this.routes.set(`${method} ${path}`, handler)
	}

	public listen(): void {}
}

class AllowingAuthorizer implements Authorizer {
	public async authorize(): Promise<void> {}
}

class DenyingAuthorizer implements Authorizer {
	public async authorize(): Promise<void> {
		throw new ForbiddenError()
	}
}

class RecordingAuthorizer implements Authorizer {
	public requirement: PermissionBit | PermissionRequirement | undefined

	public async authorize(
		_userId: string | undefined,
		requirement: PermissionBit | PermissionRequirement,
	): Promise<void> {
		this.requirement = requirement
	}
}

describe('RoleController', () => {
	it('should register role routes', () => {
		const httpServer = new InMemoryHttpServer()
		new RoleController(new RoleService(new InMemoryRoleRepository()), new AllowingAuthorizer(), httpServer)

		expect(httpServer.routes.has('POST /roles')).toBe(true)
		expect(httpServer.routes.has('GET /permissions')).toBe(true)
	})

	it('should return permissions with Portuguese keyName', async () => {
		const httpServer = new InMemoryHttpServer()
		new RoleController(new RoleService(new InMemoryRoleRepository()), new AllowingAuthorizer(), httpServer)
		const handler = httpServer.routes.get('GET /permissions')

		const response = await handler?.({
			body: {},
			params: {},
			query: {},
		})

		expect(response?.statusCode).toBe(200)
		expect(response?.body).toEqual([
			{
				key: 'ManageUsers',
				keyName: 'Gerenciar usuários',
				bit: '1',
			},
			{
				key: 'ManageEmployees',
				keyName: 'Gerenciar funcionários',
				bit: '2',
			},
			{
				key: 'ManageRoles',
				keyName: 'Gerenciar perfis',
				bit: '4',
			},
			{
				key: 'ManageCategories',
				keyName: 'Gerenciar categorias',
				bit: '8',
			},
			{
				key: 'ManageEquipments',
				keyName: 'Gerenciar equipamentos',
				bit: '16',
			},
			{
				key: 'ManagePromotions',
				keyName: 'Gerenciar pacotes promocionais',
				bit: '32',
			},
			{
				key: 'ManageCustomers',
				keyName: 'Gerenciar clientes',
				bit: '64',
			},
			{
				key: 'ManageSuppliers',
				keyName: 'Gerenciar fornecedores',
				bit: '128',
			},
			{
				key: 'RegisterRentals',
				keyName: 'Registrar locações',
				bit: '256',
			},
			{
				key: 'RegisterReturns',
				keyName: 'Registrar devoluções e vistorias',
				bit: '512',
			},
			{
				key: 'ReadEmployees',
				keyName: 'Consultar funcionários',
				bit: '1024',
			},
			{
				key: 'ManageCatalog',
				keyName: 'Gerenciar catálogo (categorias, equipamentos e promoções)',
				bit: '2048',
			},
			{
				key: 'ManageAcquisitionRequests',
				keyName: 'Registrar solicitações de aquisição',
				bit: '4096',
			},
			{
				key: 'EvaluateAcquisitionRequests',
				keyName: 'Avaliar solicitações de aquisição',
				bit: '8192',
			},
			{
				key: 'ManageStockEntries',
				keyName: 'Registrar entradas de estoque',
				bit: '16384',
			},
			{
				key: 'ReadReports',
				keyName: 'Consultar relatórios',
				bit: '32768',
			},
			{
				key: 'ReadFinancialTitles',
				keyName: 'Consultar títulos financeiros',
				bit: '65536',
			},
			{
				key: 'SettleReceivables',
				keyName: 'Quitar contas a receber',
				bit: '131072',
			},
			{
				key: 'SettlePayables',
				keyName: 'Quitar contas a pagar',
				bit: '262144',
			},
		])
	})

	it('should reject unauthorized requests with ForbiddenError', async () => {
		const httpServer = new InMemoryHttpServer()
		const sut = new RoleController(
			new RoleService(new InMemoryRoleRepository()),
			new DenyingAuthorizer(),
			httpServer,
		)

		await expect(sut.list({
			body: {},
			params: {},
			query: {},
		})).rejects.toThrow(ForbiddenError)
	})

	it('allows users with ManageUsers to read permission labels', async () => {
		const authorizer = new RecordingAuthorizer()
		const httpServer = new InMemoryHttpServer()
		new RoleController(new RoleService(new InMemoryRoleRepository()), authorizer, httpServer)

		await httpServer.routes.get('GET /permissions')?.({
			body: {},
			params: {},
			query: {},
			userId: 'user-id',
		})

		expect(authorizer.requirement).toBeInstanceOf(PermissionRequirement)
		if (!(authorizer.requirement instanceof PermissionRequirement)) {
			throw new Error('Expected a permission requirement.')
		}
		const role = Role.create({ name: 'User manager' })
		role.grant(Permission.ManageUsers)
		expect(role.has(Permission.ManageRoles)).toBe(false)
		expect(authorizer.requirement.isSatisfiedBy(role)).toBe(true)
	})

	it('creates, lists, updates, and deletes roles through registered routes', async () => {
		const httpServer = new InMemoryHttpServer()
		new RoleController(new RoleService(new InMemoryRoleRepository()), new AllowingAuthorizer(), httpServer)

		const created = await httpServer.routes.get('POST /roles')!({
			body: {
				name: 'Operador',
				permissionsMask: '3',
			},
			params: {},
			query: {},
			userId: 'u1',
		})
		expect(created.statusCode).toBe(201)
		const roleId = (created.body as { id: string }).id

		const listed = await httpServer.routes.get('GET /roles')!({
			body: {},
			params: {},
			query: {},
			userId: 'u1',
		})
		expect(listed.statusCode).toBe(200)
		expect(listed.body).toHaveLength(1)

		const updated = await httpServer.routes.get('PUT /roles/:id')!({
			body: {
				name: 'Operador Senior',
				permissionsMask: '7',
			},
			params: { id: roleId },
			query: {},
			userId: 'u1',
		})
		expect(updated.statusCode).toBe(200)
		expect((updated.body as { name: string }).name).toBe('Operador Senior')

		const removed = await httpServer.routes.get('DELETE /roles/:id')!({
			body: {},
			params: { id: roleId },
			query: {},
			userId: 'u1',
		})
		expect(removed.statusCode).toBe(200)
	})
})
