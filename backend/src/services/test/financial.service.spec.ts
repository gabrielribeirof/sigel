import type { DataSource, EntityManager } from 'typeorm'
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

const { FinancialService } = await import('../financial.service.js')
const RENTAL_ID = '01900000-0000-7000-8000-000000000001'
const TITLE_ID = '01900000-0000-7000-8000-000000000002'

function createService() {
	const manager = { query: jest.fn() }
	const transaction = jest.fn(async <T>(callback: (manager: EntityManager) => Promise<T>) =>
		callback(manager as unknown as EntityManager))
	const dataSource = {
		query: jest.fn().mockResolvedValue([]),
		transaction,
	} as unknown as Pick<DataSource, 'query' | 'transaction'>
	return {
		service: new FinancialService(dataSource),
		manager,
		query: dataSource.query,
		transaction,
	}
}

describe('FinancialService', () => {
	it('filters financial titles by their actual settlement date', async () => {
		const { service, query } = createService()

		await service.list({ paidOn: '2026-12-07' })

		expect(query).toHaveBeenCalledWith(
			expect.stringContaining('paid_on = $4::date'),
			[null, null, null, '2026-12-07'],
		)
	})

	it('rejects invalid payment dates without starting a transaction', async () => {
		const { service, transaction } = createService()

		await expect(service.settleReceivable(RENTAL_ID, 1, '2026-02-30'))
			.rejects.toMatchObject<AppError>({ statusCode: 400 })
		expect(transaction).not.toHaveBeenCalled()
	})

	it('records receivables and rejects a repeated settlement', async () => {
		const { service, manager } = createService()
		manager.query.mockResolvedValueOnce([])
		await expect(service.settleReceivable(RENTAL_ID, 1, '2026-11-27'))
			.rejects.toMatchObject<AppError>({ statusCode: 404 })

		manager.query
			.mockResolvedValueOnce([{
				rental_id: RENTAL_ID,
				installment: 1,
				paid_on: null,
			}])
			.mockResolvedValueOnce([])

		await expect(service.settleReceivable(RENTAL_ID, 1, '2026-11-27'))
			.resolves.toMatchObject({
				status: 'quitado',
				paidOn: '2026-11-27',
			})
		expect(manager.query).toHaveBeenLastCalledWith(
			expect.stringContaining('UPDATE rental_receivables SET paid_on'),
			['2026-11-27', RENTAL_ID, 1],
		)

		manager.query.mockResolvedValueOnce([{
			rental_id: RENTAL_ID,
			installment: 1,
			paid_on: '2026-11-27',
		}])
		await expect(service.settleReceivable(RENTAL_ID, 1, '2026-11-28'))
			.rejects.toMatchObject<AppError>({ statusCode: 409 })
	})

	it('returns not found for an unknown payable and settles a pending one', async () => {
		const { service, manager } = createService()
		manager.query.mockResolvedValueOnce([])
		await expect(service.settlePayable(TITLE_ID, '2026-11-27'))
			.rejects.toMatchObject<AppError>({ statusCode: 404 })

		manager.query
			.mockResolvedValueOnce([{
				id: TITLE_ID,
				status: 'aberto',
				paid_on: null,
			}])
			.mockResolvedValueOnce([])
		await expect(service.settlePayable(TITLE_ID, '2026-11-28'))
			.resolves.toMatchObject({
				status: 'quitado',
				paidOn: '2026-11-28',
			})
		expect(manager.query).toHaveBeenLastCalledWith(
			expect.stringContaining('UPDATE financial_titles SET status = \'quitado\''),
			['2026-11-28', TITLE_ID],
		)
	})

	it('adds a settlement date to a paid payable that has none', async () => {
		const { service, manager } = createService()
		manager.query
			.mockResolvedValueOnce([{
				id: TITLE_ID,
				status: 'quitado',
				paid_on: null,
			}])
			.mockResolvedValueOnce([])

		await expect(service.addPayableSettlementDate(TITLE_ID, '2026-12-07'))
			.resolves.toMatchObject({
				status: 'quitado',
				paidOn: '2026-12-07',
			})
		expect(manager.query).toHaveBeenLastCalledWith(
			expect.stringContaining('SET paid_on = $1'),
			['2026-12-07', TITLE_ID],
		)
	})

	it('creates cash purchases as a single already-settled payable', async () => {
		const { service, manager } = createService()

		await service.createPurchasePayables(manager as unknown as EntityManager, {
			stockEntryId: TITLE_ID,
			description: 'Compra de equipamento',
			paymentMode: 'avista',
			installments: [{
				dueDate: '2026-11-27',
				amountCents: 12550,
			}],
		})

		expect(manager.query).toHaveBeenCalledWith(
			expect.stringContaining('VALUES ($1, \'pagar\', $2, $3, $4, $5, $6, $7, $8)'),
			expect.arrayContaining([
				'Compra de equipamento',
				'125.50',
				'2026-11-27',
				'quitado',
			]),
		)
	})

	it('validates IDs, installments, dates, and conflict states across settlements', async () => {
		const { service, manager } = createService()

		await expect(service.settleReceivable('bad-id', 1, '2026-12-01')).rejects.toMatchObject({ statusCode: 400 })
		await expect(service.settleReceivable(RENTAL_ID, 0, '2026-12-01')).rejects.toMatchObject({ statusCode: 400 })
		await expect(service.settleReceivable(RENTAL_ID, 1, 123)).rejects.toMatchObject({ statusCode: 400 })

		manager.query.mockResolvedValueOnce([{
			id: TITLE_ID,
			status: 'quitado',
			paid_on: '2026-12-01',
		}])
		await expect(service.settlePayable(TITLE_ID, '2026-12-02')).rejects.toMatchObject({ statusCode: 409 })

		manager.query.mockResolvedValueOnce([])
		await expect(service.addPayableSettlementDate(TITLE_ID, '2026-12-07'))
			.rejects.toMatchObject({ statusCode: 404 })

		manager.query.mockResolvedValueOnce([{
			id: TITLE_ID,
			status: 'aberto',
			paid_on: null,
		}])
		await expect(service.addPayableSettlementDate(TITLE_ID, '2026-12-07'))
			.rejects.toMatchObject({ statusCode: 409 })

		manager.query.mockResolvedValueOnce([{
			id: TITLE_ID,
			status: 'quitado',
			paid_on: '2026-12-01',
		}])
		await expect(service.addPayableSettlementDate(TITLE_ID, '2026-12-07'))
			.rejects.toMatchObject({ statusCode: 409 })
	})

	it('validates createPurchasePayables inputs and creates parcelado payables as aberto', async () => {
		const { service, manager } = createService()

		await expect(service.createPurchasePayables(manager as unknown as EntityManager, {
			stockEntryId: TITLE_ID,
			description: 'Compra',
			paymentMode: 'avista',
			installments: [],
		})).rejects.toMatchObject({ statusCode: 400 })

		await expect(service.createPurchasePayables(manager as unknown as EntityManager, {
			stockEntryId: TITLE_ID,
			description: 'Compra',
			paymentMode: 'avista',
			installments: [
				{
					dueDate: '2026-12-01',
					amountCents: 100,
				},
				{
					dueDate: '2026-12-02',
					amountCents: 100,
				},
			],
		})).rejects.toMatchObject({ statusCode: 400 })

		await expect(service.createPurchasePayables(manager as unknown as EntityManager, {
			stockEntryId: TITLE_ID,
			description: 'Compra',
			paymentMode: 'parcelado',
			installments: [{
				dueDate: '2026-12-01',
				amountCents: 0,
			}],
		})).rejects.toMatchObject({ statusCode: 400 })

		await service.createPurchasePayables(manager as unknown as EntityManager, {
			stockEntryId: TITLE_ID,
			description: 'Compra parcelada',
			paymentMode: 'parcelado',
			installments: [
				{
					dueDate: '2026-12-10',
					amountCents: 5000,
				},
				{
					dueDate: '2027-01-10',
					amountCents: 5005,
				},
			],
		})

		expect(manager.query).toHaveBeenCalledTimes(2)
		expect(manager.query).toHaveBeenLastCalledWith(
			expect.stringContaining('INSERT INTO financial_titles'),
			expect.arrayContaining(['Compra parcelada', '50.05', '2027-01-10', 'aberto', 2, null, TITLE_ID]),
		)
	})
})
