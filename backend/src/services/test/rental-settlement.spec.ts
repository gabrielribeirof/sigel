import type { EntityManager } from 'typeorm'
import { jest } from '@jest/globals'
import { EnvConfig } from '../../config/env/env.config.js'
import { VineEnvValidator } from '../../config/env/vine.env-validator.js'
import { AppError } from '../../shared/errors/app.error.js'

await EnvConfig.init(new VineEnvValidator(), {
	HTTP_PORT: '4000',
	DATABASE_HOST: 'database',
	DATABASE_PORT: '5432',
	DATABASE_USER: 'myuser',
	DATABASE_PASSWORD: 'mypassword',
	DATABASE_NAME: 'mydatabase',
	JWT_SECRET: 'a-secret-with-at-least-thirty-two-characters',
})

const { quoteRental } = await import('../rental-settlement.js')

function managerWith(...responses: unknown[]): EntityManager {
	const query = jest.fn()
	for (const response of responses) {
		query.mockResolvedValueOnce(response)
	}
	return { query } as unknown as EntityManager
}

function createManager(customerType: 'PF' | 'PJ'): EntityManager {
	const query = jest.fn()
		.mockResolvedValueOnce([{
			id: 'customer-id',
			name: 'Cliente',
			type: customerType,
		}])
		.mockResolvedValueOnce([{
			id: 'equipment-id',
			code: 'EQ-001',
			name: 'Projetor',
			categoryId: 'category-id',
			categoryName: 'Vídeo',
			rateCents: '1250',
			availableQuantity: 4,
			eligible: false,
		}])
		.mockResolvedValueOnce([{ id: 'unit-1' }, { id: 'unit-2' }])
	return { query } as unknown as EntityManager
}

const input = {
	customerId: 'customer-id',
	pickupDate: '2026-03-01',
	returnDate: '2026-03-03',
	items: [{
		equipmentId: 'equipment-id',
		quantity: 2,
	}],
	promotionId: null,
	installments: [
		{
			dueDate: '2026-04-01',
			amountCents: 2500,
			paidOn: null,
		},
		{
			dueDate: '2026-05-01',
			amountCents: 2500,
			paidOn: null,
		},
	],
}

describe('quoteRental', () => {
	it('accepts balanced installments for a legal-entity customer and reserves quantity', async () => {
		const manager = createManager('PJ')
		const { units, summary } = await quoteRental(manager, input, true)

		expect(units[0].quantity).toBe(2)
		expect(summary.totalCents).toBe(5000)
		expect(summary.installments).toEqual(input.installments)
		expect(manager.query).toHaveBeenNthCalledWith(
			2,
			expect.stringContaining('pe.promotion_id = $2'),
			['equipment-id', null],
		)
	})

	it('rejects installment plans for an individual customer', async () => {
		await expect(quoteRental(createManager('PF'), input, true))
			.rejects.toMatchObject<AppError>({ type: 'INVALID_PARAMETERS' })
	})

	it('rejects a requested promotion that is not active on the pickup date', async () => {
		await expect(quoteRental(managerWith(
			[{
				id: 'customer-id',
				name: 'Cliente',
				type: 'PF',
			}],
			[],
		), {
			...input,
			promotionId: 'promotion-id',
			installments: [],
		}, false)).rejects.toMatchObject<AppError>({ type: 'INVALID_PARAMETERS' })
	})

	it('rejects equipment outside a selected promotion', async () => {
		await expect(quoteRental(managerWith(
			[{
				id: 'customer-id',
				name: 'Cliente',
				type: 'PF',
			}],
			[{
				id: 'promotion-id',
				name: 'Evento',
				basisPoints: 1500,
			}],
			[{
				id: 'equipment-id',
				code: 'EQ-001',
				name: 'Projetor',
				categoryId: 'category-id',
				categoryName: 'Vídeo',
				rateCents: '1250',
				availableQuantity: 4,
				eligible: false,
			}],
		), {
			...input,
			promotionId: 'promotion-id',
			installments: [],
		}, false)).rejects.toMatchObject<AppError>({ type: 'INVALID_PARAMETERS' })
	})

	it('applies the promotion only to eligible equipment and creates an immediate cash installment', async () => {
		const manager = managerWith(
			[{
				id: 'customer-id',
				name: 'Cliente',
				type: 'PF',
			}],
			[{
				id: 'promotion-id',
				name: 'Evento',
				basisPoints: 1000,
			}],
			[{
				id: 'equipment-id',
				code: 'EQ-001',
				name: 'Projetor',
				categoryId: 'category-id',
				categoryName: 'Vídeo',
				rateCents: '10000',
				availableQuantity: 1,
				eligible: true,
			}],
		)
		const result = await quoteRental(manager, {
			...input,
			promotionId: 'promotion-id',
			pickupDate: '2026-03-01',
			returnDate: '2026-03-02',
			items: [{
				equipmentId: 'equipment-id',
				quantity: 1,
			}],
			installments: [],
		}, false)

		expect(result.summary).toMatchObject({
			discountCents: 1000,
			totalCents: 9000,
		})
		expect(result.summary.installments).toHaveLength(1)
		expect(result.summary.installments[0]).toMatchObject({
			amountCents: 9000,
			paidOn: expect.any(String),
		})
		expect(manager.query).toHaveBeenCalledTimes(3)
	})

	it('rejects stock races where the locked unit count is below the available count', async () => {
		await expect(quoteRental(managerWith(
			[{
				id: 'customer-id',
				name: 'Cliente',
				type: 'PF',
			}],
			[{
				id: 'equipment-id',
				code: 'EQ-001',
				name: 'Projetor',
				categoryId: 'category-id',
				categoryName: 'Vídeo',
				rateCents: '1250',
				availableQuantity: 2,
				eligible: false,
			}],
			[{ id: 'unit-1' }],
		), {
			...input,
			items: [{
				equipmentId: 'equipment-id',
				quantity: 2,
			}],
			installments: [],
		}, true)).rejects.toMatchObject<AppError>({ type: 'INVALID_PARAMETERS' })
	})

	it('rejects PJ installment totals that do not equal the rental total', async () => {
		await expect(quoteRental(managerWith(
			[{
				id: 'customer-id',
				name: 'Cliente PJ',
				type: 'PJ',
			}],
			[{
				id: 'equipment-id',
				code: 'EQ-001',
				name: 'Projetor',
				categoryId: 'category-id',
				categoryName: 'Vídeo',
				rateCents: '1250',
				availableQuantity: 1,
				eligible: false,
			}],
			[{ id: 'unit-1' }],
		), {
			...input,
			installments: [{
				dueDate: '2026-04-01',
				amountCents: 1,
				paidOn: null,
			}],
		}, true)).rejects.toMatchObject<AppError>({ type: 'INVALID_PARAMETERS' })
	})
})
