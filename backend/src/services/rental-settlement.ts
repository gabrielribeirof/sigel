import type { EntityManager } from 'typeorm'
import { AppError } from '../shared/errors/app.error.js'

export type Installment = {
	dueDate: string
	amountCents: number
	paidOn: string | null
}
type Selection = {
	equipmentId: string
	quantity: number
}
type Equipment = {
	id: string
	code: string
	name: string
	categoryId: string
	categoryName: string
	rateCents: string
	availableQuantity: number
	eligible: boolean
}
type Reservation = Equipment & {
	quantity: number
	unitIds: string[]
}
type Promotion = {
	id: string
	name: string
	basisPoints: number
}

function reject(message: string): never {
	throw new AppError('INVALID_PARAMETERS', message)
}

export async function quoteRental(manager: EntityManager, input: {
	customerId: string
	pickupDate: string
	returnDate: string
	items: Selection[]
	promotionId: string | null
	installments: Installment[]
}, lock: boolean) {
	const customers = await manager.query('SELECT id, name, type FROM customers WHERE id = $1', [input.customerId]) as {
		id: string
		name: string
		type: string
	}[]
	const customer = customers[0]
	if (!customer) reject('Cliente não encontrado. Selecione um cliente cadastrado.')
	let promotion: Promotion | null = null
	if (input.promotionId) {
		const rows = await manager.query(`SELECT id, name, (discount_percent * 100)::int AS "basisPoints"
			FROM promotions WHERE id = $1 AND $2::date BETWEEN start_date AND end_date
			${lock ? 'FOR UPDATE' : ''}`, [input.promotionId, input.pickupDate]) as Promotion[]
		if (!rows.length) reject('O pacote selecionado não está vigente na retirada.')
		promotion = rows[0]
	}
	const days = Math.max(1, (Date.parse(input.returnDate) - Date.parse(input.pickupDate)) / 86400000)
	const reservations: Reservation[] = []
	const items = []
	let gross = 0n
	let eligible = 0n
	for (const item of input.items) {
		const rows = await manager.query(
			`SELECT e.id, e.code, e.name, e.category_id AS "categoryId",
				c.name AS "categoryName", (e.daily_rate * 100)::bigint AS "rateCents",
				(SELECT COUNT(*)::int FROM equipment_units unit
					WHERE unit.equipment_id = e.id AND unit.status IN ('novo', 'disponivel'))
					AS "availableQuantity",
				EXISTS (
					SELECT 1
					FROM promotion_equipments pe
					WHERE pe.equipment_id = e.id AND pe.promotion_id = $2
				) AS eligible
			FROM equipments e
			JOIN categories c ON c.id = e.category_id
			WHERE e.id = $1
			${lock ? 'FOR UPDATE OF e' : ''}`,
			[item.equipmentId, input.promotionId],
		) as Equipment[]
		const equipment = rows[0]
		if (!equipment || Number(equipment.availableQuantity) < item.quantity) {
			const equipmentName = equipment?.name ?? 'equipamento'
			const availableQuantity = Number(equipment?.availableQuantity ?? 0)
			reject(
				`Estoque insuficiente para ${equipmentName}. `
				+ `Disponíveis: ${availableQuantity}; solicitados: ${item.quantity}.`,
			)
		}
		const unitRows = lock
			? await manager.query(
				`SELECT id FROM equipment_units
				WHERE equipment_id = $1 AND status IN ('novo', 'disponivel')
				ORDER BY CASE status WHEN 'novo' THEN 0 ELSE 1 END, unit_number
				LIMIT $2 FOR UPDATE`,
				[item.equipmentId, item.quantity],
			) as Array<{ id: string }>
			: []
		if (lock && unitRows.length !== item.quantity) {
			reject(
				`Estoque insuficiente para ${equipment.name}. `
				+ `Disponíveis: ${unitRows.length}; solicitados: ${item.quantity}.`,
			)
		}
		const cost = BigInt(equipment.rateCents) * BigInt(days) * BigInt(item.quantity)
		gross += cost
		if (equipment.eligible) eligible += cost
		reservations.push({
			...equipment,
			quantity: item.quantity,
			unitIds: unitRows.map(unit => unit.id),
		})
		items.push({
			...item,
			code: equipment.code,
			name: equipment.name,
			categoryName: equipment.categoryName,
			available: equipment.availableQuantity,
			dailyRate: Number(equipment.rateCents) / 100,
		})
	}
	if (promotion && !reservations.some(unit => unit.eligible)) {
		reject('Nenhum equipamento selecionado pertence ao pacote.')
	}
	const discount = (eligible * BigInt(promotion?.basisPoints ?? 0) + 5000n) / 10000n
	if (gross > BigInt(Number.MAX_SAFE_INTEGER)) reject('Valor da locação acima do limite suportado.')
	const totalCents = Number(gross - discount)
	const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
	const installments = input.installments.length
		? input.installments
		: [
			{
				dueDate: today,
				amountCents: totalCents,
				paidOn: today,
			},
		]
	if (input.installments.length && customer.type !== 'PJ') {
		reject('O pagamento a prazo está disponível para clientes PJ.')
	}
	if (installments.reduce((sum, row) => sum + BigInt(row.amountCents), 0n) !== BigInt(totalCents)) {
		reject(`A soma das parcelas deve ser igual ao total da locação: R$ ${(totalCents / 100).toFixed(2)}.`)
	}
	return {
		units: reservations,
		summary: {
			customer,
			items,
			pickupDate: input.pickupDate,
			returnDate: input.returnDate,
			days,
			promotion,
			discountCents: Number(discount),
			totalCents,
			installments,
		},
	}
}
