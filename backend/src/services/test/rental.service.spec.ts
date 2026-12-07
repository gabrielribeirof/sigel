import { jest } from '@jest/globals'
import type { EntityManager } from 'typeorm'
import { AppError } from '../../shared/errors/app.error.js'
import { EnvConfig } from '../../config/env/env.config.js'
import { VineEnvValidator } from '../../config/env/vine.env-validator.js'

await EnvConfig.init(new VineEnvValidator(), {
	HTTP_PORT: '4000',
	DATABASE_HOST: 'database',
	DATABASE_PORT: '5432',
	DATABASE_USER: 'myuser',
	DATABASE_PASSWORD: 'mypassword',
	DATABASE_NAME: 'mydatabase',
	JWT_SECRET: 'a-secret-with-at-least-thirty-two-characters',
})

const { TypeORMDataSource } = await import('../../config/typeorm/data-source.js')
const { parseRental, RentalService } = await import('../rental.service.js')

const CUSTOMER_ID = '01900000-0000-7000-8000-000000000001'
const EQUIPMENT_ID = '01900000-0000-7000-8000-000000000002'
const UNIT_ID = '01900000-0000-7000-8000-000000000003'
const RENTAL_ID = '01900000-0000-7000-8000-000000000004'
const RENTAL_ITEM_ID = '01900000-0000-7000-8000-000000000005'
const USER_ID = '01900000-0000-7000-8000-000000000006'
const EMPLOYEE_ID = '01900000-0000-7000-8000-000000000007'

function rentalInput(overrides: Record<string, unknown> = {}) {
	return {
		customerId: CUSTOMER_ID,
		pickupDate: '2026-03-01',
		returnDate: '2026-03-02',
		items: [{
			equipmentId: EQUIPMENT_ID,
			quantity: 1,
		}],
		promotionId: null,
		installments: [],
		...overrides,
	}
}

function transactionWith(manager: { query: ReturnType<typeof jest.fn> }) {
	const transaction = jest.spyOn(TypeORMDataSource, 'transaction')
	transaction.mockImplementation(async callback =>
		callback(manager as unknown as EntityManager))
	return transaction
}

describe('parseRental', () => {
	it('normalizes optional promotion and cash installments', () => {
		expect(parseRental(rentalInput())).toMatchObject({
			customerId: CUSTOMER_ID,
			promotionId: null,
			installments: [],
			items: [{
				equipmentId: EQUIPMENT_ID,
				quantity: 1,
			}],
		})
	})

	it.each([
		['requires a valid customer', rentalInput({ customerId: '' })],
		['rejects impossible dates', rentalInput({ pickupDate: '2026-02-30' })],
		['rejects return before pickup', rentalInput({ returnDate: '2026-02-28' })],
		['requires at least one item', rentalInput({ items: [] })],
		['requires UUID equipment ids', rentalInput({
			items: [{
				equipmentId: 'equipment',
				quantity: 1,
			}],
		})],
		['requires positive integer quantities', rentalInput({
			items: [{
				equipmentId: EQUIPMENT_ID,
				quantity: 0,
			}],
		})],
		['rejects duplicate equipment lines', rentalInput({
			items: [
				{
					equipmentId: EQUIPMENT_ID,
					quantity: 1,
				},
				{
					equipmentId: EQUIPMENT_ID,
					quantity: 2,
				},
			],
		})],
		['requires a valid promotion id', rentalInput({ promotionId: 'promotion' })],
		['requires installments to be an array', rentalInput({ installments: {} })],
		['requires valid installment dates and integer amounts', rentalInput({
			installments: [{
				dueDate: '2026-02-30',
				amountCents: 1000,
			}],
		})],
		['rejects non-positive installment amounts', rentalInput({
			installments: [{
				dueDate: '2026-03-01',
				amountCents: 0,
			}],
		})],
		['validates optional payment dates', rentalInput({
			installments: [{
				dueDate: '2026-03-01',
				amountCents: 1000,
				paidOn: '2026-02-30',
			}],
		})],
	] as Array<[string, unknown]>)('rejects invalid input: %s', (_reason, input) => {
		expect(() => parseRental(input)).toThrow(AppError)
	})
})

describe('RentalService', () => {
	afterEach(() => jest.restoreAllMocks())

	it('returns rental selection options from customers, available equipment and promotions', async () => {
		const customers = [{
			id: CUSTOMER_ID,
			name: 'Cliente',
		}]
		const equipments = [{
			equipmentId: EQUIPMENT_ID,
			available: 2,
		}]
		const promotions = [{
			id: 'promotion-id',
			name: 'Evento',
		}]
		const query = jest.spyOn(TypeORMDataSource, 'query')
			.mockResolvedValueOnce(customers)
			.mockResolvedValueOnce(equipments)
			.mockResolvedValueOnce(promotions)

		await expect(new RentalService().options()).resolves.toEqual({
			customers,
			equipments,
			promotions,
		})
		expect(query).toHaveBeenNthCalledWith(2, expect.stringContaining('unit.status IN (\'novo\', \'disponivel\')'))
	})

	it('lists rentals and pending returns', async () => {
		const rows = [{ id: RENTAL_ID }]
		const query = jest.spyOn(TypeORMDataSource, 'query')
			.mockResolvedValueOnce(rows)
			.mockResolvedValueOnce(rows)
		const service = new RentalService()

		await expect(service.list()).resolves.toEqual(rows)
		await expect(service.pendingReturns()).resolves.toEqual(rows)
		expect(query).toHaveBeenCalledTimes(2)
	})

	it('rejects invalid return identifiers without querying the database', async () => {
		const query = jest.spyOn(TypeORMDataSource, 'query')
		await expect(new RentalService().returnDetails('invalid'))
			.rejects.toMatchObject<AppError>({ type: 'INVALID_PARAMETERS' })
		expect(query).not.toHaveBeenCalled()
	})

	it('returns not found when a rental does not exist', async () => {
		const query = jest.spyOn(TypeORMDataSource, 'query').mockResolvedValueOnce([])
		await expect(new RentalService().returnDetails(RENTAL_ID))
			.rejects.toMatchObject<AppError>({ statusCode: 404 })
		expect(query).toHaveBeenCalledTimes(1)
	})

	it('returns rental and unit details for inspection', async () => {
		const rental = {
			id: RENTAL_ID,
			status: 'pendente',
		}
		const items = [{
			equipmentId: EQUIPMENT_ID,
			quantity: 1,
			units: [{ id: UNIT_ID }],
		}]
		jest.spyOn(TypeORMDataSource, 'query')
			.mockResolvedValueOnce([rental])
			.mockResolvedValueOnce(items)

		await expect(new RentalService().returnDetails(RENTAL_ID)).resolves.toEqual({
			rental,
			items,
		})
	})

	it('rejects a return preview that omits an equipment unit', async () => {
		const service = new RentalService()
		jest.spyOn(service, 'returnDetails').mockResolvedValue({
			rental: {
				id: RENTAL_ID,
				status: 'pendente',
				pickupDate: '2026-03-01',
			},
			items: [{
				equipmentId: EQUIPMENT_ID,
				quantity: 1,
				units: [{
					id: UNIT_ID,
					code: 'EQ-1',
					status: 'locado',
				}],
			}],
		})

		await expect(service.previewReturn(RENTAL_ID, {
			actualReturnDate: '2026-03-02',
			items: [{
				equipmentId: EQUIPMENT_ID,
				units: [],
			}],
		})).rejects.toMatchObject<AppError>({ type: 'INVALID_PARAMETERS' })
	})

	it('previews every inspected unit with its current condition', async () => {
		const service = new RentalService()
		jest.spyOn(service, 'returnDetails').mockResolvedValue({
			rental: {
				id: RENTAL_ID,
				status: 'pendente',
				pickupDate: '2026-03-01',
			},
			items: [{
				equipmentId: EQUIPMENT_ID,
				quantity: 1,
				units: [{
					id: UNIT_ID,
					code: 'EQ-1',
					status: 'locado',
				}],
			}],
		})

		await expect(service.previewReturn(RENTAL_ID, {
			actualReturnDate: '2026-03-02',
			items: [{
				equipmentId: EQUIPMENT_ID,
				units: [{
					equipmentUnitId: UNIT_ID,
					condition: 'danificado',
				}],
			}],
		})).resolves.toMatchObject({ items: [{ units: [{ condition: 'danificado' }] }] })
	})

	it('registers a cash rental, reserves its units and creates a receivable', async () => {
		const manager = { query: jest.fn() }
		manager.query
			.mockResolvedValueOnce([{ id: EMPLOYEE_ID }])
			.mockResolvedValueOnce([{
				id: CUSTOMER_ID,
				name: 'Cliente',
				type: 'PF',
			}])
			.mockResolvedValueOnce([{
				id: EQUIPMENT_ID,
				code: 'EQ-1',
				name: 'Projetor',
				categoryId: '01900000-0000-7000-8000-000000000008',
				categoryName: 'Vídeo',
				rateCents: '1250',
				availableQuantity: 1,
				eligible: false,
			}])
			.mockResolvedValueOnce([{ id: UNIT_ID }])
			.mockResolvedValueOnce([])
			.mockResolvedValueOnce([{ id: UNIT_ID }])
			.mockResolvedValueOnce([])
			.mockResolvedValueOnce([])
			.mockResolvedValueOnce([])
		transactionWith(manager)

		await expect(new RentalService().register({
			...rentalInput(),
			expectedTotalCents: 1250,
		}, USER_ID)).resolves.toMatchObject({
			status: 'pendente',
			equipmentCount: 1,
		})
		expect(manager.query).toHaveBeenCalledWith(
			expect.stringContaining('UPDATE equipment_units SET status = \'locado\''),
			[[UNIT_ID]],
		)
		expect(manager.query).toHaveBeenCalledWith(
			expect.stringContaining('INSERT INTO rental_receivables'),
			[
				expect.any(String),
				1,
				expect.any(String),
				1250,
				expect.any(String),
			],
		)
	})

	it('rejects a rental preview total that changed before registration', async () => {
		const manager = { query: jest.fn() }
		manager.query
			.mockResolvedValueOnce([{ id: EMPLOYEE_ID }])
			.mockResolvedValueOnce([{
				id: CUSTOMER_ID,
				name: 'Cliente',
				type: 'PF',
			}])
			.mockResolvedValueOnce([{
				id: EQUIPMENT_ID,
				code: 'EQ-1',
				name: 'Projetor',
				categoryId: '01900000-0000-7000-8000-000000000008',
				categoryName: 'Vídeo',
				rateCents: '1250',
				availableQuantity: 1,
				eligible: false,
			}])
			.mockResolvedValueOnce([{ id: UNIT_ID }])
		transactionWith(manager)

		await expect(new RentalService().register({
			...rentalInput(),
			expectedTotalCents: 999,
		}, USER_ID)).rejects.toMatchObject<AppError>({ type: 'INVALID_PARAMETERS' })
		expect(manager.query).not.toHaveBeenCalledWith(
			expect.stringContaining('INSERT INTO rentals'),
			expect.anything(),
		)
	})

	it('requires the complete active unit set before completing a return', async () => {
		const manager = { query: jest.fn() }
		manager.query
			.mockResolvedValueOnce([{ id: EMPLOYEE_ID }])
			.mockResolvedValueOnce([{
				id: RENTAL_ID,
				status: 'pendente',
				pickup_date: '2026-03-01',
			}])
			.mockResolvedValueOnce([{
				id: RENTAL_ITEM_ID,
				equipment_id: EQUIPMENT_ID,
				quantity: 1,
			}])
			.mockResolvedValueOnce([{
				id: UNIT_ID,
				status: 'locado',
			}])
			.mockResolvedValueOnce([{ id: UNIT_ID }])
			.mockResolvedValueOnce([])
			.mockResolvedValueOnce([])
			.mockResolvedValueOnce([])
		transactionWith(manager)

		await expect(new RentalService().completeReturn(RENTAL_ID, {
			actualReturnDate: '2026-03-02',
			items: [{
				equipmentId: EQUIPMENT_ID,
				units: [{
					equipmentUnitId: UNIT_ID,
					condition: 'bom',
				}],
			}],
		}, USER_ID)).resolves.toMatchObject({ status: 'concluida' })
		expect(manager.query).toHaveBeenCalledWith(
			expect.stringContaining('UPDATE equipment_units SET status = $1'),
			['disponivel', UNIT_ID],
		)
		expect(manager.query).toHaveBeenCalledWith(
			expect.stringContaining('UPDATE rentals SET status = \'concluida\''),
			['2026-03-02', EMPLOYEE_ID, RENTAL_ID],
		)
	})

	it('covers preview, promotion increment, stock race conflict, and return validation edge cases', async () => {
		const service = new RentalService()
		const PROMO_ID = '01900000-0000-7000-8000-000000000099'
		const EQUIPMENT_ID_2 = '01900000-0000-7000-8000-000000000098'
		const UNIT_ID_2 = '01900000-0000-7000-8000-000000000097'

		// preview()
		const mgrSpy = jest.spyOn(TypeORMDataSource.manager, 'query')
			.mockResolvedValueOnce([{
				id: CUSTOMER_ID,
				name: 'Cliente',
				type: 'PF',
			}])
			.mockResolvedValueOnce([{
				id: EQUIPMENT_ID,
				code: 'EQ-1',
				name: 'Projetor',
				categoryId: '01900000-0000-7000-8000-000000000008',
				categoryName: 'Vídeo',
				rateCents: '1000',
				availableQuantity: 1,
				eligible: false,
			}])
			.mockResolvedValueOnce([{ id: UNIT_ID }])
		const preview = await service.preview(rentalInput())
		expect(preview.totalCents).toBe(1000)
		mgrSpy.mockRestore()

		// register() with promotionId + stock conflict
		const conflictManager = {
			query: jest.fn()
				.mockResolvedValueOnce([{ id: EMPLOYEE_ID }])
				.mockResolvedValueOnce([{
					id: CUSTOMER_ID,
					name: 'Cliente',
					type: 'PF',
				}])
				.mockResolvedValueOnce([{
					id: PROMO_ID,
					name: 'Promo',
					startDate: '2026-01-01',
					endDate: '2026-12-31',
					discountPercent: '10',
				}])
				.mockResolvedValueOnce([{
					id: EQUIPMENT_ID,
					code: 'EQ-1',
					name: 'Projetor',
					categoryId: '01900000-0000-7000-8000-000000000008',
					categoryName: 'Vídeo',
					rateCents: '1000',
					availableQuantity: 1,
					eligible: true,
				}])
				.mockResolvedValueOnce([{ id: UNIT_ID }])
				.mockResolvedValueOnce([])
				.mockResolvedValueOnce([]),
		}
		transactionWith(conflictManager)
		await expect(service.register(rentalInput({ promotionId: PROMO_ID }), USER_ID))
			.rejects.toMatchObject({ statusCode: 409 })

		// register() with promotionId succeeds and increments rental_count
		const promoManager = {
			query: jest.fn()
				.mockResolvedValueOnce([{ id: EMPLOYEE_ID }])
				.mockResolvedValueOnce([{
					id: CUSTOMER_ID,
					name: 'Cliente',
					type: 'PF',
				}])
				.mockResolvedValueOnce([{
					id: PROMO_ID,
					name: 'Promo',
					startDate: '2026-01-01',
					endDate: '2026-12-31',
					discountPercent: '10',
				}])
				.mockResolvedValueOnce([{
					id: EQUIPMENT_ID,
					code: 'EQ-1',
					name: 'Projetor',
					categoryId: '01900000-0000-7000-8000-000000000008',
					categoryName: 'Vídeo',
					rateCents: '1000',
					availableQuantity: 1,
					eligible: true,
				}])
				.mockResolvedValueOnce([{ id: UNIT_ID }])
				.mockResolvedValueOnce([])
				.mockResolvedValueOnce([{ id: UNIT_ID }])
				.mockResolvedValueOnce([])
				.mockResolvedValueOnce([])
				.mockResolvedValueOnce([])
				.mockResolvedValueOnce([]),
		}
		transactionWith(promoManager)
		await expect(service.register(rentalInput({ promotionId: PROMO_ID }), USER_ID))
			.resolves.toMatchObject({ status: 'pendente' })
		expect(promoManager.query).toHaveBeenCalledWith(
			'UPDATE promotions SET rental_count = rental_count + 1 WHERE id = $1',
			[PROMO_ID],
		)

		// previewReturn validation branches
		await expect(service.previewReturn('bad', {})).rejects.toMatchObject({ statusCode: 400 })
		await expect(service.previewReturn(RENTAL_ID, { actualReturnDate: 'bad' }))
			.rejects.toMatchObject({ statusCode: 400 })
		await expect(service.previewReturn(RENTAL_ID, {
			actualReturnDate: '2026-03-02',
			items: [],
		}))
			.rejects.toMatchObject({ statusCode: 400 })
		await expect(service.previewReturn(RENTAL_ID, {
			actualReturnDate: '2026-03-02',
			items: [null],
		}))
			.rejects.toMatchObject({ statusCode: 400 })
		await expect(service.previewReturn(RENTAL_ID, {
			actualReturnDate: '2026-03-02',
			items: [
				{
					equipmentId: EQUIPMENT_ID,
					units: [{
						equipmentUnitId: UNIT_ID,
						condition: 'bom',
					}],
				},
				{
					equipmentId: EQUIPMENT_ID,
					units: [{
						equipmentUnitId: UNIT_ID_2,
						condition: 'bom',
					}],
				},
			],
		})).rejects.toMatchObject({ statusCode: 400 })
		await expect(service.previewReturn(RENTAL_ID, {
			actualReturnDate: '2026-03-02',
			items: [{
				equipmentId: EQUIPMENT_ID,
				units: [null],
			}],
		})).rejects.toMatchObject({ statusCode: 400 })
		await expect(service.previewReturn(RENTAL_ID, {
			actualReturnDate: '2026-03-02',
			items: [{
				equipmentId: EQUIPMENT_ID,
				units: [{
					equipmentUnitId: UNIT_ID,
					condition: 'outro',
				}],
			}],
		})).rejects.toMatchObject({ statusCode: 400 })
		await expect(service.previewReturn(RENTAL_ID, {
			actualReturnDate: '2026-03-02',
			items: [{
				equipmentId: EQUIPMENT_ID,
				units: [
					{
						equipmentUnitId: UNIT_ID,
						condition: 'bom',
					},
					{
						equipmentUnitId: UNIT_ID,
						condition: 'danificado',
					},
				],
			}],
		})).rejects.toMatchObject({ statusCode: 400 })

		const detailsSpy = jest.spyOn(service, 'returnDetails')
		detailsSpy.mockResolvedValueOnce({
			rental: {
				id: RENTAL_ID,
				status: 'concluida',
				pickupDate: '2026-03-01',
			},
			items: [],
		})
		await expect(service.previewReturn(RENTAL_ID, {
			actualReturnDate: '2026-03-02',
			items: [{
				equipmentId: EQUIPMENT_ID,
				units: [{
					equipmentUnitId: UNIT_ID,
					condition: 'bom',
				}],
			}],
		})).rejects.toMatchObject({ statusCode: 409 })

		detailsSpy.mockResolvedValueOnce({
			rental: {
				id: RENTAL_ID,
				status: 'pendente',
				pickupDate: '2026-03-05',
			},
			items: [],
		})
		await expect(service.previewReturn(RENTAL_ID, {
			actualReturnDate: '2026-03-02',
			items: [{
				equipmentId: EQUIPMENT_ID,
				units: [{
					equipmentUnitId: UNIT_ID,
					condition: 'bom',
				}],
			}],
		})).rejects.toMatchObject({ statusCode: 400 })

		detailsSpy.mockResolvedValueOnce({
			rental: {
				id: RENTAL_ID,
				status: 'pendente',
				pickupDate: '2026-03-01',
			},
			items: [{
				equipmentId: EQUIPMENT_ID_2,
				quantity: 1,
				units: [],
			}],
		})
		await expect(service.previewReturn(RENTAL_ID, {
			actualReturnDate: '2026-03-02',
			items: [{
				equipmentId: EQUIPMENT_ID,
				units: [{
					equipmentUnitId: UNIT_ID,
					condition: 'bom',
				}],
			}],
		})).rejects.toMatchObject({ statusCode: 400 })

		detailsSpy.mockResolvedValueOnce({
			rental: {
				id: RENTAL_ID,
				status: 'pendente',
				pickupDate: '2026-03-01',
			},
			items: [{
				equipmentId: EQUIPMENT_ID,
				quantity: 1,
				units: [{
					id: UNIT_ID,
					status: 'disponivel',
				}],
			}],
		})
		await expect(service.previewReturn(RENTAL_ID, {
			actualReturnDate: '2026-03-02',
			items: [{
				equipmentId: EQUIPMENT_ID,
				units: [{
					equipmentUnitId: UNIT_ID,
					condition: 'bom',
				}],
			}],
		})).rejects.toMatchObject({ statusCode: 400 })

		// completeReturn error branches
		await expect(service.completeReturn('bad', {}, USER_ID)).rejects.toMatchObject({ statusCode: 400 })
		await expect(service.completeReturn(RENTAL_ID, { actualReturnDate: 'bad' }, USER_ID))
			.rejects.toMatchObject({ statusCode: 400 })

		const validReturnPayload = {
			actualReturnDate: '2026-03-02',
			items: [{
				equipmentId: EQUIPMENT_ID,
				units: [{
					equipmentUnitId: UNIT_ID,
					condition: 'danificado',
				}],
			}],
		}

		// Not found
		transactionWith({ query: jest.fn().mockResolvedValueOnce([{ id: EMPLOYEE_ID }]).mockResolvedValueOnce([]) })
		await expect(service.completeReturn(RENTAL_ID, validReturnPayload, USER_ID))
			.rejects.toMatchObject({ statusCode: 404 })

		// Already returned
		transactionWith({
			query: jest.fn()
				.mockResolvedValueOnce([{ id: EMPLOYEE_ID }])
				.mockResolvedValueOnce([{
					id: RENTAL_ID,
					status: 'concluida',
					pickup_date: '2026-03-01',
				}]),
		})
		await expect(service.completeReturn(RENTAL_ID, validReturnPayload, USER_ID))
			.rejects.toMatchObject({ statusCode: 409 })

		// Return date before pickup date
		transactionWith({
			query: jest.fn()
				.mockResolvedValueOnce([{ id: EMPLOYEE_ID }])
				.mockResolvedValueOnce([{
					id: RENTAL_ID,
					status: 'pendente',
					pickup_date: '2026-03-10',
				}]),
		})
		await expect(service.completeReturn(RENTAL_ID, validReturnPayload, USER_ID))
			.rejects.toMatchObject({ statusCode: 400 })

		// Mismatched equipment list
		transactionWith({
			query: jest.fn()
				.mockResolvedValueOnce([{ id: EMPLOYEE_ID }])
				.mockResolvedValueOnce([{
					id: RENTAL_ID,
					status: 'pendente',
					pickup_date: '2026-03-01',
				}])
				.mockResolvedValueOnce([{
					id: RENTAL_ITEM_ID,
					equipment_id: EQUIPMENT_ID_2,
					quantity: 1,
				}]),
		})
		await expect(service.completeReturn(RENTAL_ID, validReturnPayload, USER_ID))
			.rejects.toMatchObject({ statusCode: 400 })

		// Mismatched units
		transactionWith({
			query: jest.fn()
				.mockResolvedValueOnce([{ id: EMPLOYEE_ID }])
				.mockResolvedValueOnce([{
					id: RENTAL_ID,
					status: 'pendente',
					pickup_date: '2026-03-01',
				}])
				.mockResolvedValueOnce([{
					id: RENTAL_ITEM_ID,
					equipment_id: EQUIPMENT_ID,
					quantity: 1,
				}])
				.mockResolvedValueOnce([{
					id: UNIT_ID_2,
					status: 'locado',
				}]),
		})
		await expect(service.completeReturn(RENTAL_ID, validReturnPayload, USER_ID))
			.rejects.toMatchObject({ statusCode: 400 })

		// Unit status changed concurrently during update
		transactionWith({
			query: jest.fn()
				.mockResolvedValueOnce([{ id: EMPLOYEE_ID }])
				.mockResolvedValueOnce([{
					id: RENTAL_ID,
					status: 'pendente',
					pickup_date: '2026-03-01',
				}])
				.mockResolvedValueOnce([{
					id: RENTAL_ITEM_ID,
					equipment_id: EQUIPMENT_ID,
					quantity: 1,
				}])
				.mockResolvedValueOnce([{
					id: UNIT_ID,
					status: 'locado',
				}])
				.mockResolvedValueOnce([]),
		})
		await expect(service.completeReturn(RENTAL_ID, validReturnPayload, USER_ID))
			.rejects.toMatchObject({ statusCode: 409 })
	})
})
