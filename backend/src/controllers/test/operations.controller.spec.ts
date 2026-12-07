import { EnvConfig } from '../../config/env/env.config.js'
import { VineEnvValidator } from '../../config/env/vine.env-validator.js'
import type { Authorizer } from '../../domain/auth/authorizer.js'
import { Permission } from '../../domain/role/permission.js'
import type { PermissionBit } from '../../domain/role/permission-bit.js'
import type { PermissionRequirement } from '../../domain/role/permission-requirement.js'
import type { HttpMethod, HttpServer, RouteHandler } from '../../infrastructure/http/http.types.js'
import { ForbiddenError } from '../../shared/errors/app.error.js'

await EnvConfig.init(new VineEnvValidator(), {
	HTTP_PORT: '4000',
	DATABASE_HOST: 'database',
	DATABASE_PORT: '5432',
	DATABASE_USER: 'myuser',
	DATABASE_PASSWORD: 'mypassword',
	DATABASE_NAME: 'mydatabase',
	JWT_SECRET: 'a-secret-with-at-least-thirty-two-characters',
})

const { OperationsController } = await import('../operations/operations.controller.js')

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

describe('OperationsController', () => {
	it('registers the acquisition, stock-entry, and report routes', () => {
		const httpServer = new InMemoryHttpServer()
		new OperationsController(httpServer, new RecordingAuthorizer())

		expect([...httpServer.routes.keys()]).toEqual([
			'GET /acquisition-requests',
			'POST /acquisition-requests',
			'PATCH /acquisition-requests/:id/evaluate',
			'GET /stock-entries',
			'POST /stock-entries',
			'GET /reports/financial-monthly',
			'GET /reports/stock-position',
			'GET /reports/promotions-performance',
		])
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

	it('rejects invalid monthly report filters after checking access', async () => {
		const authorizer = new RecordingAuthorizer()
		const controller = new OperationsController(new InMemoryHttpServer(), authorizer)

		const response = await controller.financialReport({
			params: {},
			query: { month: '2026-13' },
			body: {},
			userId: 'user-id',
		})

		expect(response.statusCode).toBe(400)
		expect(authorizer.permissions).toEqual([Permission.ReadReports])
	})
})
