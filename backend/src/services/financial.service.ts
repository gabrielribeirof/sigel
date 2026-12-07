import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import { TypeORMDataSource } from '../config/typeorm/data-source.js'
import { parseDateOnly } from '../shared/dates/date-only.js'
import { AppError } from '../shared/errors/app.error.js'

export type FinancialTitleType = 'pagar' | 'receber'
export type FinancialTitleStatus = 'aberto' | 'quitado'

export type FinancialTitleFilters = {
	type?: FinancialTitleType
	status?: FinancialTitleStatus
	month?: string
	paidOn?: string
}

export type FinancialTitle = {
	id: string
	type: FinancialTitleType
	description: string
	counterparty: string
	installment: number
	dueDate: string
	amount: string
	status: FinancialTitleStatus
	paidOn: string | null
	rentalId: string | null
}

export type PurchaseInstallment = {
	dueDate: string
	amountCents: number
}

type PurchasePayableInput = {
	stockEntryId: string
	description: string
	paymentMode: 'avista' | 'parcelado'
	installments: PurchaseInstallment[]
}

const UUID_PATTERN
	= /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
export const MAX_PURCHASE_AMOUNT_CENTS = 999_999_999_999

function invalid(message: string): never {
	throw new AppError('INVALID_PARAMETERS', message)
}

function assertUuid(value: string, label: string): void {
	if (!UUID_PATTERN.test(value)) invalid(`${label} inválido.`)
}

function parsePaymentDate(value: unknown): string {
	if (typeof value !== 'string') return invalid('Informe uma data de quitação válida.')
	parseDateOnly(value)
	return value
}

function amountInReais(amountCents: number): string {
	const reais = Math.floor(amountCents / 100)
	const cents = String(amountCents % 100).padStart(2, '0')
	return `${reais}.${cents}`
}

export class FinancialService {
	public constructor(
		private readonly dataSource: Pick<DataSource, 'query' | 'transaction'> = TypeORMDataSource,
	) {}

	public async list(filters: FinancialTitleFilters): Promise<FinancialTitle[]> {
		const rows = await this.dataSource.query(
			`WITH titles AS (
				SELECT
					rr.rental_id::text || ':' || rr.installment::text AS id,
					'receber'::varchar AS type,
					'Locação ' || LEFT(r.id::text, 8) AS description,
					c.name AS counterparty,
					rr.installment,
					rr.due_date::text AS "dueDate",
					(rr.amount_cents::numeric / 100)::numeric(12, 2)::text AS amount,
					CASE WHEN rr.paid_on IS NULL THEN 'aberto' ELSE 'quitado' END AS status,
					rr.paid_on::text AS "paidOn",
					rr.paid_on AS paid_on,
					rr.rental_id::text AS "rentalId",
					COALESCE(rr.paid_on, rr.due_date) AS reference_date
				FROM rental_receivables rr
				JOIN rentals r ON r.id = rr.rental_id
				JOIN customers c ON c.id = r.customer_id
				UNION ALL
				SELECT
					ft.id::text AS id,
					'pagar'::varchar AS type,
					ft.description,
					COALESCE(supplier.name, se.supplier_name, 'Fornecedor não informado') AS counterparty,
					ft.installment_number AS installment,
					ft.due_date::text AS "dueDate",
					ft.amount::numeric(12, 2)::text AS amount,
					ft.status,
					ft.paid_on::text AS "paidOn",
					ft.paid_on AS paid_on,
					NULL::text AS "rentalId",
					COALESCE(ft.paid_on, ft.due_date) AS reference_date
				FROM financial_titles ft
				LEFT JOIN stock_entries se ON se.id = ft.stock_entry_id
				LEFT JOIN suppliers supplier ON supplier.id = se.supplier_id
				WHERE ft.title_type = 'pagar'
			)
			SELECT id, type, description, counterparty, installment, "dueDate", amount,
				status, "paidOn", "rentalId"
			FROM titles
			WHERE ($1::varchar IS NULL OR type = $1)
				AND ($2::varchar IS NULL OR status = $2)
				AND ($3::varchar IS NULL OR to_char(reference_date, 'YYYY-MM') = $3)
				AND ($4::date IS NULL OR paid_on = $4::date)
			ORDER BY reference_date, type, installment`,
			[filters.type ?? null, filters.status ?? null, filters.month ?? null, filters.paidOn ?? null],
		)
		return rows as FinancialTitle[]
	}

	public async addPayableSettlementDate(id: string, paidOn: unknown) {
		assertUuid(id, 'Identificador do título')
		const paymentDate = parsePaymentDate(paidOn)
		return this.dataSource.transaction(async (manager) => {
			const rows = await manager.query(
				`SELECT id, status, paid_on::text AS paid_on
				FROM financial_titles
				WHERE id = $1 AND title_type = 'pagar'
				FOR UPDATE`,
				[id],
			) as Array<{
				id: string
				status: FinancialTitleStatus
				paid_on: string | null
			}>
			if (!rows.length) throw new AppError('NOT_FOUND', 'Parcela a pagar não encontrada.')
			if (rows[0].status !== 'quitado') {
				throw new AppError('CONFLICT', 'A parcela precisa estar quitada para informar a data.')
			}
			if (rows[0].paid_on) {
				throw new AppError('CONFLICT', 'A parcela já possui data de quitação.')
			}
			await manager.query(
				`UPDATE financial_titles SET paid_on = $1
				WHERE id = $2 AND title_type = 'pagar' AND status = 'quitado' AND paid_on IS NULL`,
				[paymentDate, id],
			)
			return {
				id,
				status: 'quitado' as const,
				paidOn: paymentDate,
				message: 'Data de quitação registrada com sucesso.',
			}
		})
	}

	public async settleReceivable(rentalId: string, installment: number, paidOn: unknown) {
		assertUuid(rentalId, 'Identificador da locação')
		if (!Number.isSafeInteger(installment) || installment < 1) {
			invalid('Número de parcela inválido.')
		}
		const paymentDate = parsePaymentDate(paidOn)
		return this.dataSource.transaction(async (manager) => {
			const rows = await manager.query(
				`SELECT rental_id, installment, paid_on::text AS paid_on
				FROM rental_receivables
				WHERE rental_id = $1 AND installment = $2
				FOR UPDATE`,
				[rentalId, installment],
			) as Array<{
				rental_id: string
				installment: number
				paid_on: string | null
			}>
			if (!rows.length) throw new AppError('NOT_FOUND', 'Parcela a receber não encontrada.')
			if (rows[0].paid_on) throw new AppError('CONFLICT', 'Esta parcela já foi recebida.')
			await manager.query(
				`UPDATE rental_receivables SET paid_on = $1
				WHERE rental_id = $2 AND installment = $3`,
				[paymentDate, rentalId, installment],
			)
			return {
				rentalId,
				installment,
				status: 'quitado' as const,
				paidOn: paymentDate,
				message: 'Recebimento registrado com sucesso.',
			}
		})
	}

	public async settlePayable(id: string, paidOn: unknown) {
		assertUuid(id, 'Identificador do título')
		const paymentDate = parsePaymentDate(paidOn)
		return this.dataSource.transaction(async (manager) => {
			const rows = await manager.query(
				`SELECT id, status, paid_on::text AS paid_on
				FROM financial_titles
				WHERE id = $1 AND title_type = 'pagar'
				FOR UPDATE`,
				[id],
			) as Array<{
				id: string
				status: FinancialTitleStatus
				paid_on: string | null
			}>
			if (!rows.length) throw new AppError('NOT_FOUND', 'Parcela a pagar não encontrada.')
			if (rows[0].status === 'quitado') {
				throw new AppError('CONFLICT', 'Esta parcela já foi paga.')
			}
			await manager.query(
				`UPDATE financial_titles SET status = 'quitado', paid_on = $1
				WHERE id = $2 AND title_type = 'pagar'`,
				[paymentDate, id],
			)
			return {
				id,
				status: 'quitado' as const,
				paidOn: paymentDate,
				message: 'Pagamento registrado com sucesso.',
			}
		})
	}

	public async createPurchasePayables(
		manager: EntityManager,
		input: PurchasePayableInput,
	): Promise<void> {
		assertUuid(input.stockEntryId, 'Identificador da entrada de estoque')
		if (!input.installments.length) invalid('Informe ao menos uma parcela para a compra.')
		if (input.paymentMode === 'avista' && input.installments.length !== 1) {
			invalid('Compras à vista devem ter uma única parcela.')
		}
		for (const [index, installment] of input.installments.entries()) {
			const dueDate = parsePaymentDate(installment.dueDate)
			if (
				!Number.isSafeInteger(installment.amountCents)
				|| installment.amountCents <= 0
				|| installment.amountCents > MAX_PURCHASE_AMOUNT_CENTS
			) {
				invalid('Informe valores de parcelas válidos.')
			}
			const isCash = input.paymentMode === 'avista'
			await manager.query(
				`INSERT INTO financial_titles (
					id, title_type, description, amount, due_date, status,
					installment_number, paid_on, stock_entry_id
				) VALUES ($1, 'pagar', $2, $3, $4, $5, $6, $7, $8)`,
				[
					randomUUID(),
					input.description,
					amountInReais(installment.amountCents),
					dueDate,
					isCash ? 'quitado' : 'aberto',
					index + 1,
					isCash ? dueDate : null,
					input.stockEntryId,
				],
			)
		}
	}
}
