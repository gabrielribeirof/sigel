import { randomUUID } from 'node:crypto'
import { TypeORMDataSource } from '../config/typeorm/data-source.js'

import { AppError } from '../shared/errors/app.error.js'
import { quoteRental, type Installment } from './rental-settlement.js'

type ItemInput = {
	categoryId: string
	name: string
	quantity: number
}
type RentalInput = {
	customerId: string
	pickupDate: string
	returnDate: string
	items: ItemInput[]
	promotionId: string | null
	installments: Installment[]
}

const UUID_PATTERN
	= /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function invalid(message: string): never {
	throw new AppError('INVALID_PARAMETERS', message)
}

function uuid(value: unknown): value is string {
	return typeof value === 'string' && UUID_PATTERN.test(value)
}

function date(value: unknown): value is string {
	if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
	const parsedDate = new Date(`${value}T00:00:00.000Z`)
	return !Number.isNaN(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === value
}

export function parseRental(value: unknown): RentalInput {
	const body = (value ?? {}) as Record<string, unknown>
	const { customerId, pickupDate, returnDate, items } = body
	if (!uuid(customerId)) return invalid('O cliente é obrigatório. Selecione um cliente válido.')
	if (!date(pickupDate) || !date(returnDate)) return invalid('Informe datas válidas de retirada e devolução.')
	if (returnDate < pickupDate) return invalid('A devolução prevista não pode ser anterior à retirada.')
	if (!Array.isArray(items) || !items.length) return invalid('Adicione pelo menos um equipamento.')
	const seen = new Set<string>()
	const parsed: ItemInput[] = []
	for (const item of items) {
		if (!item || !uuid(item.categoryId) || typeof item.name !== 'string' || !item.name.trim()) {
			return invalid('Selecione equipamentos válidos e informe quantidades inteiras positivas.')
		}
		if (!Number.isSafeInteger(item.quantity) || item.quantity < 1) {
			return invalid('Selecione equipamentos válidos e informe quantidades inteiras positivas.')
		}
		const key = JSON.stringify([item.categoryId, item.name.trim()])
		if (seen.has(key)) return invalid('Equipamento repetido. Ajuste a quantidade na linha existente.')
		seen.add(key)
		parsed.push({
			categoryId: item.categoryId,
			name: item.name.trim(),
			quantity: item.quantity,
		})
	}
	const promotionId = body.promotionId ?? null
	if (promotionId !== null && !uuid(promotionId)) return invalid('Selecione um pacote válido.')
	const payments = body.installments === undefined ? [] : body.installments
	if (!Array.isArray(payments)) return invalid('Informe as parcelas da locação.')
	const installments: Installment[] = []
	for (const row of payments) {
		if (!row || !date(row.dueDate) || !Number.isSafeInteger(row.amountCents)) {
			return invalid('Informe vencimento, valor e data de pagamento válidos para cada parcela.')
		}
		if (row.amountCents <= 0 || (row.paidOn != null && !date(row.paidOn))) {
			return invalid('Informe vencimento, valor e data de pagamento válidos para cada parcela.')
		}
		installments.push({
			dueDate: row.dueDate,
			amountCents: row.amountCents,
			paidOn: row.paidOn ?? null,
		})
	}
	return {
		customerId,
		pickupDate,
		returnDate,
		items: parsed,
		promotionId,
		installments,
	}
}

export class RentalService {
	async options() {
		const customers = await TypeORMDataSource.query(
			'SELECT id, name, document, type FROM customers ORDER BY name',
		) as Array<Record<string, unknown>>
		const equipments = await TypeORMDataSource.query(`
			SELECT e.category_id AS "categoryId", c.name AS "categoryName", e.name,
				COUNT(*)::int AS available, MIN(e.daily_rate)::numeric AS "dailyRate"
			FROM equipments e JOIN categories c ON c.id = e.category_id
			WHERE e.status = 'disponivel'
			GROUP BY e.category_id, c.name, e.name
			ORDER BY c.name, e.name
		`) as Array<Record<string, unknown>>
		const promotions = await TypeORMDataSource.query('SELECT id, name FROM promotions ORDER BY name')
		return {
			customers,
			equipments,
			promotions,
		}
	}

	async list() {
		return TypeORMDataSource.query(`
			SELECT r.id, r.pickup_date::text AS "pickupDate", r.expected_return_date::text AS "expectedReturnDate",
				r.actual_return_date::text AS "actualReturnDate", r.status, c.name AS "customerName",
				COUNT(ri.id)::int AS "itemCount"
			FROM rentals r JOIN customers c ON c.id = r.customer_id
			LEFT JOIN rental_items ri ON ri.rental_id = r.id
			GROUP BY r.id, c.name ORDER BY r.created_at DESC
		`)
	}

	async preview(value: unknown) {
		const input = parseRental(value)
		const { summary } = await quoteRental(TypeORMDataSource.manager, input, false)
		return summary
	}

	async register(value: unknown, userId: string) {
		const input = parseRental(value)
		return TypeORMDataSource.transaction(async (manager) => {
			const { units, summary } = await quoteRental(manager, input, true)
			const expected = (value as Record<string, unknown>).expectedTotalCents
			if (expected !== undefined && expected !== summary.totalCents) {
				return invalid('O valor mudou. Volte e confira um novo resumo.')
			}
			const userRows = await manager.query(
				'SELECT employee_id FROM users WHERE id = $1 AND active = true',
				[userId],
			) as Array<{ employee_id: string | null }>
			if (!userRows.length) return invalid('Funcionário responsável não encontrado ou inativo.')
			const rentalId = randomUUID()
			await manager.query(
				`INSERT INTO rentals (
					id, customer_id, employee_id, created_by_user_id, pickup_date,
					expected_return_date, status, created_at, promotion_id, total_cents
				)
				 VALUES ($1,$2,$3,$4,$5,$6,'pendente',$7,$8,$9)`,
				[
					rentalId,
					input.customerId,
					userRows[0].employee_id,
					userId,
					input.pickupDate,
					input.returnDate,
					new Date(),
					input.promotionId,
					summary.totalCents,
				],
			)
			for (const equipment of units) {
				await manager.query(
					'INSERT INTO rental_items (id,rental_id,equipment_id) VALUES ($1,$2,$3)',
					[randomUUID(), rentalId, equipment.id],
				)
				await manager.query('UPDATE equipments SET status = \'locado\' WHERE id = $1', [equipment.id])
			}
			for (const [index, installment] of summary.installments.entries()) {
				await manager.query(
					`INSERT INTO rental_receivables (
						rental_id, installment, due_date, amount_cents, paid_on
					) VALUES ($1,$2,$3,$4,$5)`,
					[
						rentalId,
						index + 1,
						installment.dueDate,
						installment.amountCents,
						installment.paidOn,
					],
				)
			}
			if (input.promotionId) {
				await manager.query(
					'UPDATE promotions SET rental_count = rental_count + 1 WHERE id = $1',
					[input.promotionId],
				)
			}
			return {
				id: rentalId,
				status: 'pendente',
				message: 'Locação registrada com sucesso.',
				equipmentCount: units.length,
			}
		})
	}

	async pendingReturns() {
		return TypeORMDataSource.query(`
			SELECT r.id, r.pickup_date::text AS "pickupDate", r.expected_return_date::text AS "expectedReturnDate",
				c.name AS "customerName", c.document AS "customerDocument",
				COUNT(ri.id)::int AS "itemCount"
			FROM rentals r JOIN customers c ON c.id = r.customer_id
			JOIN rental_items ri ON ri.rental_id = r.id
			WHERE r.status = 'pendente'
			GROUP BY r.id, c.name, c.document ORDER BY r.expected_return_date, c.name
		`)
	}

	async returnDetails(id: string) {
		if (!uuid(id)) return invalid('Identificador de locação inválido.')
		const rentals = await TypeORMDataSource.query(`
			SELECT r.id, r.pickup_date::text AS "pickupDate", r.expected_return_date::text AS "expectedReturnDate",
				c.name AS "customerName", r.status
			FROM rentals r JOIN customers c ON c.id = r.customer_id WHERE r.id = $1
		`, [id]) as Array<Record<string, unknown>>
		if (!rentals.length) throw new AppError('NOT_FOUND', 'Locação não encontrada.')
		const items = await TypeORMDataSource.query(`
			SELECT ri.equipment_id AS "equipmentId", e.code, e.name, c.name AS "categoryName",
				ri.condition_on_return AS "conditionOnReturn"
			FROM rental_items ri JOIN equipments e ON e.id = ri.equipment_id
			JOIN categories c ON c.id = e.category_id WHERE ri.rental_id = $1 ORDER BY e.code
		`, [id]) as Array<Record<string, unknown>>
		return {
			rental: rentals[0],
			items,
		}
	}

	async previewReturn(id: string, value: unknown) {
		if (!uuid(id)) return invalid('Identificador de locação inválido.')
		const body = (value ?? {}) as Record<string, unknown>
		if (!date(body.actualReturnDate)) return invalid('Informe uma data real de devolução válida.')
		if (!Array.isArray(body.items) || !body.items.length) {
			return invalid('A vistoria dos equipamentos é obrigatória.')
		}
		const detail = await this.returnDetails(id)
		if (detail.rental.status !== 'pendente') throw new AppError('CONFLICT', 'Esta locação já foi devolvida.')
		if (String(body.actualReturnDate) < String(detail.rental.pickupDate).slice(0, 10)) {
			return invalid('A data real da devolução não pode ser anterior à retirada.')
		}
		const submitted = body.items as Array<Record<string, unknown>>
		const seen = new Set<string>()
		for (const item of submitted) {
			if (!item || !uuid(item.equipmentId) || !['bom', 'danificado'].includes(String(item.condition))) {
				return invalid('Avalie o estado de conservação de todos os equipamentos.')
			}
			if (seen.has(String(item.equipmentId))) return invalid('Equipamento repetido na vistoria.')
			seen.add(String(item.equipmentId))
		}
		const registered = detail.items.map(item => item.equipmentId).sort()
		const received = [...seen].sort()
		if (registered.length !== received.length || registered.some((item, index) => item !== received[index])) {
			return invalid('A vistoria deve incluir todos os equipamentos desta locação.')
		}
		return {
			rental: detail.rental,
			actualReturnDate: body.actualReturnDate,
			items: detail.items.map(item => ({
				...item,
				condition: submitted.find(row => row.equipmentId === item.equipmentId)?.condition,
			})),
			message: 'Confira o resumo antes de confirmar o recebimento.',
		}
	}

	async completeReturn(id: string, value: unknown) {
		if (!uuid(id)) return invalid('Identificador de locação inválido.')
		const body = (value ?? {}) as Record<string, unknown>
		if (!date(body.actualReturnDate)) return invalid('Informe uma data real de devolução válida.')
		if (!Array.isArray(body.items) || !body.items.length) {
			return invalid('A vistoria dos equipamentos é obrigatória.')
		}
		const seen = new Set<string>()
		const items = body.items as Array<Record<string, unknown>>
		for (const item of items) {
			if (!item || !uuid(item.equipmentId) || !['bom', 'danificado'].includes(String(item.condition))) {
				return invalid('Avalie o estado de conservação de todos os equipamentos.')
			}
			if (seen.has(String(item.equipmentId))) return invalid('Equipamento repetido na vistoria.')
			seen.add(String(item.equipmentId))
		}
		return TypeORMDataSource.transaction(async (manager) => {
			const rentals = await manager.query(
				'SELECT id,status,pickup_date::text AS pickup_date FROM rentals WHERE id = $1 FOR UPDATE',
				[id],
			) as Array<{
				id: string
				status: string
				pickup_date: string
			}>
			if (!rentals.length) throw new AppError('NOT_FOUND', 'Locação não encontrada.')
			if (rentals[0].status !== 'pendente') throw new AppError('CONFLICT', 'Esta locação já foi devolvida.')
			if (String(body.actualReturnDate) < String(rentals[0].pickup_date).slice(0, 10)) {
				return invalid('A data real da devolução não pode ser anterior à retirada.')
			}
			const registered = await manager.query(
				'SELECT equipment_id FROM rental_items WHERE rental_id = $1 ORDER BY equipment_id',
				[id],
			) as Array<{ equipment_id: string }>
			const registeredIds = registered.map(item => item.equipment_id).sort()
			const receivedIds = [...seen].sort()
			if (registeredIds.length !== receivedIds.length) {
				return invalid('A vistoria deve incluir todos os equipamentos desta locação.')
			}
			if (registeredIds.some((item, index) => item !== receivedIds[index])) {
				return invalid('A vistoria deve incluir todos os equipamentos desta locação.')
			}
			for (const item of items) {
				await manager.query(
					'UPDATE rental_items SET condition_on_return = $1 WHERE rental_id = $2 AND equipment_id = $3',
					[item.condition, id, item.equipmentId],
				)
				await manager.query(
					'UPDATE equipments SET status = $1 WHERE id = $2',
					[item.condition === 'danificado' ? 'manutencao' : 'disponivel', item.equipmentId],
				)
			}
			await manager.query(
				'UPDATE rentals SET status = \'concluida\', actual_return_date = $1 WHERE id = $2',
				[body.actualReturnDate, id],
			)
			return {
				id,
				status: 'concluida',
				message: 'Devolução registrada e vistoria concluída com sucesso.',
			}
		})
	}
}
