import { randomUUID } from 'node:crypto'
import { TypeORMDataSource } from '../../config/typeorm/data-source.js'
import type { Authorizer } from '../../domain/auth/authorizer.js'
import { Permission } from '../../domain/role/permission.js'
import { PermissionRequirement } from '../../domain/role/permission-requirement.js'
import type { HttpServer, Request, Response } from '../../infrastructure/http/http.types.js'
import {
	FinancialService,
	MAX_PURCHASE_AMOUNT_CENTS,
	type PurchaseInstallment,
} from '../../services/financial.service.js'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const ACQUISITION_REQUEST_ACCESS = PermissionRequirement.any(
	Permission.ManageAcquisitionRequests,
	Permission.EvaluateAcquisitionRequests,
)

type RecordData = Record<string, unknown>

function isRecord(value: unknown): value is RecordData {
	return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isDate(value: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
	const date = new Date(`${value}T00:00:00.000Z`)
	return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function isMonth(value: string): boolean {
	return /^\d{4}-(0[1-9]|1[0-2])$/.test(value)
}

export class OperationsController {
	public constructor(
		http: HttpServer,
		private readonly authorizer: Authorizer,
		private readonly financialService: FinancialService = new FinancialService(),
	) {
		http.register('GET', '/acquisition-requests', request => this.listRequests(request))
		http.register('POST', '/acquisition-requests', request => this.createRequest(request))
		http.register('PATCH', '/acquisition-requests/:id/evaluate', request => this.evaluateRequest(request))
		http.register('GET', '/stock-entries', request => this.listEntries(request))
		http.register('POST', '/stock-entries', request => this.createEntry(request))
		http.register('GET', '/reports/financial-monthly', request => this.financialReport(request))
		http.register('GET', '/reports/stock-position', request => this.stockReport(request))
		http.register('GET', '/reports/promotions-performance', request => this.promotionReport(request))
	}

	private bad(message: string): Response {
		return {
			statusCode: 400,
			body: { message },
		}
	}

	public async listRequests(request: Request): Promise<Response> {
		await this.authorizer.authorize(request.userId, ACQUISITION_REQUEST_ACCESS)
		const status = request.query.status || null
		const rows = await TypeORMDataSource.query(
			`SELECT r.*,
				COALESCE(
					json_agg(json_build_object(
						'equipmentId', i.equipment_id,
						'equipmentName', e.name,
						'quantity', i.quantity
					)) FILTER (WHERE i.id IS NOT NULL),
					'[]'
				) AS items
			FROM acquisition_requests r
			LEFT JOIN acquisition_request_items i ON i.request_id = r.id
			LEFT JOIN equipments e ON e.id = i.equipment_id
			WHERE ($1::varchar IS NULL OR r.status = $1)
			GROUP BY r.id
			ORDER BY r.requested_at DESC`,
			[status],
		)
		return {
			statusCode: 200,
			body: rows,
		}
	}

	public async createRequest(request: Request): Promise<Response> {
		await this.authorizer.authorize(request.userId, Permission.ManageAcquisitionRequests)
		const body = isRecord(request.body) ? request.body : {}
		const items = body.items
		if (!request.userId || !Array.isArray(items) || items.length === 0) {
			return this.bad('Informe ao menos um equipamento e sua quantidade.')
		}
		const parsedItems: Array<{
			equipmentId: string
			quantity: number
		}> = []
		for (const item of items) {
			if (
				!isRecord(item)
				|| typeof item.equipmentId !== 'string'
				|| !UUID_PATTERN.test(item.equipmentId)
				|| !Number.isSafeInteger(item.quantity)
				|| Number(item.quantity) <= 0
			) {
				return this.bad('Itens/quantidades inválidos.')
			}
			parsedItems.push({
				equipmentId: item.equipmentId,
				quantity: Number(item.quantity),
			})
		}
		if (new Set(parsedItems.map(item => item.equipmentId)).size !== parsedItems.length) {
			return this.bad('Não repita equipamentos na mesma solicitação.')
		}

		const id = randomUUID()
		try {
			await TypeORMDataSource.transaction(async (manager) => {
				await manager.query(
					'INSERT INTO acquisition_requests (id, requester_id, justification) VALUES ($1, $2, $3)',
					[id, request.userId, typeof body.justification === 'string' ? body.justification : null],
				)
				for (const item of parsedItems) {
					const equipment = await manager.query(
						'SELECT id FROM equipments WHERE id = $1',
						[item.equipmentId],
					)
					if (!equipment.length) throw new Error('Equipamento não encontrado.')
					await manager.query(
						`INSERT INTO acquisition_request_items
							(id, request_id, equipment_id, quantity)
						VALUES ($1, $2, $3, $4)`,
						[randomUUID(), id, item.equipmentId, item.quantity],
					)
				}
			})
			return {
				statusCode: 201,
				body: {
					id,
					status: 'pendente',
				},
			}
		}
		catch (error) {
			return this.bad(error instanceof Error ? error.message : 'Não foi possível registrar a solicitação.')
		}
	}

	public async evaluateRequest(request: Request): Promise<Response> {
		await this.authorizer.authorize(request.userId, Permission.EvaluateAcquisitionRequests)
		if (!UUID_PATTERN.test(request.params.id)) return this.bad('Identificador de solicitação inválido.')
		const body = isRecord(request.body) ? request.body : {}
		if (body.status !== 'aprovada' && body.status !== 'rejeitada') {
			return this.bad('Avaliação deve ser aprovada ou rejeitada.')
		}
		if (body.note !== undefined && typeof body.note !== 'string') {
			return this.bad('A observação da avaliação deve ser um texto.')
		}
		const result = await TypeORMDataSource.query(
			`UPDATE acquisition_requests
			SET status = $1, evaluated_by = $2, evaluated_at = now(), evaluation_note = $3
			WHERE id = $4 AND status = 'pendente'
			RETURNING id, status`,
			[body.status, request.userId, body.note || null, request.params.id],
		)
		if (result.length) {
			return {
				statusCode: 200,
				body: result[0],
			}
		}
		const existing = await TypeORMDataSource.query(
			'SELECT id FROM acquisition_requests WHERE id = $1',
			[request.params.id],
		)
		return existing.length
			? {
				statusCode: 409,
				body: { message: 'A solicitação já foi avaliada.' },
			}
			: {
				statusCode: 404,
				body: { message: 'Solicitação não encontrada.' },
			}
	}

	public async listEntries(request: Request): Promise<Response> {
		await this.authorizer.authorize(request.userId, Permission.ManageStockEntries)
		const type = request.query.type || null
		const rows = await TypeORMDataSource.query(
			`SELECT s.*, e.code, e.name AS equipment_name
			FROM stock_entries s
			JOIN equipments e ON e.id = s.equipment_id
			WHERE ($1::varchar IS NULL OR s.entry_type = $1)
			ORDER BY s.registered_at DESC`,
			[type],
		)
		return {
			statusCode: 200,
			body: rows,
		}
	}

	public async createEntry(request: Request): Promise<Response> {
		await this.authorizer.authorize(request.userId, Permission.ManageStockEntries)
		if (!request.userId) {
			return {
				statusCode: 401,
				body: { message: 'Autenticação necessária.' },
			}
		}
		const body = isRecord(request.body) ? request.body : {}
		const equipmentId = typeof body.equipmentId === 'string' ? body.equipmentId : ''
		const entryType = body.entryType
		const quantity = Number(body.quantity ?? 1)
		if (
			!UUID_PATTERN.test(equipmentId)
			|| (entryType !== 'compra' && entryType !== 'retorno_manutencao')
			|| !Number.isSafeInteger(quantity)
			|| quantity < 1
		) {
			return this.bad('Dados da entrada inválidos.')
		}
		if (entryType === 'compra' && (typeof body.supplierName !== 'string' || !body.supplierName.trim())) {
			return this.bad('Informe o fornecedor da compra.')
		}
		const installments: PurchaseInstallment[] = []
		if (entryType === 'compra') {
			if (body.paymentMode !== 'avista' && body.paymentMode !== 'parcelado') {
				return this.bad('Informe a forma de pagamento da compra.')
			}
			if (!Array.isArray(body.installments) || body.installments.length === 0) {
				return this.bad('Informe ao menos uma parcela para a compra.')
			}
			if (body.paymentMode === 'avista' && body.installments.length !== 1) {
				return this.bad('Compras à vista devem ter uma única parcela.')
			}
			for (const installment of body.installments) {
				if (
					!isRecord(installment)
					|| typeof installment.dueDate !== 'string'
					|| !isDate(installment.dueDate)
					|| !Number.isSafeInteger(installment.amountCents)
					|| Number(installment.amountCents) <= 0
					|| Number(installment.amountCents) > MAX_PURCHASE_AMOUNT_CENTS
				) {
					return this.bad('Informe datas e valores válidos para cada parcela.')
				}
				installments.push({
					dueDate: installment.dueDate,
					amountCents: Number(installment.amountCents),
				})
			}
		}
		try {
			const id = randomUUID()
			await TypeORMDataSource.transaction(async (manager) => {
				const equipment = await manager.query(
					'SELECT id, name, status FROM equipments WHERE id = $1 FOR UPDATE',
					[equipmentId],
				)
				if (!equipment.length) throw new Error('Equipamento não encontrado.')
				if (entryType === 'retorno_manutencao' && equipment[0].status !== 'manutencao') {
					throw new Error('O equipamento não está em manutenção.')
				}
				await manager.query(
					`INSERT INTO stock_entries
						(id, equipment_id, entry_type, quantity, supplier_name, reference_note, responsible_id)
					VALUES ($1, $2, $3, $4, $5, $6, $7)`,
					[
						id,
						equipmentId,
						entryType,
						quantity,
						typeof body.supplierName === 'string' ? body.supplierName.trim() || null : null,
						typeof body.note === 'string' ? body.note || null : null,
						request.userId,
					],
				)
				if (entryType === 'retorno_manutencao') {
					await manager.query(
						'UPDATE equipments SET status = $1 WHERE id = $2',
						['disponivel', equipmentId],
					)
				}
				if (entryType === 'compra') {
					await this.financialService.createPurchasePayables(manager, {
						stockEntryId: id,
						description: `Compra de ${equipment[0].name} (${quantity} unidade(s))`,
						paymentMode: body.paymentMode as 'avista' | 'parcelado',
						installments,
					})
				}
			})
			return {
				statusCode: 201,
				body: { id },
			}
		}
		catch (error) {
			return this.bad(error instanceof Error ? error.message : 'Falha ao registrar entrada.')
		}
	}

	public async financialReport(request: Request): Promise<Response> {
		await this.authorizer.authorize(request.userId, Permission.ReadReports)
		const month = request.query.month
		if (month && !isMonth(month)) {
			return this.bad('Mês deve estar no formato AAAA-MM.')
		}
		const rows = await TypeORMDataSource.query(
			`WITH reportable_titles AS (
				SELECT COALESCE(paid_on, due_date) AS reference_date,
					title_type, status, amount
				FROM financial_titles
				UNION ALL
				SELECT COALESCE(rr.paid_on, rr.due_date) AS reference_date,
					'receber' AS title_type,
					CASE WHEN rr.paid_on IS NULL THEN 'aberto' ELSE 'quitado' END AS status,
					rr.amount_cents::numeric / 100 AS amount
				FROM rental_receivables rr
			)
			SELECT to_char(date_trunc('month', reference_date), 'YYYY-MM') AS month,
				title_type AS type, status, COUNT(*) AS count,
				SUM(amount)::numeric(18, 2) AS total
			FROM reportable_titles
			WHERE ($1::varchar IS NULL OR to_char(date_trunc('month', reference_date), 'YYYY-MM') = $1)
			GROUP BY 1, 2, 3
			ORDER BY 1, 2, 3`,
			[month || null],
		)
		return {
			statusCode: 200,
			body: rows,
		}
	}

	public async stockReport(request: Request): Promise<Response> {
		const status = request.query.status || null
		const categoryId = request.query.categoryId || null
		await this.authorizer.authorize(request.userId, Permission.ReadReports)
		if (categoryId && !UUID_PATTERN.test(categoryId)) {
			return this.bad('Categoria inválida.')
		}
		const rows = await TypeORMDataSource.query(
			`SELECT c.name AS category, e.status, COUNT(*)::int AS quantity,
				SUM(e.daily_rate)::numeric(12, 2) AS daily_rate_total
			FROM equipments e
			JOIN categories c ON c.id = e.category_id
			WHERE ($1::varchar IS NULL OR e.status = $1)
				AND ($2::uuid IS NULL OR e.category_id = $2)
			GROUP BY c.name, e.status
			ORDER BY c.name, e.status`,
			[status, categoryId],
		)
		return {
			statusCode: 200,
			body: rows,
		}
	}

	public async promotionReport(request: Request): Promise<Response> {
		await this.authorizer.authorize(request.userId, Permission.ReadReports)
		const start = request.query.startDate
		const end = request.query.endDate
		if ((start && !isDate(start)) || (end && !isDate(end))) {
			return this.bad('Use datas no formato AAAA-MM-DD.')
		}
		const rows = await TypeORMDataSource.query(
			`SELECT id, name, start_date, end_date, rental_count, rental_target,
				CASE WHEN rental_target = 0 THEN 0
					ELSE ROUND(rental_count::numeric / rental_target * 100, 2)
				END AS achievement_percent,
				discount_percent
			FROM promotions
			WHERE ($1::date IS NULL OR end_date >= $1)
				AND ($2::date IS NULL OR start_date <= $2)
			ORDER BY start_date DESC`,
			[start || null, end || null],
		)
		return {
			statusCode: 200,
			body: rows,
		}
	}
}
