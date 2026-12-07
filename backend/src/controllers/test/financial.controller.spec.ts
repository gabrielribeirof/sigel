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
})
