import { jest } from '@jest/globals'
import type { Repository } from 'typeorm'
import { EnvConfig } from '../../config/env/env.config.js'
import { VineEnvValidator } from '../../config/env/vine.env-validator.js'
import type { HttpMethod, HttpServer, RouteHandler } from '../../infrastructure/http/http.types.js'
import type { Authorizer } from '../../domain/auth/authorizer.js'
import { Permission } from '../../domain/role/permission.js'
import type { PermissionBit } from '../../domain/role/permission-bit.js'
import { PermissionRequirement } from '../../domain/role/permission-requirement.js'
import { ForbiddenError } from '../../shared/errors/app.error.js'
import type { CategoryTypeormEntity } from '../../config/typeorm/entities/category.typeorm-entity.js'
import type { EquipmentTypeormEntity } from '../../config/typeorm/entities/equipment.typeorm-entity.js'
import type { PromotionTypeormEntity } from '../../config/typeorm/entities/promotion.typeorm-entity.js'
import type { EntityManager } from 'typeorm'

await EnvConfig.init(new VineEnvValidator(), {
	HTTP_PORT: '4000',
	DATABASE_HOST: 'database',
	DATABASE_PORT: '5432',
	DATABASE_USER: 'myuser',
	DATABASE_PASSWORD: 'mypassword',
	DATABASE_NAME: 'mydatabase',
	JWT_SECRET: 'a-secret-with-at-least-thirty-two-characters',
})

const { CatalogController } = await import('../catalog/catalog.controller.js')

class InMemoryHttpServer implements HttpServer {
	public readonly routes = new Map<string, {
		handler: RouteHandler
		public?: boolean
	}>()

	public register(
		method: HttpMethod,
		path: string,
		handler: RouteHandler,
		options: { public?: boolean } = {},
	): void {
		this.routes.set(`${method} ${path}`, {
			handler,
			public: options.public,
		})
	}

	public listen(): void {}
}

class RecordingAuthorizer implements Authorizer {
	public readonly calls: Array<{
		userId: string | undefined
		requirement: unknown
	}> = []

	public constructor(private readonly shouldDeny: boolean = false) {}

	public async authorize(
		userId: string | undefined,
		requirement: PermissionBit | PermissionRequirement,
	): Promise<void> {
		this.calls.push({
			userId,
			requirement,
		})
		if (this.shouldDeny) {
			throw new ForbiddenError()
		}
	}
}

const emptyRepo = <T extends object>(): Repository<T> => ({ find: async () => [] }) as unknown as Repository<T>

describe('CatalogController', () => {
	afterEach(() => jest.restoreAllMocks())

	it('should register authenticated GET routes and protected write routes', () => {
		const httpServer = new InMemoryHttpServer()
		new CatalogController(
			httpServer,
			emptyRepo<CategoryTypeormEntity>(),
			emptyRepo<EquipmentTypeormEntity>(),
			emptyRepo<PromotionTypeormEntity>(),
			new RecordingAuthorizer(),
		)

		for (const resource of ['categories', 'equipments', 'promotions']) {
			expect(httpServer.routes.get(`GET /${resource}`)?.public).toBeFalsy()
			expect(httpServer.routes.get(`POST /${resource}`)?.public).toBeFalsy()
			expect(httpServer.routes.get(`PUT /${resource}/:id`)?.public).toBeFalsy()
			expect(httpServer.routes.get(`DELETE /${resource}/:id`)?.public).toBeFalsy()
		}
	})

	it('should authorize catalog reads with the matching view permission', async () => {
		const httpServer = new InMemoryHttpServer()
		const authorizer = new RecordingAuthorizer(true)
		const sut = new CatalogController(
			httpServer,
			emptyRepo<CategoryTypeormEntity>(),
			emptyRepo<EquipmentTypeormEntity>(),
			emptyRepo<PromotionTypeormEntity>(),
			authorizer,
		)

		await expect(sut.list('categories', {
			params: {},
			query: {},
			body: {},
			userId: 'user-1',
		})).rejects.toThrow(ForbiddenError)

		expect(authorizer.calls).toHaveLength(1)
		expect(authorizer.calls[0].requirement).toEqual(
			PermissionRequirement.any(
				Permission.ManageCatalog,
				Permission.ManageCategories,
				Permission.ManageEquipments,
			),
		)
	})

	it('updates unit display codes transactionally without changing UUID identifiers', async () => {
		const { TypeORMDataSource } = await import('../../config/typeorm/data-source.js')
		const equipmentId = '01900000-0000-7000-8000-000000000101'
		const categoryId = '01900000-0000-7000-8000-000000000102'
		const existing = {
			id: equipmentId,
			code: 'AUD-001',
			name: 'Caixa ativa',
			categoryId,
			dailyRate: 100,
			storageInstructions: null,
		} as EquipmentTypeormEntity
		const saved = {
			...existing,
			code: 'AUD-101',
		}
		const equipmentRepositoryMock = { findOneBy: jest.fn().mockResolvedValue(existing) }
		const categoryRepositoryMock = { findOneBy: jest.fn().mockResolvedValue({ id: categoryId }) }
		const equipmentRepository = equipmentRepositoryMock as unknown as Repository<EquipmentTypeormEntity>
		const categoryRepository = categoryRepositoryMock as unknown as Repository<CategoryTypeormEntity>
		const query = jest.fn().mockResolvedValue([])
		const save = jest.fn().mockResolvedValue(saved)
		const manager = {
			getRepository: jest.fn().mockReturnValue({ save }),
			query,
		} as unknown as EntityManager
		const transaction = jest.spyOn(TypeORMDataSource, 'transaction')
		transaction.mockImplementation(async callback => callback(manager))
		const sut = new CatalogController(
			new InMemoryHttpServer(),
			categoryRepository,
			equipmentRepository,
			emptyRepo<PromotionTypeormEntity>(),
			new RecordingAuthorizer(),
		)

		const response = await sut.save('equipments', {
			params: { id: equipmentId },
			query: {},
			body: {
				code: 'AUD-101',
				name: existing.name,
				categoryId,
				dailyRate: existing.dailyRate,
			},
			userId: 'user-id',
		})

		expect(response.body).toMatchObject({
			id: equipmentId,
			code: 'AUD-101',
		})
		expect(query).toHaveBeenCalledWith(
			expect.stringContaining('SET code = $1 || \'-\' || unit_number::text'),
			['AUD-101', equipmentId],
		)
	})

	it.each([
		['categories', Permission.ManageCategories],
		['equipments', Permission.ManageEquipments],
		['promotions', Permission.ManagePromotions],
	] as const)('should authorize %s mutations with the matching permission', async (resource, permission) => {
		const httpServer = new InMemoryHttpServer()
		const authorizer = new RecordingAuthorizer(true)
		const sut = new CatalogController(
			httpServer,
			emptyRepo<CategoryTypeormEntity>(),
			emptyRepo<EquipmentTypeormEntity>(),
			emptyRepo<PromotionTypeormEntity>(),
			authorizer,
		)

		await expect(sut.save(resource, {
			params: {},
			query: {},
			body: {},
			userId: 'user-1',
		})).rejects.toThrow(ForbiddenError)

		await expect(sut.remove(resource, {
			params: { id: 'item-1' },
			query: {},
			body: {},
			userId: 'user-1',
		})).rejects.toThrow(ForbiddenError)

		expect(authorizer.calls).toEqual([
			{
				userId: 'user-1',
				requirement: PermissionRequirement.any(Permission.ManageCatalog, permission),
			},
			{
				userId: 'user-1',
				requirement: PermissionRequirement.any(Permission.ManageCatalog, permission),
			},
		])
	})

	it('lists categories, equipments with unit counts, and promotions with equipmentIds', async () => {
		const { TypeORMDataSource } = await import('../../config/typeorm/data-source.js')
		const eq1 = {
			id: '01900000-0000-7000-8000-000000000101',
			name: 'Caixa',
		} as EquipmentTypeormEntity
		const eq2 = {
			id: '01900000-0000-7000-8000-000000000102',
			name: 'Mesa',
		} as EquipmentTypeormEntity
		const cat1 = {
			id: '01900000-0000-7000-8000-000000000103',
			name: 'Som',
		} as CategoryTypeormEntity
		const promo1 = {
			id: '01900000-0000-7000-8000-000000000104',
			name: 'Festa Junina',
		} as PromotionTypeormEntity

		const httpServer = new InMemoryHttpServer()
		new CatalogController(
			httpServer,
			{ find: jest.fn().mockResolvedValue([cat1]) } as unknown as Repository<CategoryTypeormEntity>,
			{ find: jest.fn().mockResolvedValue([eq1, eq2]) } as unknown as Repository<EquipmentTypeormEntity>,
			{ find: jest.fn().mockResolvedValue([promo1]) } as unknown as Repository<PromotionTypeormEntity>,
			new RecordingAuthorizer(),
		)

		const req = {
			params: {},
			query: {},
			body: {},
			userId: 'user-1',
		}
		const catRes = await httpServer.routes.get('GET /categories')!.handler(req)
		expect(catRes.statusCode).toBe(200)
		expect(catRes.body).toEqual([cat1])

		jest.spyOn(TypeORMDataSource, 'query').mockResolvedValueOnce([{
			equipmentId: eq1.id,
			availableQuantity: 3,
			rentedQuantity: 1,
			maintenanceQuantity: 0,
			inServiceQuantity: 1,
			writtenOffQuantity: 0,
		}])
		const eqRes = await httpServer.routes.get('GET /equipments')!.handler(req)
		expect(eqRes.statusCode).toBe(200)
		expect(eqRes.body).toEqual([
			{
				...eq1,
				availableQuantity: 3,
				rentedQuantity: 1,
				maintenanceQuantity: 0,
				inServiceQuantity: 1,
				writtenOffQuantity: 0,
			},
			{
				...eq2,
				availableQuantity: 0,
				rentedQuantity: 0,
				maintenanceQuantity: 0,
				inServiceQuantity: 0,
				writtenOffQuantity: 0,
			},
		])

		jest.spyOn(TypeORMDataSource, 'query').mockResolvedValueOnce([{ equipment_id: eq1.id }])
		const promoRes = await httpServer.routes.get('GET /promotions')!.handler(req)
		expect(promoRes.statusCode).toBe(200)
		expect(promoRes.body).toEqual([{
			...promo1,
			equipmentIds: [eq1.id],
		}])
	})

	it('lists equipment units and validates equipment id', async () => {
		const { TypeORMDataSource } = await import('../../config/typeorm/data-source.js')
		const httpServer = new InMemoryHttpServer()
		new CatalogController(
			httpServer,
			emptyRepo<CategoryTypeormEntity>(),
			emptyRepo<EquipmentTypeormEntity>(),
			emptyRepo<PromotionTypeormEntity>(),
			new RecordingAuthorizer(),
		)

		const handler = httpServer.routes.get('GET /equipments/:id/units')!.handler
		expect((await handler({
			params: { id: 'bad' },
			query: {},
			body: {},
			userId: 'u',
		})).statusCode).toBe(400)

		jest.spyOn(TypeORMDataSource, 'query').mockResolvedValueOnce([{
			id: 'u1',
			code: 'SOM-1',
		}])
		const res = await handler({
			params: { id: '01900000-0000-7000-8000-000000000101' },
			query: {},
			body: {},
			userId: 'u',
		})
		expect(res.statusCode).toBe(200)
		expect(res.body).toEqual([{
			id: 'u1',
			code: 'SOM-1',
		}])
	})

	it('writes off equipment units and handles validation, not found, and conflict', async () => {
		const { TypeORMDataSource } = await import('../../config/typeorm/data-source.js')
		const httpServer = new InMemoryHttpServer()
		new CatalogController(
			httpServer,
			emptyRepo<CategoryTypeormEntity>(),
			emptyRepo<EquipmentTypeormEntity>(),
			emptyRepo<PromotionTypeormEntity>(),
			new RecordingAuthorizer(),
		)
		const handler = httpServer.routes.get('PATCH /equipments/:equipmentId/units/:unitId/write-off')!.handler
		const equipmentId = '01900000-0000-7000-8000-000000000101'
		const unitId = '01900000-0000-7000-8000-000000000102'

		expect((await handler({
			params: {
				equipmentId: 'bad',
				unitId,
			},
			query: {},
			body: {},
			userId: 'u',
		})).statusCode).toBe(400)

		expect((await handler({
			params: {
				equipmentId,
				unitId,
			},
			query: {},
			body: { note: 'a'.repeat(501) },
			userId: 'u',
		})).statusCode).toBe(400)

		const runTx = (query: jest.Mock) => jest.spyOn(TypeORMDataSource, 'transaction')
			.mockImplementation(async callback => callback({ query } as unknown as EntityManager))

		runTx(jest.fn().mockResolvedValueOnce([{ id: 'emp-1' }]).mockResolvedValueOnce([]))
		expect((await handler({
			params: {
				equipmentId,
				unitId,
			},
			query: {},
			body: null,
			userId: 'u',
		})).statusCode).toBe(404)

		runTx(jest.fn()
			.mockResolvedValueOnce([{ id: 'emp-1' }])
			.mockResolvedValueOnce([{
				id: unitId,
				code: 'SOM-1',
				status: 'locado',
			}]))
		expect((await handler({
			params: {
				equipmentId,
				unitId,
			},
			query: {},
			body: { note: '' },
			userId: 'u',
		})).statusCode).toBe(409)

		runTx(jest.fn()
			.mockResolvedValueOnce([{ id: 'emp-1' }])
			.mockResolvedValueOnce([{
				id: unitId,
				code: 'SOM-1',
				status: 'disponivel',
			}])
			.mockResolvedValue([]))
		const ok = await handler({
			params: {
				equipmentId,
				unitId,
			},
			query: {},
			body: { note: 'Quebrado' },
			userId: 'u',
		})
		expect(ok.statusCode).toBe(200)
		expect(ok.body).toEqual({
			id: unitId,
			code: 'SOM-1',
			status: 'baixado',
		})
	})

	it('saves and validates categories, equipments, and promotions, and removes records', async () => {
		const { TypeORMDataSource } = await import('../../config/typeorm/data-source.js')
		const categoryId = '01900000-0000-7000-8000-000000000201'
		const equipmentId = '01900000-0000-7000-8000-000000000202'
		const promoId = '01900000-0000-7000-8000-000000000203'

		const catRepo = {
			find: jest.fn(),
			findOneBy: jest.fn(),
			save: jest.fn(async (data: unknown) => data),
			delete: jest.fn(),
		}
		const eqRepo = {
			find: jest.fn(),
			findOneBy: jest.fn(),
			save: jest.fn(async (data: unknown) => data),
			delete: jest.fn(),
		}
		const promoRepo = {
			find: jest.fn(),
			findOneBy: jest.fn(),
			save: jest.fn(async (data: unknown) => data),
			delete: jest.fn(),
		}
		const httpServer = new InMemoryHttpServer()
		const sut = new CatalogController(
			httpServer,
			catRepo as unknown as Repository<CategoryTypeormEntity>,
			eqRepo as unknown as Repository<EquipmentTypeormEntity>,
			promoRepo as unknown as Repository<PromotionTypeormEntity>,
			new RecordingAuthorizer(),
		)

		// Invalid body / missing required field / not found on update
		expect((await sut.save('categories', {
			params: {},
			query: {},
			body: null,
			userId: 'u',
		})).statusCode).toBe(400)
		expect((await sut.save('categories', {
			params: {},
			query: {},
			body: { name: '  ' },
			userId: 'u',
		})).statusCode).toBe(400)
		catRepo.findOneBy.mockResolvedValueOnce(null)
		expect((await sut.save('categories', {
			params: { id: categoryId },
			query: {},
			body: { name: 'Som' },
			userId: 'u',
		})).statusCode).toBe(404)

		// Create category via registered route
		const createdCat = await httpServer.routes.get('POST /categories')!.handler({
			params: {},
			query: {},
			body: {
				name: 'Som',
				description: 'Audio',
			},
			userId: 'u',
		})
		expect(createdCat.statusCode).toBe(201)

		// Equipment validations
		expect((await sut.save('equipments', {
			params: {},
			query: {},
			body: { status: 'disponivel' },
			userId: 'u',
		})).statusCode).toBe(400)

		expect((await sut.save('equipments', {
			params: {},
			query: {},
			body: {
				code: 'S1',
				name: 'Caixa',
				categoryId,
				dailyRate: -5,
			},
			userId: 'u',
		})).statusCode).toBe(400)

		catRepo.findOneBy.mockResolvedValueOnce(null)
		expect((await sut.save('equipments', {
			params: {},
			query: {},
			body: {
				code: 'S1',
				name: 'Caixa',
				categoryId,
				dailyRate: 10,
			},
			userId: 'u',
		})).statusCode).toBe(400)

		// Promotion validations
		const validPromo = {
			name: 'Natal',
			startDate: '2026-12-01',
			endDate: '2026-12-31',
			discountPercent: 15,
			rentalTarget: 10,
			equipmentIds: [equipmentId],
		}
		expect((await sut.save('promotions', {
			params: {},
			query: {},
			body: {
				...validPromo,
				startDate: '2026-02-30',
			},
			userId: 'u',
		})).statusCode).toBe(400)
		expect((await sut.save('promotions', {
			params: {},
			query: {},
			body: {
				...validPromo,
				startDate: '2026-12-31',
				endDate: '2026-12-01',
			},
			userId: 'u',
		})).statusCode).toBe(400)
		expect((await sut.save('promotions', {
			params: {},
			query: {},
			body: {
				...validPromo,
				discountPercent: 120,
			},
			userId: 'u',
		})).statusCode).toBe(400)
		expect((await sut.save('promotions', {
			params: {},
			query: {},
			body: {
				...validPromo,
				rentalTarget: 0,
			},
			userId: 'u',
		})).statusCode).toBe(400)
		expect((await sut.save('promotions', {
			params: {},
			query: {},
			body: {
				...validPromo,
				equipmentIds: [123],
			},
			userId: 'u',
		})).statusCode).toBe(400)

		// Promotion with missing equipment in transaction
		jest.spyOn(TypeORMDataSource, 'transaction').mockImplementationOnce(async callback => callback({
			getRepository: () => ({ findOneBy: jest.fn().mockResolvedValue(null) }),
			query: jest.fn(),
		} as unknown as EntityManager))
		expect((await sut.save('promotions', {
			params: {},
			query: {},
			body: validPromo,
			userId: 'u',
		})).body).toEqual({ message: 'Equipamento inexistente' })

		// Create promotion successfully
		const promoQuery = jest.fn().mockResolvedValue([])
		jest.spyOn(TypeORMDataSource, 'transaction').mockImplementationOnce(async callback => callback({
			getRepository: () => ({
				findOneBy: jest.fn().mockResolvedValue({ id: equipmentId }),
				save: jest.fn(async (d: unknown) => d),
			}),
			query: promoQuery,
		} as unknown as EntityManager))
		const createdPromo = await httpServer.routes.get('PUT /promotions/:id')!.handler({
			params: {},
			query: {},
			body: validPromo,
			userId: 'u',
		})
		expect(createdPromo.statusCode).toBe(201)
		expect(promoQuery).toHaveBeenCalledWith(
			expect.stringContaining('INSERT INTO promotion_equipments'),
			[expect.any(String), equipmentId],
		)

		// Remove: 200, 404, and FK error (400)
		catRepo.delete.mockResolvedValueOnce({ affected: 1 })
		expect((await httpServer.routes.get('DELETE /categories/:id')!.handler({
			params: { id: categoryId },
			query: {},
			body: {},
			userId: 'u',
		})).statusCode).toBe(200)

		catRepo.delete.mockResolvedValueOnce({ affected: 0 })
		expect((await sut.remove('categories', {
			params: { id: promoId },
			query: {},
			body: {},
			userId: 'u',
		})).statusCode).toBe(404)

		catRepo.delete.mockRejectedValueOnce(new Error('FK violation'))
		expect((await sut.remove('categories', {
			params: { id: categoryId },
			query: {},
			body: {},
			userId: 'u',
		})).statusCode).toBe(400)
	})
})
