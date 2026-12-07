import type { DataSource } from 'typeorm'
import { jest } from '@jest/globals'
import { EnvConfig } from '../../config/env/env.config.js'
import { VineEnvValidator } from '../../config/env/vine.env-validator.js'
import type { Authorizer } from '../../domain/auth/authorizer.js'
import { Permission } from '../../domain/role/permission.js'
import { PermissionRequirement } from '../../domain/role/permission-requirement.js'
import type { PermissionBit } from '../../domain/role/permission-bit.js'
import type { Role } from '../../domain/role/role.js'
import type { HttpMethod, HttpServer, RouteHandler } from '../../infrastructure/http/http.types.js'

await EnvConfig.init(new VineEnvValidator(), {
	HTTP_PORT: '4000',
	DATABASE_HOST: 'database',
	DATABASE_PORT: '5432',
	DATABASE_USER: 'myuser',
	DATABASE_PASSWORD: 'mypassword',
	DATABASE_NAME: 'mydatabase',
	JWT_SECRET: 'a-secret-with-at-least-thirty-two-characters',
})

const { FinancialController } = await import('../financial/financial.controller.js')
const { FinancialService } = await import('../../services/financial.service.js')

function createFinancialService() {
	const dataSource = {
		query: jest.fn().mockResolvedValue([]),
		transaction: jest.fn(),
	} as unknown as Pick<DataSource, 'query' | 'transaction'>
	return new FinancialService(dataSource)
}

class InMemoryHttpServer implements HttpServer {
	public readonly routes = new Map<string, RouteHandler>()

	public register(method: HttpMethod, path: string, handler: RouteHandler): void {
		this.routes.set(`${method} ${path}`, handler)
	}

	public listen(): void {}
}

class RecordingAuthorizer implements Authorizer {
	public readonly requirements: Array<PermissionBit | PermissionRequirement> = []

	public async authorize(
		_userId: string | undefined,
		requirement: PermissionBit | PermissionRequirement,
	): Promise<void> {
		this.requirements.push(requirement)
	}
}

describe('FinancialController', () => {
	it('registers title listing and settlement routes', () => {
		const server = new InMemoryHttpServer()
		const authorizer = new RecordingAuthorizer()
		new FinancialController(server, createFinancialService(), authorizer)

		expect([...server.routes.keys()]).toEqual([
			'GET /financial-titles',
			'POST /financial-titles/receivables/:rentalId/:installment/settle',
			'POST /financial-titles/payables/:id/settle',
			'PATCH /financial-titles/payables/:id/settlement-date',
		])
	})

	it('authorizes receivable-only access without exposing payable titles', async () => {
		const authorizer = new RecordingAuthorizer()
		const controller = new FinancialController(
			new InMemoryHttpServer(),
			createFinancialService(),
			authorizer,
		)

		const response = await controller.list({
			params: {},
			query: { type: 'receber' },
			body: {},
			userId: 'user-id',
		})
		const requirement = PermissionRequirement.from(authorizer.requirements[0])
		const role = { hasAny: jest.fn().mockReturnValue(true) }

		expect(response.statusCode).toBe(200)
		expect(requirement.isSatisfiedBy(role as unknown as Role)).toBe(true)
		expect(role.hasAny).toHaveBeenCalledWith(Permission.ReadFinancialTitles, Permission.SettleReceivables)
	})

	it('passes a valid settlement-date filter to the financial service', async () => {
		const query = jest.fn().mockResolvedValue([])
		const service = new FinancialService({
			query,
			transaction: jest.fn(),
		} as unknown as Pick<DataSource, 'query' | 'transaction'>)
		const controller = new FinancialController(
			new InMemoryHttpServer(),
			service,
			new RecordingAuthorizer(),
		)

		await controller.list({
			params: {},
			query: { paidOn: '2026-12-07' },
			body: {},
			userId: 'user-id',
		})

		expect(query).toHaveBeenCalledWith(
			expect.stringContaining('paid_on = $4::date'),
			[null, null, null, '2026-12-07'],
		)
	})

	it('rejects invalid settlement-date filters', async () => {
		const query = jest.fn().mockResolvedValue([])
		const controller = new FinancialController(
			new InMemoryHttpServer(),
			new FinancialService({
				query,
				transaction: jest.fn(),
			} as unknown as Pick<DataSource, 'query' | 'transaction'>),
			new RecordingAuthorizer(),
		)

		await expect(controller.list({
			params: {},
			query: { paidOn: '2026-02-30' },
			body: {},
			userId: 'user-id',
		})).rejects.toMatchObject({ statusCode: 400 })
		expect(query).not.toHaveBeenCalled()
	})

	it('requires the payable settlement permission when adding a missing date', async () => {
		const authorizer = new RecordingAuthorizer()
		const addPayableSettlementDate = jest.fn().mockResolvedValue({
			id: '01900000-0000-7000-8000-000000000002',
			status: 'quitado',
			paidOn: '2026-12-07',
			message: 'Data de quitação registrada com sucesso.',
		})
		const controller = new FinancialController(
			new InMemoryHttpServer(),
			{ addPayableSettlementDate } as unknown as FinancialService,
			authorizer,
		)

		await controller.addPayableSettlementDate({
			params: { id: '01900000-0000-7000-8000-000000000002' },
			query: {},
			body: { paidOn: '2026-12-07' },
			userId: 'user-id',
		})

		expect(authorizer.requirements).toEqual([Permission.SettlePayables])
		expect(addPayableSettlementDate).toHaveBeenCalledWith(
			'01900000-0000-7000-8000-000000000002',
			'2026-12-07',
		)
	})

	it('authorizes payable-only access and validates list query filters', async () => {
		const authorizer = new RecordingAuthorizer()
		const server = new InMemoryHttpServer()
		const controller = new FinancialController(server, createFinancialService(), authorizer)

		const payableRes = await server.routes.get('GET /financial-titles')!({
			params: {},
			query: {
				type: 'pagar',
				status: 'aberto',
				month: '2026-12',
			},
			body: {},
			userId: 'user-id',
		})
		expect(payableRes.statusCode).toBe(200)

		await expect(controller.list({
			params: {},
			query: { type: 'outro' },
			body: {},
			userId: 'user-id',
		})).rejects.toMatchObject({ statusCode: 400 })

		await expect(controller.list({
			params: {},
			query: { status: 'pendente' },
			body: {},
			userId: 'user-id',
		})).rejects.toMatchObject({ statusCode: 400 })

		await expect(controller.list({
			params: {},
			query: { month: '2026-13' },
			body: {},
			userId: 'user-id',
		})).rejects.toMatchObject({ statusCode: 400 })
	})

	it('handles settlement routes and validates params', async () => {
		const rentalId = '01900000-0000-7000-8000-000000000011'
		const payableId = '01900000-0000-7000-8000-000000000012'
		const service = {
			list: jest.fn().mockResolvedValue([]),
			settleReceivable: jest.fn().mockResolvedValue({ status: 'quitado' }),
			settlePayable: jest.fn().mockResolvedValue({ status: 'quitado' }),
			addPayableSettlementDate: jest.fn().mockResolvedValue({ status: 'quitado' }),
		} as unknown as FinancialService
		const server = new InMemoryHttpServer()
		new FinancialController(server, service, new RecordingAuthorizer())

		const settleRec = server.routes.get('POST /financial-titles/receivables/:rentalId/:installment/settle')!
		expect((await settleRec({
			params: {
				rentalId,
				installment: '1',
			},
			query: {},
			body: { paidOn: '2026-12-07' },
			userId: 'user-id',
		})).statusCode).toBe(200)
		await expect(settleRec({
			params: {
				rentalId: 'bad',
				installment: '1',
			},
			query: {},
			body: null,
			userId: 'user-id',
		})).rejects.toMatchObject({ statusCode: 400 })
		await expect(settleRec({
			params: {
				rentalId,
				installment: '0',
			},
			query: {},
			body: {},
			userId: 'user-id',
		})).rejects.toMatchObject({ statusCode: 400 })

		const settlePay = server.routes.get('POST /financial-titles/payables/:id/settle')!
		expect((await settlePay({
			params: { id: payableId },
			query: {},
			body: null,
			userId: 'user-id',
		})).statusCode).toBe(200)
		await expect(settlePay({
			params: { id: 'bad' },
			query: {},
			body: {},
			userId: 'user-id',
		})).rejects.toMatchObject({ statusCode: 400 })

		const addDate = server.routes.get('PATCH /financial-titles/payables/:id/settlement-date')!
		expect((await addDate({
			params: { id: payableId },
			query: {},
			body: null,
			userId: 'user-id',
		})).statusCode).toBe(200)
		await expect(addDate({
			params: { id: 'bad' },
			query: {},
			body: {},
			userId: 'user-id',
		})).rejects.toMatchObject({ statusCode: 400 })
	})
})
