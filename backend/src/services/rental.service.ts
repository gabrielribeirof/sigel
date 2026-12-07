import { randomUUID } from 'node:crypto'
import { TypeORMDataSource } from '../config/typeorm/data-source.js'

import { AppError } from '../shared/errors/app.error.js'
import { quoteRental, type Installment } from './rental-settlement.js'
import { requireActiveEmployee } from './employee-actor.js'

type ItemInput = {
	equipmentId: string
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
type ReturnCondition = 'bom' | 'danificado'
type InspectedUnit = {
	equipmentUnitId: string
	condition: ReturnCondition
}
type InspectionItem = {
	equipmentId: string
	units: InspectedUnit[]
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

function parseInspectionItems(value: unknown): InspectionItem[] {
	if (!Array.isArray(value) || value.length === 0) {
		return invalid('A vistoria dos equipamentos é obrigatória.')
	}
	const equipmentIds = new Set<string>()
	const unitIds = new Set<string>()
	const result: InspectionItem[] = []
	for (const item of value) {
		if (!item || typeof item !== 'object' || Array.isArray(item)) {
			return invalid('Avalie o estado de cada unidade devolvida.')
		}
		const row = item as Record<string, unknown>
		if (!uuid(row.equipmentId) || !Array.isArray(row.units) || row.units.length === 0) {
			return invalid('Avalie o estado de cada unidade devolvida.')
		}
		if (equipmentIds.has(row.equipmentId)) return invalid('Equipamento repetido na vistoria.')
		equipmentIds.add(row.equipmentId)
		const units: InspectedUnit[] = []
		for (const unit of row.units) {
			if (!unit || typeof unit !== 'object' || Array.isArray(unit)) {
				return invalid('Informe uma condição válida para cada unidade.')
			}
			const unitRow = unit as Record<string, unknown>
			if (
				!uuid(unitRow.equipmentUnitId)
				|| (unitRow.condition !== 'bom' && unitRow.condition !== 'danificado')
			) {
				return invalid('Informe uma condição válida para cada unidade.')
			}
			if (unitIds.has(unitRow.equipmentUnitId)) return invalid('Unidade repetida na vistoria.')
			unitIds.add(unitRow.equipmentUnitId)
			units.push({
				equipmentUnitId: unitRow.equipmentUnitId,
				condition: unitRow.condition,
			})
		}
		result.push({
			equipmentId: row.equipmentId,
			units,
		})
	}
	return result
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
		if (!item || !uuid(item.equipmentId)) {
			return invalid('Selecione equipamentos válidos e informe quantidades inteiras positivas.')
		}
		if (!Number.isSafeInteger(item.quantity) || item.quantity < 1) {
			return invalid('Selecione equipamentos válidos e informe quantidades inteiras positivas.')
		}
		if (seen.has(item.equipmentId)) return invalid('Equipamento repetido. Ajuste a quantidade na linha existente.')
		seen.add(item.equipmentId)
		parsed.push({
			equipmentId: item.equipmentId,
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
			SELECT e.id AS "equipmentId", e.code, e.category_id AS "categoryId",
				c.name AS "categoryName", e.name,
				COUNT(unit.id)::int AS available,
				e.daily_rate::numeric AS "dailyRate"
			FROM equipments e
			JOIN categories c ON c.id = e.category_id
			JOIN equipment_units unit ON unit.equipment_id = e.id
				AND unit.status IN ('novo', 'disponivel')
			GROUP BY e.id, c.id
			ORDER BY c.name, e.name, e.code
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
				COALESCE(SUM(ri.quantity), 0)::int AS "itemCount"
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
			const employeeId = await requireActiveEmployee(manager, userId)
			const { units, summary } = await quoteRental(manager, input, true)
			const expected = (value as Record<string, unknown>).expectedTotalCents
			if (expected !== undefined && expected !== summary.totalCents) {
				return invalid('O valor mudou. Volte e confira um novo resumo.')
			}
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
					employeeId,
					userId,
					input.pickupDate,
					input.returnDate,
					new Date(),
					input.promotionId,
					summary.totalCents,
				],
			)
			for (const equipment of units) {
				const reservedUnits = await manager.query(
					`UPDATE equipment_units SET status = 'locado'
					WHERE id = ANY($1::uuid[]) AND status IN ('novo', 'disponivel')
					RETURNING id`,
					[equipment.unitIds],
				) as Array<{ id: string }>
				if (reservedUnits.length !== equipment.quantity) {
					throw new AppError('CONFLICT', `O estoque de ${equipment.name} foi alterado. Atualize a locação.`)
				}
				const rentalItemId = randomUUID()
				await manager.query(
					'INSERT INTO rental_items (id,rental_id,equipment_id,quantity) VALUES ($1,$2,$3,$4)',
					[rentalItemId, rentalId, equipment.id, equipment.quantity],
				)
				for (const unitId of equipment.unitIds) {
					await manager.query(
						`INSERT INTO rental_item_units (rental_item_id, equipment_unit_id)
						VALUES ($1, $2)`,
						[rentalItemId, unitId],
					)
				}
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
				equipmentCount: units.reduce((total, equipment) => total + equipment.quantity, 0),
			}
		})
	}

	async pendingReturns() {
		return TypeORMDataSource.query(`
			SELECT r.id, r.pickup_date::text AS "pickupDate", r.expected_return_date::text AS "expectedReturnDate",
				c.name AS "customerName", c.document AS "customerDocument",
				COALESCE(SUM(ri.quantity), 0)::int AS "itemCount"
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
				ri.quantity, ri.returned_good_quantity AS "returnedGoodQuantity",
				ri.returned_damaged_quantity AS "returnedDamagedQuantity",
				ri.condition_on_return AS "conditionOnReturn",
				COALESCE(
					json_agg(json_build_object(
						'id', unit.id, 'code', unit.code, 'status', unit.status
					) ORDER BY unit.unit_number) FILTER (WHERE unit.id IS NOT NULL),
					'[]'
				) AS units
			FROM rental_items ri
			JOIN equipments e ON e.id = ri.equipment_id
			JOIN categories c ON c.id = e.category_id
			LEFT JOIN rental_item_units item_unit ON item_unit.rental_item_id = ri.id
			LEFT JOIN equipment_units unit ON unit.id = item_unit.equipment_unit_id
			WHERE ri.rental_id = $1
			GROUP BY ri.id, e.id, c.id
			ORDER BY e.code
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
		const submitted = parseInspectionItems(body.items)
		const detail = await this.returnDetails(id)
		if (detail.rental.status !== 'pendente') throw new AppError('CONFLICT', 'Esta locação já foi devolvida.')
		if (String(body.actualReturnDate) < String(detail.rental.pickupDate).slice(0, 10)) {
			return invalid('A data real da devolução não pode ser anterior à retirada.')
		}
		const detailItems = detail.items as Array<Record<string, unknown>>
		const registered = detailItems.map(item => String(item.equipmentId)).sort()
		const received = submitted.map(item => item.equipmentId).sort()
		if (registered.length !== received.length || registered.some((item, index) => item !== received[index])) {
			return invalid('A vistoria deve incluir todos os equipamentos desta locação.')
		}
		for (const item of detailItems) {
			const submittedItem = submitted.find(row => row.equipmentId === item.equipmentId)!
			const unitList = Array.isArray(item.units) ? item.units as Array<Record<string, unknown>> : []
			const registeredUnits = unitList.map(unit => String(unit.id)).sort()
			const receivedUnits = submittedItem.units.map(unit => unit.equipmentUnitId).sort()
			if (
				registeredUnits.length !== Number(item.quantity)
				|| registeredUnits.length !== receivedUnits.length
				|| registeredUnits.some((unitId, index) => unitId !== receivedUnits[index])
				|| unitList.some(unit => unit.status !== 'locado')
			) {
				return invalid('A vistoria deve identificar todas as unidades ainda locadas.')
			}
		}
		return {
			rental: detail.rental,
			actualReturnDate: body.actualReturnDate,
			items: detailItems.map((item) => {
				const submittedItem = submitted.find(row => row.equipmentId === item.equipmentId)!
				const unitList = Array.isArray(item.units) ? item.units as Array<Record<string, unknown>> : []
				return {
					...item,
					units: unitList.map((unit) => {
						const inspected = submittedItem.units.find(row => row.equipmentUnitId === unit.id)!
						return {
							...unit,
							condition: inspected.condition,
						}
					}),
				}
			}),
			message: 'Confira o resumo antes de confirmar o recebimento.',
		}
	}

	async completeReturn(id: string, value: unknown, userId: string) {
		if (!uuid(id)) return invalid('Identificador de locação inválido.')
		const body = (value ?? {}) as Record<string, unknown>
		if (!date(body.actualReturnDate)) return invalid('Informe uma data real de devolução válida.')
		const items = parseInspectionItems(body.items)
		return TypeORMDataSource.transaction(async (manager) => {
			const employeeId = await requireActiveEmployee(manager, userId)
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
				'SELECT id, equipment_id, quantity FROM rental_items WHERE rental_id = $1 ORDER BY equipment_id',
				[id],
			) as Array<{
				id: string
				equipment_id: string
				quantity: number
			}>
			const registeredIds = registered.map(item => item.equipment_id).sort()
			const receivedIds = items.map(item => item.equipmentId).sort()
			if (
				registeredIds.length !== receivedIds.length
				|| registeredIds.some((item, index) => item !== receivedIds[index])
			) {
				return invalid('A vistoria deve incluir todos os equipamentos desta locação.')
			}
			for (const item of items) {
				const rentalItem = registered.find(row => row.equipment_id === item.equipmentId)
				if (!rentalItem) return invalid('A vistoria deve incluir todos os equipamentos desta locação.')
				const rentalUnits = await manager.query(
					`SELECT unit.id, unit.status
					FROM rental_item_units item_unit
					JOIN equipment_units unit ON unit.id = item_unit.equipment_unit_id
					WHERE item_unit.rental_item_id = $1 AND item_unit.returned_condition IS NULL
					ORDER BY unit.unit_number
					FOR UPDATE OF unit`,
					[rentalItem.id],
				) as Array<{
					id: string
					status: string
				}>
				const rentalUnitIds = rentalUnits.map(unit => unit.id).sort()
				const inspectedUnitIds = item.units.map(unit => unit.equipmentUnitId).sort()
				if (
					rentalUnits.length !== Number(rentalItem.quantity)
					|| rentalUnitIds.length !== inspectedUnitIds.length
					|| rentalUnitIds.some((unitId, index) => unitId !== inspectedUnitIds[index])
					|| rentalUnits.some(unit => unit.status !== 'locado')
				) {
					return invalid('A vistoria deve identificar todas as unidades ainda locadas.')
				}
				let goodQuantity = 0
				let damagedQuantity = 0
				for (const unit of item.units) {
					const damaged = unit.condition === 'danificado'
					if (damaged) damagedQuantity += 1
					else goodQuantity += 1
					const updated = await manager.query(
						`UPDATE equipment_units SET status = $1
						WHERE id = $2 AND status = 'locado' RETURNING id`,
						[damaged ? 'manutencao' : 'disponivel', unit.equipmentUnitId],
					) as Array<{ id: string }>
					if (!updated.length) {
						throw new AppError('CONFLICT', 'Uma unidade mudou de situação durante a vistoria.')
					}
					await manager.query(
						`UPDATE rental_item_units SET returned_condition = $1
						WHERE rental_item_id = $2 AND equipment_unit_id = $3
							AND returned_condition IS NULL`,
						[unit.condition, rentalItem.id, unit.equipmentUnitId],
					)
				}
				await manager.query(
					`UPDATE rental_items
					SET condition_on_return = CASE WHEN $1 > 0 THEN 'danificado' ELSE 'bom' END,
						returned_good_quantity = $2, returned_damaged_quantity = $1
					WHERE id = $3`,
					[damagedQuantity, goodQuantity, rentalItem.id],
				)
			}
			await manager.query(
				`UPDATE rentals SET status = 'concluida', actual_return_date = $1,
					returned_by_employee_id = $2 WHERE id = $3`,
				[body.actualReturnDate, employeeId, id],
			)
			return {
				id,
				status: 'concluida',
				message: 'Devolução registrada e vistoria concluída com sucesso.',
			}
		})
	}
}
