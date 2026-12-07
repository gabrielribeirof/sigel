import type { HttpServer, Request, Response } from '../../infrastructure/http/http.types.js'
import { StatusCode } from '../../infrastructure/http/http.types.js'
import type { Authorizer } from '../../domain/auth/authorizer.js'
import { Permission } from '../../domain/role/permission.js'
import { RentalService } from '../../services/rental.service.js'

export class RentalController {
	constructor(http: HttpServer, private service: RentalService, private authorizer: Authorizer) {
		http.register('GET', '/rentals/options', req => this.options(req))
		http.register('GET', '/rentals', req => this.list(req))
		http.register('POST', '/rentals/preview', req => this.preview(req))
		http.register('POST', '/rentals', req => this.register(req))
		http.register('GET', '/returns/pending', req => this.pendingReturns(req))
		http.register('GET', '/returns/:id', req => this.returnDetails(req))
		http.register('POST', '/returns/:id/preview', req => this.previewReturn(req))
		http.register('POST', '/returns/:id/complete', req => this.completeReturn(req))
	}

	private async options(req: Request): Promise<Response> {
		await this.authorizer.authorize(req.userId, Permission.RegisterRentals)
		return {
			statusCode: StatusCode.Ok,
			body: await this.service.options(),
		}
	}

	private async list(req: Request): Promise<Response> {
		await this.authorizer.authorize(req.userId, Permission.RegisterRentals)
		return {
			statusCode: StatusCode.Ok,
			body: await this.service.list(),
		}
	}

	private async preview(req: Request): Promise<Response> {
		await this.authorizer.authorize(req.userId, Permission.RegisterRentals)
		return {
			statusCode: StatusCode.Ok,
			body: await this.service.preview(req.body),
		}
	}

	private async register(req: Request): Promise<Response> {
		await this.authorizer.authorize(req.userId, Permission.RegisterRentals)
		return {
			statusCode: StatusCode.Created,
			body: await this.service.register(req.body, req.userId!),
		}
	}

	private async pendingReturns(req: Request): Promise<Response> {
		await this.authorizer.authorize(req.userId, Permission.RegisterReturns)
		return {
			statusCode: StatusCode.Ok,
			body: await this.service.pendingReturns(),
		}
	}

	private async returnDetails(req: Request): Promise<Response> {
		await this.authorizer.authorize(req.userId, Permission.RegisterReturns)
		return {
			statusCode: StatusCode.Ok,
			body: await this.service.returnDetails(req.params.id),
		}
	}

	private async previewReturn(req: Request): Promise<Response> {
		await this.authorizer.authorize(req.userId, Permission.RegisterReturns)
		return {
			statusCode: StatusCode.Ok,
			body: await this.service.previewReturn(req.params.id, req.body),
		}
	}

	private async completeReturn(req: Request): Promise<Response> {
		await this.authorizer.authorize(req.userId, Permission.RegisterReturns)
		return {
			statusCode: StatusCode.Ok,
			body: await this.service.completeReturn(req.params.id, req.body, req.userId!),
		}
	}
}
