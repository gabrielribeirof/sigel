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
})
