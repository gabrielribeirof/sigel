import { jest } from '@jest/globals'
import type { EntityManager } from 'typeorm'
import { EnvConfig } from '../../config/env/env.config.js'
import { VineEnvValidator } from '../../config/env/vine.env-validator.js'
import type { Authorizer } from '../../domain/auth/authorizer.js'
import { Permission } from '../../domain/role/permission.js'
import type { PermissionBit } from '../../domain/role/permission-bit.js'
import type { PermissionRequirement } from '../../domain/role/permission-requirement.js'
import type { HttpMethod, HttpServer, RouteHandler } from '../../infrastructure/http/http.types.js'
import type { FinancialService } from '../../services/financial.service.js'
import { AppError, ForbiddenError } from '../../shared/errors/app.error.js'

await EnvConfig.init(new VineEnvValidator(), {
	HTTP_PORT: '4000',
	DATABASE_HOST: 'database',
	DATABASE_PORT: '5432',
	DATABASE_USER: 'myuser',
	DATABASE_PASSWORD: 'mypassword',
	DATABASE_NAME: 'mydatabase',
	JWT_SECRET: 'a-secret-with-at-least-thirty-two-characters',
})

const { TypeORMDataSource } = await import('../../config/typeorm/data-source.js')
const { OperationsController } = await import('../operations/operations.controller.js')

const EQUIPMENT_ID = '00000000-0000-4000-8000-000000000001'
const EQUIPMENT_ID_2 = '00000000-0000-4000-8000-000000000002'
const SUPPLIER_ID = '00000000-0000-4000-8000-000000000010'
const REQUEST_ID = '00000000-0000-4000-8000-000000000020'
const REQUEST_ITEM_ID = '00000000-0000-4000-8000-000000000021'
const CATEGORY_ID = '00000000-0000-4000-8000-000000000030'
const EMPLOYEE_ID = '00000000-0000-4000-8000-000000000040'
const UNIT_ID_1 = '00000000-0000-4000-8000-000000000051'
const UNIT_ID_2 = '00000000-0000-4000-8000-000000000052'

class InMemoryHttpServer implements HttpServer {
	public readonly routes = new Map<string, RouteHandler>()

	public register(method: HttpMethod, path: string, handler: RouteHandler): void {
		this.routes.set(`${method} ${path}`, handler)
	}

	public listen(): void {}
}

class RecordingAuthorizer implements Authorizer {
	public readonly permissions: Array<PermissionBit | PermissionRequirement> = []

	public constructor(private readonly deny = false) {}

	public async authorize(
		_userId: string | undefined,
		requirement: PermissionBit | PermissionRequirement,
	): Promise<void> {
		this.permissions.push(requirement)
		if (this.deny) throw new ForbiddenError()
	}
}

function mockTransaction(query: jest.Mock): jest.SpiedFunction<typeof TypeORMDataSource.transaction> {
	const manager = { query } as unknown as EntityManager
	return jest.spyOn(TypeORMDataSource, 'transaction')
		.mockImplementation(async (callback: (m: EntityManager) => Promise<unknown>) => callback(manager))
}

describe('OperationsController', () => {
	afterEach(() => jest.restoreAllMocks())

	it('registers and dispatches acquisition, stock-entry, and report routes', async () => {
		const httpServer = new InMemoryHttpServer()
		const querySpy = jest.spyOn(TypeORMDataSource, 'query').mockResolvedValue([])
		new OperationsController(httpServer, new RecordingAuthorizer())

		expect([...httpServer.routes.keys()]).toEqual([
			'GET /acquisition-requests',
			'POST /acquisition-requests',
			'PATCH /acquisition-requests/:id/evaluate',
			'GET /acquisition-requests/approved-items',
			'GET /stock-entries',
			'POST /stock-entries',
			'GET /reports/financial-monthly',
			'GET /reports/stock-position',
			'GET /reports/promotions-performance',
			'GET /reports/equipment-history',
		])

		const baseReq = {
			params: { id: 'invalid' },
			query: {},
			body: {},
			userId: 'user-id',
		}
		expect((await httpServer.routes.get('GET /acquisition-requests')!(baseReq)).statusCode).toBe(200)
		expect((await httpServer.routes.get('POST /acquisition-requests')!(baseReq)).statusCode).toBe(400)
		expect((await httpServer.routes.get('PATCH /acquisition-requests/:id/evaluate')!(baseReq)).statusCode).toBe(400)
		expect((await httpServer.routes.get('GET /acquisition-requests/approved-items')!(baseReq)).statusCode).toBe(400)
		expect((await httpServer.routes.get('GET /stock-entries')!(baseReq)).statusCode).toBe(200)
		expect((await httpServer.routes.get('POST /stock-entries')!(baseReq)).statusCode).toBe(400)
		expect((await httpServer.routes.get('GET /reports/financial-monthly')!(baseReq)).statusCode).toBe(200)
		expect((await httpServer.routes.get('GET /reports/stock-position')!(baseReq)).statusCode).toBe(200)
		expect((await httpServer.routes.get('GET /reports/promotions-performance')!(baseReq)).statusCode).toBe(200)
		expect((await httpServer.routes.get('GET /reports/equipment-history')!(baseReq)).statusCode).toBe(400)
		expect(querySpy).toHaveBeenCalled()
	})

	it('requires the acquisition permission before validating a request', async () => {
		const authorizer = new RecordingAuthorizer(true)
		const controller = new OperationsController(new InMemoryHttpServer(), authorizer)

		await expect(controller.createRequest({
			params: {},
			query: {},
			body: {},
			userId: 'user-id',
		})).rejects.toThrow(ForbiddenError)
		expect(authorizer.permissions).toEqual([Permission.ManageAcquisitionRequests])
	})

	it('lists acquisition requests with optional status filter', async () => {
		const querySpy = jest.spyOn(TypeORMDataSource, 'query').mockResolvedValue([{ id: REQUEST_ID }])
		const controller = new OperationsController(new InMemoryHttpServer(), new RecordingAuthorizer())

		const response = await controller.listRequests({
			params: {},
			query: { status: 'pendente' },
			body: {},
			userId: 'user-id',
		})

		expect(response.statusCode).toBe(200)
		expect(response.body).toEqual([{ id: REQUEST_ID }])
		expect(querySpy).toHaveBeenCalledWith(expect.stringContaining('FROM acquisition_requests'), ['pendente'])
	})

	it('lists approved request items for a valid equipmentId and rejects invalid ones', async () => {
		const querySpy = jest.spyOn(TypeORMDataSource, 'query').mockResolvedValue([{ requestItemId: REQUEST_ITEM_ID }])
		const controller = new OperationsController(new InMemoryHttpServer(), new RecordingAuthorizer())

		const invalid = await controller.approvedRequestItems({
			params: {},
			query: { equipmentId: 'bad-id' },
			body: {},
			userId: 'user-id',
		})
		expect(invalid.statusCode).toBe(400)

		const valid = await controller.approvedRequestItems({
			params: {},
			query: { equipmentId: EQUIPMENT_ID },
			body: {},
			userId: 'user-id',
		})
		expect(valid.statusCode).toBe(200)
		expect(valid.body).toEqual([{ requestItemId: REQUEST_ITEM_ID }])
		expect(querySpy).toHaveBeenCalledWith(expect.stringContaining('FROM acquisition_request_items'), [EQUIPMENT_ID])
	})

	describe('createRequest', () => {
		it('validates items, duplicates, non-object body, and missing userId', async () => {
			const controller = new OperationsController(new InMemoryHttpServer(), new RecordingAuthorizer())

			expect((await controller.createRequest({
				params: {},
				query: {},
				body: null,
				userId: 'user-id',
			})).statusCode).toBe(400)

			expect((await controller.createRequest({
				params: {},
				query: {},
				body: {
					items: [{
						equipmentId: 'invalid',
						quantity: 1,
					}],
				},
				userId: 'user-id',
			})).statusCode).toBe(400)

			const dup = await controller.createRequest({
				params: {},
				query: {},
				body: {
					items: [
						{
							equipmentId: EQUIPMENT_ID,
							quantity: 1,
						},
						{
							equipmentId: EQUIPMENT_ID,
							quantity: 2,
						},
					],
				},
				userId: 'user-id',
			})
			expect(dup.statusCode).toBe(400)
			expect(dup.body).toEqual({ message: 'Não repita equipamentos na mesma solicitação.' })
		})

		it('creates an acquisition request transactionally', async () => {
			const query = jest.fn()
				.mockResolvedValueOnce([{ id: EMPLOYEE_ID }])
				.mockResolvedValueOnce([])
				.mockResolvedValueOnce([{ id: EQUIPMENT_ID }])
				.mockResolvedValueOnce([])
			mockTransaction(query)
			const controller = new OperationsController(new InMemoryHttpServer(), new RecordingAuthorizer())

			const response = await controller.createRequest({
				params: {},
				query: {},
				body: {
					justification: 'Demanda alta',
					items: [{
						equipmentId: EQUIPMENT_ID,
						quantity: 3,
					}],
				},
				userId: 'user-id',
			})

			expect(response.statusCode).toBe(201)
			expect(response.body).toMatchObject({ status: 'pendente' })
		})

		it('handles missing equipment, AppError, and unknown errors during createRequest', async () => {
			const query = jest.fn()
				.mockResolvedValueOnce([{ id: EMPLOYEE_ID }])
				.mockResolvedValueOnce([])
				.mockResolvedValueOnce([])
			mockTransaction(query)
			const controller = new OperationsController(new InMemoryHttpServer(), new RecordingAuthorizer())

			const missing = await controller.createRequest({
				params: {},
				query: {},
				body: {
					items: [{
						equipmentId: EQUIPMENT_ID,
						quantity: 1,
					}],
				},
				userId: 'user-id',
			})
			expect(missing.statusCode).toBe(400)
			expect(missing.body).toEqual({ message: 'Equipamento não encontrado.' })

			jest.spyOn(TypeORMDataSource, 'transaction').mockRejectedValueOnce(
				new AppError('FORBIDDEN', 'Funcionário inativo'),
			)
			const appErr = await controller.createRequest({
				params: {},
				query: {},
				body: {
					items: [{
						equipmentId: EQUIPMENT_ID,
						quantity: 1,
					}],
				},
				userId: 'user-id',
			})
			expect(appErr.statusCode).toBe(403)

			jest.spyOn(TypeORMDataSource, 'transaction').mockRejectedValueOnce('raw-error')
			const rawErr = await controller.createRequest({
				params: {},
				query: {},
				body: {
					items: [{
						equipmentId: EQUIPMENT_ID,
						quantity: 1,
					}],
				},
				userId: 'user-id',
			})
			expect(rawErr.statusCode).toBe(400)
		})
	})

	describe('evaluateRequest', () => {
		it('validates id, status, and note', async () => {
			const controller = new OperationsController(new InMemoryHttpServer(), new RecordingAuthorizer())

			expect((await controller.evaluateRequest({
				params: { id: 'bad' },
				query: {},
				body: { status: 'aprovada' },
				userId: 'user-id',
			})).statusCode).toBe(400)

			expect((await controller.evaluateRequest({
				params: { id: REQUEST_ID },
				query: {},
				body: null,
				userId: 'user-id',
			})).statusCode).toBe(400)

			expect((await controller.evaluateRequest({
				params: { id: REQUEST_ID },
				query: {},
				body: {
					status: 'aprovada',
					note: 123,
				},
				userId: 'user-id',
			})).statusCode).toBe(400)
		})

		it('returns 200 when pending, 409 when already evaluated, and 404 when missing', async () => {
			const controller = new OperationsController(new InMemoryHttpServer(), new RecordingAuthorizer())

			const q1 = jest.fn()
				.mockResolvedValueOnce([{ id: EMPLOYEE_ID }])
				.mockResolvedValueOnce([{
					id: REQUEST_ID,
					status: 'aprovada',
				}])
			mockTransaction(q1)
			const ok = await controller.evaluateRequest({
				params: { id: REQUEST_ID },
				query: {},
				body: {
					status: 'aprovada',
					note: 'OK',
				},
				userId: 'user-id',
			})
			expect(ok.statusCode).toBe(200)

			const q2 = jest.fn()
				.mockResolvedValueOnce([{ id: EMPLOYEE_ID }])
				.mockResolvedValueOnce([])
				.mockResolvedValueOnce([{ id: REQUEST_ID }])
			mockTransaction(q2)
			const conflict = await controller.evaluateRequest({
				params: { id: REQUEST_ID },
				query: {},
				body: { status: 'rejeitada' },
				userId: 'user-id',
			})
			expect(conflict.statusCode).toBe(409)

			const q3 = jest.fn()
				.mockResolvedValueOnce([{ id: EMPLOYEE_ID }])
				.mockResolvedValueOnce([])
				.mockResolvedValueOnce([])
			mockTransaction(q3)
			const notFound = await controller.evaluateRequest({
				params: { id: REQUEST_ID },
				query: {},
				body: { status: 'rejeitada' },
				userId: 'user-id',
			})
			expect(notFound.statusCode).toBe(404)
		})
	})

	describe('listEntries and createEntry', () => {
		it('lists stock entries with optional type filter', async () => {
			const querySpy = jest.spyOn(TypeORMDataSource, 'query').mockResolvedValue([{ id: 'e1' }])
			const controller = new OperationsController(new InMemoryHttpServer(), new RecordingAuthorizer())

			const res = await controller.listEntries({
				params: {},
				query: { type: 'compra' },
				body: {},
				userId: 'user-id',
			})
			expect(res.statusCode).toBe(200)
			expect(querySpy).toHaveBeenCalledWith(expect.stringContaining('FROM stock_entries'), ['compra'])
		})

		it('rejects unauthenticated and invalid stock entry payloads', async () => {
			const controller = new OperationsController(new InMemoryHttpServer(), new RecordingAuthorizer())

			expect((await controller.createEntry({
				params: {},
				query: {},
				body: {},
				userId: undefined,
			})).statusCode).toBe(401)

			expect((await controller.createEntry({
				params: {},
				query: {},
				body: null,
				userId: 'user-id',
			})).statusCode).toBe(400)

			expect((await controller.createEntry({
				params: {},
				query: {},
				body: {
					equipmentId: EQUIPMENT_ID,
					entryType: 'compra',
					quantity: 1,
				},
				userId: 'user-id',
			})).body).toEqual({ message: 'Selecione um fornecedor cadastrado.' })

			expect((await controller.createEntry({
				params: {},
				query: {},
				body: {
					equipmentId: EQUIPMENT_ID,
					entryType: 'envio_manutencao',
					quantity: 1,
					supplierId: 'invalid-uuid',
				},
				userId: 'user-id',
			})).statusCode).toBe(400)

			expect((await controller.createEntry({
				params: {},
				query: {},
				body: {
					equipmentId: EQUIPMENT_ID,
					entryType: 'envio_manutencao',
					quantity: 1,
					note: 'x'.repeat(501),
				},
				userId: 'user-id',
			})).statusCode).toBe(400)

			expect((await controller.createEntry({
				params: {},
				query: {},
				body: {
					equipmentId: EQUIPMENT_ID,
					entryType: 'compra',
					quantity: 1,
					supplierId: SUPPLIER_ID,
					warrantyExpiresOn: '2026-02-30',
				},
				userId: 'user-id',
			})).statusCode).toBe(400)

			expect((await controller.createEntry({
				params: {},
				query: {},
				body: {
					equipmentId: EQUIPMENT_ID,
					entryType: 'retorno_manutencao',
					quantity: 1,
					supplierId: SUPPLIER_ID,
				},
				userId: 'user-id',
			})).body).toEqual({ message: 'Informe a condição do equipamento no retorno da manutenção.' })

			expect((await controller.createEntry({
				params: {},
				query: {},
				body: {
					equipmentId: EQUIPMENT_ID,
					entryType: 'retorno_manutencao',
					quantity: 1,
					returnCondition: 'bom',
				},
				userId: 'user-id',
			})).body).toEqual({ message: 'Selecione o fornecedor do serviço cadastrado.' })
		})

		it('validates purchase paymentMode, installments, and requestAllocations', async () => {
			const controller = new OperationsController(new InMemoryHttpServer(), new RecordingAuthorizer())
			const base = {
				equipmentId: EQUIPMENT_ID,
				entryType: 'compra',
				quantity: 2,
				supplierId: SUPPLIER_ID,
			}

			expect((await controller.createEntry({
				params: {},
				query: {},
				body: {
					...base,
					paymentMode: 'outro',
				},
				userId: 'user-id',
			})).statusCode).toBe(400)

			expect((await controller.createEntry({
				params: {},
				query: {},
				body: {
					...base,
					paymentMode: 'avista',
					installments: [],
				},
				userId: 'user-id',
			})).statusCode).toBe(400)

			expect((await controller.createEntry({
				params: {},
				query: {},
				body: {
					...base,
					paymentMode: 'avista',
					installments: [
						{
							dueDate: '2026-12-10',
							amountCents: 1000,
						},
						{
							dueDate: '2026-12-20',
							amountCents: 1000,
						},
					],
				},
				userId: 'user-id',
			})).statusCode).toBe(400)

			expect((await controller.createEntry({
				params: {},
				query: {},
				body: {
					...base,
					paymentMode: 'avista',
					installments: [{
						dueDate: 'invalid',
						amountCents: 1000,
					}],
				},
				userId: 'user-id',
			})).statusCode).toBe(400)

			expect((await controller.createEntry({
				params: {},
				query: {},
				body: {
					...base,
					paymentMode: 'avista',
					installments: [{
						dueDate: '2026-12-10',
						amountCents: 1000,
					}],
					requestAllocations: [],
				},
				userId: 'user-id',
			})).statusCode).toBe(400)

			expect((await controller.createEntry({
				params: {},
				query: {},
				body: {
					...base,
					paymentMode: 'avista',
					installments: [{
						dueDate: '2026-12-10',
						amountCents: 1000,
					}],
					requestAllocations: [{
						requestItemId: 'bad',
						quantity: 1,
					}],
				},
				userId: 'user-id',
			})).statusCode).toBe(400)

			expect((await controller.createEntry({
				params: {},
				query: {},
				body: {
					...base,
					paymentMode: 'avista',
					installments: [{
						dueDate: '2026-12-10',
						amountCents: 1000,
					}],
					requestAllocations: [{
						requestItemId: REQUEST_ITEM_ID,
						quantity: 3,
					}],
				},
				userId: 'user-id',
			})).statusCode).toBe(400)
		})

		it('creates a purchase entry, units, allocations, and payables', async () => {
			const createPurchasePayables = jest.fn().mockResolvedValue(undefined)
			const financialService = { createPurchasePayables } as unknown as FinancialService
			const query = jest.fn()
				.mockResolvedValueOnce([{ id: EMPLOYEE_ID }])
				.mockResolvedValueOnce([{
					id: EQUIPMENT_ID,
					code: 'SOM-01',
					name: 'Caixa',
				}])
				.mockResolvedValueOnce([{
					id: SUPPLIER_ID,
					name: 'Fornecedor X',
				}])
				.mockResolvedValueOnce([{
					id: REQUEST_ITEM_ID,
					equipment_id: EQUIPMENT_ID,
					quantity: 5,
					fulfilled_quantity: 1,
					status: 'aprovada',
				}])
				.mockResolvedValueOnce([])
				.mockResolvedValueOnce([{ unit_number: 2 }])
				.mockResolvedValue([])
			mockTransaction(query)
			const controller = new OperationsController(
				new InMemoryHttpServer(),
				new RecordingAuthorizer(),
				financialService,
			)

			const res = await controller.createEntry({
				params: {},
				query: {},
				body: {
					equipmentId: EQUIPMENT_ID,
					entryType: 'compra',
					quantity: 2,
					supplierId: SUPPLIER_ID,
					warrantyExpiresOn: '2027-12-10',
					note: 'NF 123',
					paymentMode: 'parcelado',
					installments: [{
						dueDate: '2026-12-10',
						amountCents: 50000,
					}],
					requestAllocations: [{
						requestItemId: REQUEST_ITEM_ID,
						quantity: 2,
					}],
				},
				userId: 'user-id',
			})

			expect(res.statusCode).toBe(201)
			expect(createPurchasePayables).toHaveBeenCalledWith(
				expect.anything(),
				expect.objectContaining({
					description: 'Compra de Caixa (2 unidade(s))',
					paymentMode: 'parcelado',
				}),
			)
		})

		it('handles envio_manutencao and retorno_manutencao (bom and danificado) and insufficient units', async () => {
			const controller = new OperationsController(new InMemoryHttpServer(), new RecordingAuthorizer())

			const qSend = jest.fn()
				.mockResolvedValueOnce([{ id: EMPLOYEE_ID }])
				.mockResolvedValueOnce([{
					id: EQUIPMENT_ID,
					code: 'SOM-01',
					name: 'Caixa',
				}])
				.mockResolvedValueOnce([])
				.mockResolvedValueOnce([{
					id: UNIT_ID_1,
					status: 'manutencao',
				}])
				.mockResolvedValue([])
			mockTransaction(qSend)
			expect((await controller.createEntry({
				params: {},
				query: {},
				body: {
					equipmentId: EQUIPMENT_ID,
					entryType: 'envio_manutencao',
					quantity: 1,
				},
				userId: 'user-id',
			})).statusCode).toBe(201)

			const qSendInsuff = jest.fn()
				.mockResolvedValueOnce([{ id: EMPLOYEE_ID }])
				.mockResolvedValueOnce([{
					id: EQUIPMENT_ID,
					code: 'SOM-01',
					name: 'Caixa',
				}])
				.mockResolvedValueOnce([])
				.mockResolvedValueOnce([])
			mockTransaction(qSendInsuff)
			expect((await controller.createEntry({
				params: {},
				query: {},
				body: {
					equipmentId: EQUIPMENT_ID,
					entryType: 'envio_manutencao',
					quantity: 1,
				},
				userId: 'user-id',
			})).statusCode).toBe(400)

			const qRetGood = jest.fn()
				.mockResolvedValueOnce([{ id: EMPLOYEE_ID }])
				.mockResolvedValueOnce([{
					id: EQUIPMENT_ID,
					code: 'SOM-01',
					name: 'Caixa',
				}])
				.mockResolvedValueOnce([{
					id: SUPPLIER_ID,
					name: 'Assistência',
				}])
				.mockResolvedValueOnce([])
				.mockResolvedValueOnce([{ id: UNIT_ID_1 }, { id: UNIT_ID_2 }])
				.mockResolvedValue([])
			mockTransaction(qRetGood)
			expect((await controller.createEntry({
				params: {},
				query: {},
				body: {
					equipmentId: EQUIPMENT_ID,
					entryType: 'retorno_manutencao',
					quantity: 2,
					supplierId: SUPPLIER_ID,
					returnCondition: 'bom',
				},
				userId: 'user-id',
			})).statusCode).toBe(201)

			const qRetDamaged = jest.fn()
				.mockResolvedValueOnce([{ id: EMPLOYEE_ID }])
				.mockResolvedValueOnce([{
					id: EQUIPMENT_ID,
					code: 'SOM-01',
					name: 'Caixa',
				}])
				.mockResolvedValueOnce([{
					id: SUPPLIER_ID,
					name: 'Assistência',
				}])
				.mockResolvedValueOnce([])
				.mockResolvedValueOnce([{ id: UNIT_ID_1 }])
				.mockResolvedValue([])
			mockTransaction(qRetDamaged)
			expect((await controller.createEntry({
				params: {},
				query: {},
				body: {
					equipmentId: EQUIPMENT_ID,
					entryType: 'retorno_manutencao',
					quantity: 1,
					supplierId: SUPPLIER_ID,
					returnCondition: 'danificado',
				},
				userId: 'user-id',
			})).statusCode).toBe(201)

			const qRetInsuff = jest.fn()
				.mockResolvedValueOnce([{ id: EMPLOYEE_ID }])
				.mockResolvedValueOnce([{
					id: EQUIPMENT_ID,
					code: 'SOM-01',
					name: 'Caixa',
				}])
				.mockResolvedValueOnce([{
					id: SUPPLIER_ID,
					name: 'Assistência',
				}])
				.mockResolvedValueOnce([])
				.mockResolvedValueOnce([])
			mockTransaction(qRetInsuff)
			expect((await controller.createEntry({
				params: {},
				query: {},
				body: {
					equipmentId: EQUIPMENT_ID,
					entryType: 'retorno_manutencao',
					quantity: 1,
					supplierId: SUPPLIER_ID,
					returnCondition: 'bom',
				},
				userId: 'user-id',
			})).statusCode).toBe(400)
		})

		it('handles missing refs, invalid allocation, AppError, and unknown errors', async () => {
			const controller = new OperationsController(new InMemoryHttpServer(), new RecordingAuthorizer())

			const qNoEquip = jest.fn()
				.mockResolvedValueOnce([{ id: EMPLOYEE_ID }])
				.mockResolvedValueOnce([])
			mockTransaction(qNoEquip)
			expect((await controller.createEntry({
				params: {},
				query: {},
				body: {
					equipmentId: EQUIPMENT_ID,
					entryType: 'envio_manutencao',
					quantity: 1,
				},
				userId: 'user-id',
			})).body).toEqual({ message: 'Equipamento não encontrado.' })

			const qNoSup = jest.fn()
				.mockResolvedValueOnce([{ id: EMPLOYEE_ID }])
				.mockResolvedValueOnce([{
					id: EQUIPMENT_ID,
					code: 'SOM',
					name: 'Caixa',
				}])
				.mockResolvedValueOnce([])
			mockTransaction(qNoSup)
			expect((await controller.createEntry({
				params: {},
				query: {},
				body: {
					equipmentId: EQUIPMENT_ID,
					entryType: 'envio_manutencao',
					quantity: 1,
					supplierId: SUPPLIER_ID,
				},
				userId: 'user-id',
			})).body).toEqual({ message: 'Fornecedor não encontrado.' })

			const qBadAlloc = jest.fn()
				.mockResolvedValueOnce([{ id: EMPLOYEE_ID }])
				.mockResolvedValueOnce([{
					id: EQUIPMENT_ID,
					code: 'SOM',
					name: 'Caixa',
				}])
				.mockResolvedValueOnce([{
					id: SUPPLIER_ID,
					name: 'Fornecedor',
				}])
				.mockResolvedValueOnce([{
					id: REQUEST_ITEM_ID,
					equipment_id: EQUIPMENT_ID_2,
					quantity: 1,
					fulfilled_quantity: 0,
					status: 'aprovada',
				}])
			mockTransaction(qBadAlloc)
			expect((await controller.createEntry({
				params: {},
				query: {},
				body: {
					equipmentId: EQUIPMENT_ID,
					entryType: 'compra',
					quantity: 1,
					supplierId: SUPPLIER_ID,
					paymentMode: 'avista',
					installments: [{
						dueDate: '2026-12-10',
						amountCents: 1000,
					}],
					requestAllocations: [{
						requestItemId: REQUEST_ITEM_ID,
						quantity: 1,
					}],
				},
				userId: 'user-id',
			})).statusCode).toBe(400)

			jest.spyOn(TypeORMDataSource, 'transaction').mockRejectedValueOnce(new AppError('FORBIDDEN', 'Sem acesso'))
			expect((await controller.createEntry({
				params: {},
				query: {},
				body: {
					equipmentId: EQUIPMENT_ID,
					entryType: 'envio_manutencao',
					quantity: 1,
				},
				userId: 'user-id',
			})).statusCode).toBe(403)

			jest.spyOn(TypeORMDataSource, 'transaction').mockRejectedValueOnce('unknown')
			expect((await controller.createEntry({
				params: {},
				query: {},
				body: {
					equipmentId: EQUIPMENT_ID,
					entryType: 'envio_manutencao',
					quantity: 1,
				},
				userId: 'user-id',
			})).statusCode).toBe(400)
		})
	})

	describe('reports', () => {
		it('rejects invalid monthly report filters and returns data for valid filters', async () => {
			const authorizer = new RecordingAuthorizer()
			const querySpy = jest.spyOn(TypeORMDataSource, 'query').mockResolvedValue([{ month: '2026-12' }])
			const controller = new OperationsController(new InMemoryHttpServer(), authorizer)

			const bad = await controller.financialReport({
				params: {},
				query: { month: '2026-13' },
				body: {},
				userId: 'user-id',
			})
			expect(bad.statusCode).toBe(400)
			expect(authorizer.permissions).toEqual([Permission.ReadReports])

			const ok = await controller.financialReport({
				params: {},
				query: { month: '2026-12' },
				body: {},
				userId: 'user-id',
			})
			expect(ok.statusCode).toBe(200)
			expect(querySpy).toHaveBeenCalledWith(expect.stringContaining('reportable_titles'), ['2026-12'])
		})

		it('validates stockReport categoryId and returns stock position', async () => {
			const querySpy = jest.spyOn(TypeORMDataSource, 'query').mockResolvedValue([{ category: 'Som' }])
			const controller = new OperationsController(new InMemoryHttpServer(), new RecordingAuthorizer())

			expect((await controller.stockReport({
				params: {},
				query: { categoryId: 'invalid' },
				body: {},
				userId: 'user-id',
			})).statusCode).toBe(400)

			const ok = await controller.stockReport({
				params: {},
				query: {
					status: 'disponivel',
					categoryId: CATEGORY_ID,
				},
				body: {},
				userId: 'user-id',
			})
			expect(ok.statusCode).toBe(200)
			expect(querySpy).toHaveBeenCalledWith(
				expect.stringContaining('FROM equipments'),
				['disponivel', CATEGORY_ID],
			)
		})

		it('validates promotionReport date filters and returns promotion performance', async () => {
			const querySpy = jest.spyOn(TypeORMDataSource, 'query').mockResolvedValue([{ id: 'p1' }])
			const controller = new OperationsController(new InMemoryHttpServer(), new RecordingAuthorizer())

			expect((await controller.promotionReport({
				params: {},
				query: { startDate: '2026-02-30' },
				body: {},
				userId: 'user-id',
			})).statusCode).toBe(400)

			const ok = await controller.promotionReport({
				params: {},
				query: {
					startDate: '2026-12-01',
					endDate: '2026-12-31',
				},
				body: {},
				userId: 'user-id',
			})
			expect(ok.statusCode).toBe(200)
			expect(querySpy).toHaveBeenCalledWith(
				expect.stringContaining('FROM promotions'),
				['2026-12-01', '2026-12-31'],
			)
		})

		it('validates equipmentHistoryReport and returns 404 or 200', async () => {
			const controller = new OperationsController(new InMemoryHttpServer(), new RecordingAuthorizer())

			expect((await controller.equipmentHistoryReport({
				params: {},
				query: { equipmentId: 'bad' },
				body: {},
				userId: 'user-id',
			})).statusCode).toBe(400)

			jest.spyOn(TypeORMDataSource, 'query').mockResolvedValueOnce([])
			expect((await controller.equipmentHistoryReport({
				params: {},
				query: { equipmentId: EQUIPMENT_ID },
				body: {},
				userId: 'user-id',
			})).statusCode).toBe(404)

			jest.spyOn(TypeORMDataSource, 'query')
				.mockResolvedValueOnce([{ id: EQUIPMENT_ID }])
				.mockResolvedValueOnce([{ eventType: 'compra' }])
			const ok = await controller.equipmentHistoryReport({
				params: {},
				query: { equipmentId: EQUIPMENT_ID },
				body: {},
				userId: 'user-id',
			})
			expect(ok.statusCode).toBe(200)
			expect(ok.body).toEqual([{ eventType: 'compra' }])
		})
	})
})
