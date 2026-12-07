import type { EntityManager } from 'typeorm'
import { AppError } from '../shared/errors/app.error.js'

export type Installment = {
	dueDate: string
	amountCents: number
	paidOn: string | null
}
type Selection = {
	categoryId: string
	name: string
	quantity: number
}
type Equipment = {
	id: string
	code: string
	rateCents: string
	eligible: boolean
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
	const units: Equipment[] = []
	const items = []
	let gross = 0n
	let eligible = 0n
	for (const item of input.items) {
		const rows = await manager.query(
			`SELECT e.id, e.code, (e.daily_rate * 100)::bigint AS "rateCents",
				EXISTS (
					SELECT 1
					FROM promotion_equipments pe
					WHERE pe.equipment_id = e.id AND pe.promotion_id = $3
				) AS eligible
			FROM equipments e
			WHERE e.category_id = $1 AND e.name = $2 AND e.status = 'disponivel'
			ORDER BY eligible DESC, e.code ${lock ? 'FOR UPDATE OF e' : ''}`,
			[item.categoryId, item.name, input.promotionId],
		) as Equipment[]
		if (rows.length < item.quantity) {
			reject(
				`Estoque insuficiente para ${item.name}. Disponíveis: ${rows.length}; solicitados: ${item.quantity}.`,
			)
		}
		for (const unit of rows.slice(0, item.quantity)) {
			const cost = BigInt(unit.rateCents) * BigInt(days)
			gross += cost
			if (unit.eligible) eligible += cost
			units.push(unit)
		}
		items.push({
			...item,
			available: rows.length,
			dailyRate: rows.reduce((lowest, unit) => Math.min(lowest, Number(unit.rateCents)), Infinity) / 100,
		})
	}
	if (promotion && !units.some(unit => unit.eligible)) reject('Nenhum equipamento selecionado pertence ao pacote.')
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
		units,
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
