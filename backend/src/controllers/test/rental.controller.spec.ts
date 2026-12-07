import { jest } from '@jest/globals'
import type { Authorizer } from '../../domain/auth/authorizer.js'
import { Permission } from '../../domain/role/permission.js'
import type { PermissionBit } from '../../domain/role/permission-bit.js'
import type { HttpMethod, HttpServer, Request, Response, RouteHandler } from '../../infrastructure/http/http.types.js'
import type { RentalService } from '../../services/rental.service.js'
import { ForbiddenError } from '../../shared/errors/app.error.js'
import { EnvConfig } from '../../config/env/env.config.js'
import { VineEnvValidator } from '../../config/env/vine.env-validator.js'

await EnvConfig.init(new VineEnvValidator(), {
	HTTP_PORT: '4000',
	DATABASE_HOST: 'database',
	DATABASE_PORT: '5432',
	DATABASE_USER: 'myuser',
	DATABASE_PASSWORD: 'mypassword',
	DATABASE_NAME: 'mydatabase',
	JWT_SECRET: 'a-secret-with-at-least-thirty-two-characters',
})

const { RentalController } = await import('../rentals/rental.controller.js')

class InMemoryHttpServer implements HttpServer {
	public readonly routes = new Map<string, RouteHandler>()

	public register(method: HttpMethod, path: string, handler: RouteHandler): void {
		this.routes.set(`${method} ${path}`, handler)
	}

	public listen(): void {}
}

class RecordingAuthorizer implements Authorizer {
	public readonly permissions: Array<PermissionBit> = []

	public constructor(private readonly deny = false) {}

	public async authorize(
		_userId: string | undefined,
		requirement: PermissionBit,
	): Promise<void> {
		this.permissions.push(requirement)
		if (this.deny) throw new ForbiddenError()
	}
}

function createRequest(overrides: Partial<Request> = {}): Request {
	return {
		params: {},
		query: {},
		body: {},
		userId: 'user-id',
		...overrides,
	}
}

function createService() {
	return {
		options: jest.fn().mockResolvedValue({ customers: [] }),
		list: jest.fn().mockResolvedValue([]),
		preview: jest.fn().mockResolvedValue({ totalCents: 1000 }),
		register: jest.fn().mockResolvedValue({ id: 'rental-id' }),
		pendingReturns: jest.fn().mockResolvedValue([]),
		returnDetails: jest.fn().mockResolvedValue({
			rental: {},
			items: [],
		}),
		previewReturn: jest.fn().mockResolvedValue({ items: [] }),
		completeReturn: jest.fn().mockResolvedValue({ status: 'concluida' }),
	} as unknown as RentalService
}

describe('RentalController', () => {
	it('registers all rental and return routes', () => {
		const server = new InMemoryHttpServer()
		new RentalController(server, createService(), new RecordingAuthorizer())

		expect([...server.routes.keys()]).toEqual([
			'GET /rentals/options',
			'GET /rentals',
			'POST /rentals/preview',
			'POST /rentals',
			'GET /returns/pending',
			'GET /returns/:id',
			'POST /returns/:id/preview',
			'POST /returns/:id/complete',
		])
	})

	it('authorizes and delegates rental and return operations', async () => {
		const server = new InMemoryHttpServer()
		const service = createService()
		const authorizer = new RecordingAuthorizer()
		new RentalController(server, service, authorizer)
		const call = async (route: string, request: Request): Promise<Response> =>
			server.routes.get(route)!(request)
		const body = { customerId: 'customer-id' }

		await call('GET /rentals/options', createRequest())
		await call('GET /rentals', createRequest())
		await call('POST /rentals/preview', createRequest({ body }))
		await call('POST /rentals', createRequest({ body }))
		await call('GET /returns/pending', createRequest())
		await call('GET /returns/:id', createRequest({ params: { id: 'rental-id' } }))
		await call('POST /returns/:id/preview', createRequest({
			params: { id: 'rental-id' },
			body,
		}))
		await call('POST /returns/:id/complete', createRequest({
			params: { id: 'rental-id' },
			body,
		}))

		expect(authorizer.permissions).toEqual([
			Permission.RegisterRentals,
			Permission.RegisterRentals,
			Permission.RegisterRentals,
			Permission.RegisterRentals,
			Permission.RegisterReturns,
			Permission.RegisterReturns,
			Permission.RegisterReturns,
			Permission.RegisterReturns,
		])
		expect(service.preview).toHaveBeenCalledWith(body)
		expect(service.register).toHaveBeenCalledWith(body, 'user-id')
		expect(service.returnDetails).toHaveBeenCalledWith('rental-id')
		expect(service.previewReturn).toHaveBeenCalledWith('rental-id', body)
		expect(service.completeReturn).toHaveBeenCalledWith('rental-id', body, 'user-id')
	})

	it('does not execute a rental operation when authorization fails', async () => {
		const server = new InMemoryHttpServer()
		const service = createService()
		new RentalController(server, service, new RecordingAuthorizer(true))

		await expect(server.routes.get('POST /rentals')!(createRequest()))
			.rejects.toThrow(ForbiddenError)
		expect(service.register).not.toHaveBeenCalled()
	})
})
