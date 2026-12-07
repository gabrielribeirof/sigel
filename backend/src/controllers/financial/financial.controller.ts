import type { HttpServer, Request, Response } from '../../infrastructure/http/http.types.js'
import { StatusCode } from '../../infrastructure/http/http.types.js'
import type { Authorizer } from '../../domain/auth/authorizer.js'
import { Permission } from '../../domain/role/permission.js'
import { PermissionRequirement } from '../../domain/role/permission-requirement.js'
import { FinancialService, type FinancialTitleFilters } from '../../services/financial.service.js'
import { AppError } from '../../shared/errors/app.error.js'

const UUID_PATTERN
	= /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function badRequest(message: string): never {
	throw new AppError('INVALID_PARAMETERS', message)
}

function monthIsValid(value: string): boolean {
	return /^\d{4}-(0[1-9]|1[0-2])$/.test(value)
}

export class FinancialController {
	public constructor(
		http: HttpServer,
		private readonly service: FinancialService,
		private readonly authorizer: Authorizer,
	) {
		http.register('GET', '/financial-titles', request => this.list(request))
		http.register(
			'POST',
			'/financial-titles/receivables/:rentalId/:installment/settle',
			request => this.settleReceivable(request),
		)
		http.register(
			'POST',
			'/financial-titles/payables/:id/settle',
			request => this.settlePayable(request),
		)
	}

	public async list(request: Request): Promise<Response> {
		const type = request.query.type
		const requirement = type === 'receber'
			? PermissionRequirement.any(Permission.ReadFinancialTitles, Permission.SettleReceivables)
			: type === 'pagar'
				? PermissionRequirement.any(Permission.ReadFinancialTitles, Permission.SettlePayables)
				: Permission.ReadFinancialTitles
		await this.authorizer.authorize(request.userId, requirement)
		if (type && type !== 'pagar' && type !== 'receber') {
			badRequest('Tipo de título inválido.')
		}

		const status = request.query.status
		if (status && status !== 'aberto' && status !== 'quitado') {
			badRequest('Situação financeira inválida.')
		}
		const month = request.query.month
		if (month && !monthIsValid(month)) {
			badRequest('Mês deve estar no formato AAAA-MM.')
		}
		const filters: FinancialTitleFilters = {
			type: type as FinancialTitleFilters['type'],
			status: status as FinancialTitleFilters['status'],
			month,
		}
		return {
			statusCode: StatusCode.Ok,
			body: await this.service.list(filters),
		}
	}

	public async settleReceivable(request: Request): Promise<Response> {
		await this.authorizer.authorize(request.userId, Permission.SettleReceivables)
		if (!UUID_PATTERN.test(request.params.rentalId)) {
			badRequest('Identificador da locação inválido.')
		}
		const installment = Number(request.params.installment)
		if (!Number.isSafeInteger(installment) || installment < 1) {
			badRequest('Número de parcela inválido.')
		}
		const body = isRecord(request.body) ? request.body : {}
		return {
			statusCode: StatusCode.Ok,
			body: await this.service.settleReceivable(
				request.params.rentalId,
				installment,
				body.paidOn,
			),
		}
	}

	public async settlePayable(request: Request): Promise<Response> {
		await this.authorizer.authorize(request.userId, Permission.SettlePayables)
		if (!UUID_PATTERN.test(request.params.id)) {
			badRequest('Identificador do título inválido.')
		}
		const body = isRecord(request.body) ? request.body : {}
		return {
			statusCode: StatusCode.Ok,
			body: await this.service.settlePayable(request.params.id, body.paidOn),
		}
	}
}
