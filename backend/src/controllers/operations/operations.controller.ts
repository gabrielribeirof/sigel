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
import { requireActiveEmployee } from '../../services/employee-actor.js'
import { AppError } from '../../shared/errors/app.error.js'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const ACQUISITION_REQUEST_ACCESS = PermissionRequirement.any(
	Permission.ManageAcquisitionRequests,
	Permission.EvaluateAcquisitionRequests,
)

type RecordData = Record<string, unknown>
type RequestAllocation = {
	requestItemId: string
	quantity: number
}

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
		http.register('GET', '/acquisition-requests/approved-items', request => this.approvedRequestItems(request))
		http.register('GET', '/stock-entries', request => this.listEntries(request))
		http.register('POST', '/stock-entries', request => this.createEntry(request))
		http.register('GET', '/reports/financial-monthly', request => this.financialReport(request))
		http.register('GET', '/reports/stock-position', request => this.stockReport(request))
		http.register('GET', '/reports/promotions-performance', request => this.promotionReport(request))
		http.register('GET', '/reports/equipment-history', request => this.equipmentHistoryReport(request))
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
					'requestItemId', i.id,
						'equipmentId', i.equipment_id,
					'equipmentCode', e.code,
						'equipmentName', e.name,
					'quantity', i.quantity,
					'fulfilledQuantity', i.fulfilled_quantity,
					'remainingQuantity', i.quantity - i.fulfilled_quantity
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

	public async approvedRequestItems(request: Request): Promise<Response> {
		await this.authorizer.authorize(request.userId, Permission.ManageStockEntries)
		const equipmentId = request.query.equipmentId
		if (!equipmentId || !UUID_PATTERN.test(equipmentId)) {
			return this.bad('Selecione um equipamento válido.')
		}
		const rows = await TypeORMDataSource.query(
			`SELECT i.id AS "requestItemId", r.id AS "requestId",
				r.requested_at::text AS "requestedAt", e.code AS "equipmentCode",
				e.name AS "equipmentName", i.quantity,
				i.fulfilled_quantity AS "fulfilledQuantity",
				(i.quantity - i.fulfilled_quantity)::int AS "remainingQuantity"
			FROM acquisition_request_items i
			JOIN acquisition_requests r ON r.id = i.request_id
			JOIN equipments e ON e.id = i.equipment_id
			WHERE r.status = 'aprovada' AND i.equipment_id = $1
				AND i.fulfilled_quantity < i.quantity
			ORDER BY r.requested_at, i.id`,
			[equipmentId],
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
				const employeeId = await requireActiveEmployee(manager, request.userId!)
				await manager.query(
					`INSERT INTO acquisition_requests
						(id, requester_id, requester_employee_id, justification)
					VALUES ($1, $2, $3, $4)`,
					[
						id,
						request.userId,
						employeeId,
						typeof body.justification === 'string' ? body.justification : null,
					],
				)
				for (const item of parsedItems) {
					const equipment = await manager.query(
						'SELECT id FROM equipments WHERE id = $1',
						[item.equipmentId],
					)
					if (!equipment.length) throw new AppError('INVALID_PARAMETERS', 'Equipamento não encontrado.')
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
			if (error instanceof AppError) {
				return {
					statusCode: error.statusCode,
					body: { message: error.message },
				}
			}
			return this.bad('Não foi possível registrar a solicitação.')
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
		const result = await TypeORMDataSource.transaction(async (manager) => {
			const employeeId = await requireActiveEmployee(manager, request.userId!)
			const rows = await manager.query(
				`UPDATE acquisition_requests
				SET status = $1, evaluated_by = $2, evaluated_by_employee_id = $3,
					evaluated_at = now(), evaluation_note = $4
				WHERE id = $5 AND status = 'pendente'
				RETURNING id, status`,
				[body.status, request.userId, employeeId, body.note || null, request.params.id],
			)
			if (rows.length) {
				return {
					rows,
					exists: true,
				}
			}
			const existing = await manager.query(
				'SELECT id FROM acquisition_requests WHERE id = $1',
				[request.params.id],
			) as Array<{ id: string }>
			return {
				rows: [],
				exists: existing.length > 0,
			}
		})
		if (result.rows.length) {
			return {
				statusCode: 200,
				body: result.rows[0],
			}
		}
		return result.exists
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
			`SELECT s.*, e.code, e.name AS equipment_name, units.unit_codes
			FROM stock_entries s
			JOIN equipments e ON e.id = s.equipment_id
			LEFT JOIN LATERAL (
				SELECT string_agg(unit.code, ', ' ORDER BY unit.unit_number) AS unit_codes
				FROM stock_entry_units entry_unit
				JOIN equipment_units unit ON unit.id = entry_unit.equipment_unit_id
				WHERE entry_unit.stock_entry_id = s.id
			) units ON true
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
			|| !['compra', 'envio_manutencao', 'retorno_manutencao'].includes(String(entryType))
			|| !Number.isSafeInteger(quantity)
			|| quantity < 1
		) {
			return this.bad('Dados da entrada inválidos.')
		}
		const supplierId = typeof body.supplierId === 'string' ? body.supplierId : ''
		if (
			(entryType === 'compra' || entryType === 'retorno_manutencao')
			&& !UUID_PATTERN.test(supplierId)
		) {
			return this.bad(entryType === 'retorno_manutencao'
				? 'Selecione o fornecedor do serviço cadastrado.'
				: 'Selecione um fornecedor cadastrado.')
		}
		if (supplierId && !UUID_PATTERN.test(supplierId)) {
			return this.bad('Selecione um fornecedor cadastrado.')
		}
		const note = body.note === undefined || body.note === null ? null : body.note
		if (note !== null && (typeof note !== 'string' || note.length > 500)) {
			return this.bad('A observação deve ter no máximo 500 caracteres.')
		}
		const warrantyExpiresOn = body.warrantyExpiresOn === '' || body.warrantyExpiresOn == null
			? null
			: body.warrantyExpiresOn
		if (
			entryType === 'compra'
			&& warrantyExpiresOn !== null
			&& (typeof warrantyExpiresOn !== 'string' || !isDate(warrantyExpiresOn))
		) {
			return this.bad('Informe uma data final de garantia válida.')
		}
		if (
			entryType === 'retorno_manutencao'
			&& body.returnCondition !== 'bom'
			&& body.returnCondition !== 'danificado'
		) {
			return this.bad('Informe a condição do equipamento no retorno da manutenção.')
		}
		const installments: PurchaseInstallment[] = []
		const allocations: RequestAllocation[] = []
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
			if (!Array.isArray(body.requestAllocations) || body.requestAllocations.length === 0) {
				return this.bad('Vincule ao menos um item de solicitação aprovada.')
			}
			for (const allocation of body.requestAllocations) {
				if (
					!isRecord(allocation)
					|| typeof allocation.requestItemId !== 'string'
					|| !UUID_PATTERN.test(allocation.requestItemId)
					|| !Number.isSafeInteger(allocation.quantity)
					|| Number(allocation.quantity) <= 0
				) {
					return this.bad('Itens e quantidades de solicitações inválidos.')
				}
				allocations.push({
					requestItemId: allocation.requestItemId,
					quantity: Number(allocation.quantity),
				})
			}
			const hasDuplicateAllocation
				= new Set(allocations.map(allocation => allocation.requestItemId)).size !== allocations.length
			const allocatedQuantity = allocations.reduce((sum, allocation) => sum + allocation.quantity, 0)
			if (hasDuplicateAllocation || allocatedQuantity > quantity) {
				return this.bad(
					'As solicitações vinculadas devem ser únicas e não podem exceder a quantidade recebida.',
				)
			}
		}
		try {
			const id = randomUUID()
			await TypeORMDataSource.transaction(async (manager) => {
				const employeeId = await requireActiveEmployee(manager, request.userId!)
				const equipment = await manager.query(
					`SELECT id, code, name
					FROM equipments WHERE id = $1 FOR UPDATE`,
					[equipmentId],
				)
				if (!equipment.length) throw new AppError('INVALID_PARAMETERS', 'Equipamento não encontrado.')
				const suppliers = supplierId
					? await manager.query('SELECT id, name FROM suppliers WHERE id = $1', [supplierId])
					: []
				if (supplierId && !suppliers.length) {
					throw new AppError('INVALID_PARAMETERS', 'Fornecedor não encontrado.')
				}
				for (const allocation of allocations) {
					const requestItem = await manager.query(
						`SELECT i.id, i.equipment_id, i.quantity, i.fulfilled_quantity, r.status
						FROM acquisition_request_items i
						JOIN acquisition_requests r ON r.id = i.request_id
						WHERE i.id = $1 FOR UPDATE OF i`,
						[allocation.requestItemId],
					)
					const requestItemData = requestItem[0]
					const exceedsRemaining = requestItemData
						? allocation.quantity
						> Number(requestItemData.quantity) - Number(requestItemData.fulfilled_quantity)
						: false
					if (
						!requestItemData
						|| requestItemData.status !== 'aprovada'
						|| requestItemData.equipment_id !== equipmentId
						|| exceedsRemaining
					) {
						throw new AppError(
							'INVALID_PARAMETERS',
							'A solicitação não está aprovada, não corresponde ao equipamento '
							+ 'ou excede o saldo pendente.',
						)
					}
				}
				await manager.query(
					`INSERT INTO stock_entries
						(id, equipment_id, entry_type, quantity, supplier_name, supplier_id,
						 warranty_expires_on, reference_note, responsible_id, responsible_employee_id)
					VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
					[
						id,
						equipmentId,
						entryType,
						quantity,
						suppliers[0]?.name ?? null,
						supplierId || null,
						entryType === 'compra' ? warrantyExpiresOn : null,
						note,
						request.userId,
						employeeId,
					],
				)
				if (entryType === 'compra') {
					const [lastUnit] = await manager.query(
						`SELECT COALESCE(MAX(unit_number), 0)::int AS unit_number
						FROM equipment_units WHERE equipment_id = $1`,
						[equipmentId],
					) as Array<{ unit_number: number }>
					for (let offset = 1; offset <= quantity; offset += 1) {
						const unitNumber = Number(lastUnit.unit_number) + offset
						const unitId = randomUUID()
						await manager.query(
							`INSERT INTO equipment_units (id, equipment_id, unit_number, code, status)
							VALUES ($1, $2, $3, $4, 'novo')`,
							[unitId, equipmentId, unitNumber, `${equipment[0].code}-${unitNumber}`],
						)
						await manager.query(
							'INSERT INTO stock_entry_units (stock_entry_id, equipment_unit_id) VALUES ($1, $2)',
							[id, unitId],
						)
					}
				}
				else if (entryType === 'envio_manutencao') {
					const units = await manager.query(
						`SELECT id, status FROM equipment_units
						WHERE equipment_id = $1 AND status IN ('manutencao', 'novo', 'disponivel')
						ORDER BY CASE status WHEN 'manutencao' THEN 0 WHEN 'novo' THEN 1 ELSE 2 END,
							unit_number
						LIMIT $2 FOR UPDATE`,
						[equipmentId, quantity],
					) as Array<{
						id: string
						status: string
					}>
					if (units.length !== quantity) {
						throw new AppError(
							'INVALID_PARAMETERS',
							'A quantidade disponível ou aguardando manutenção é insuficiente.',
						)
					}
					for (const unit of units) {
						await manager.query(
							`UPDATE equipment_units SET status = 'em_manutencao_externa'
							WHERE id = $1 AND status = $2`,
							[unit.id, unit.status],
						)
						await manager.query(
							'INSERT INTO stock_entry_units (stock_entry_id, equipment_unit_id) VALUES ($1, $2)',
							[id, unit.id],
						)
					}
				}
				else {
					const units = await manager.query(
						`SELECT id FROM equipment_units
						WHERE equipment_id = $1 AND status = 'em_manutencao_externa'
						ORDER BY unit_number LIMIT $2 FOR UPDATE`,
						[equipmentId, quantity],
					) as Array<{ id: string }>
					if (units.length !== quantity) {
						throw new AppError('INVALID_PARAMETERS', 'A quantidade em manutenção externa é insuficiente.')
					}
					const status = body.returnCondition === 'danificado' ? 'manutencao' : 'disponivel'
					for (const unit of units) {
						await manager.query(
							`UPDATE equipment_units SET status = $1
							WHERE id = $2 AND status = 'em_manutencao_externa'`,
							[status, unit.id],
						)
						await manager.query(
							'INSERT INTO stock_entry_units (stock_entry_id, equipment_unit_id) VALUES ($1, $2)',
							[id, unit.id],
						)
					}
				}
				for (const allocation of allocations) {
					await manager.query(
						`INSERT INTO stock_entry_request_items (stock_entry_id, request_item_id, quantity)
						VALUES ($1, $2, $3)`,
						[id, allocation.requestItemId, allocation.quantity],
					)
					await manager.query(
						`UPDATE acquisition_request_items
						SET fulfilled_quantity = fulfilled_quantity + $1 WHERE id = $2`,
						[allocation.quantity, allocation.requestItemId],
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
			if (error instanceof AppError) {
				return {
					statusCode: error.statusCode,
					body: { message: error.message },
				}
			}
			return this.bad('Falha ao registrar entrada.')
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
			`SELECT c.name AS category, inventory.status,
				COUNT(*)::int AS quantity,
				SUM(e.daily_rate)::numeric(12, 2) AS daily_rate_total
			FROM equipments e
			JOIN categories c ON c.id = e.category_id
			JOIN equipment_units unit ON unit.equipment_id = e.id
			CROSS JOIN LATERAL (
				SELECT CASE
					WHEN unit.status IN ('novo', 'disponivel') THEN 'disponivel'
					WHEN unit.status = 'locado' THEN 'locado'
					WHEN unit.status IN ('manutencao', 'em_manutencao_externa') THEN 'manutencao'
					ELSE 'baixado'
				END AS status
			) inventory
			WHERE true
				AND ($1::varchar IS NULL OR inventory.status = $1)
				AND ($2::uuid IS NULL OR e.category_id = $2)
			GROUP BY c.name, inventory.status
			ORDER BY c.name, inventory.status`,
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

	public async equipmentHistoryReport(request: Request): Promise<Response> {
		await this.authorizer.authorize(request.userId, Permission.ReadReports)
		const equipmentId = request.query.equipmentId
		if (!equipmentId || !UUID_PATTERN.test(equipmentId)) {
			return this.bad('Selecione um equipamento para consultar o histórico.')
		}
		const equipment = await TypeORMDataSource.query(
			'SELECT id FROM equipments WHERE id = $1',
			[equipmentId],
		)
		if (!equipment.length) {
			return {
				statusCode: 404,
				body: { message: 'Equipamento não encontrado.' },
			}
		}
		const rows = await TypeORMDataSource.query(
			`SELECT e.code AS "equipmentCode", e.name AS "equipmentName",
				entry.entry_type AS "eventType", entry.registered_at::date::text AS "eventDate",
				entry.quantity, supplier.name AS counterparty,
				entry.warranty_expires_on::text AS "warrantyExpiresOn",
				entry.reference_note AS observation, NULL::text AS condition,
				NULL::text AS "returnDate",
				units.codes AS "unitCodes"
			FROM stock_entries entry
			JOIN equipments e ON e.id = entry.equipment_id
			LEFT JOIN suppliers supplier ON supplier.id = entry.supplier_id
			LEFT JOIN LATERAL (
				SELECT string_agg(unit.code, ', ' ORDER BY unit.unit_number) AS codes
				FROM stock_entry_units entry_unit
				JOIN equipment_units unit ON unit.id = entry_unit.equipment_unit_id
				WHERE entry_unit.stock_entry_id = entry.id
			) units ON true
			WHERE entry.equipment_id = $1
			UNION ALL
			SELECT e.code AS "equipmentCode", e.name AS "equipmentName",
				'locacao' AS "eventType", r.pickup_date::text AS "eventDate",
				ri.quantity, customer.name AS counterparty,
				NULL::text AS "warrantyExpiresOn", NULL::text AS observation,
				CASE WHEN ri.returned_damaged_quantity > 0
					THEN 'danificado: ' || ri.returned_damaged_quantity::text
						|| ', íntegro: ' || ri.returned_good_quantity::text
					ELSE CASE WHEN r.status = 'concluida' THEN 'íntegro' ELSE 'pendente' END
				END AS condition,
				r.actual_return_date::text AS "returnDate",
				string_agg(unit.code, ', ' ORDER BY unit.unit_number) AS "unitCodes"
			FROM rental_items ri
			JOIN rentals r ON r.id = ri.rental_id
			JOIN customers customer ON customer.id = r.customer_id
			JOIN equipments e ON e.id = ri.equipment_id
			LEFT JOIN rental_item_units item_unit ON item_unit.rental_item_id = ri.id
			LEFT JOIN equipment_units unit ON unit.id = item_unit.equipment_unit_id
			WHERE ri.equipment_id = $1
			GROUP BY ri.id, e.id, r.id, customer.id
			ORDER BY "eventDate" DESC`,
			[equipmentId],
		)
		return {
			statusCode: 200,
			body: rows,
		}
	}
}
