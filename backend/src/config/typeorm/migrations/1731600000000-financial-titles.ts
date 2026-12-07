import type { MigrationInterface, QueryRunner } from 'typeorm'
import { Permission, allPermissionsMask } from '../../../domain/role/permission.js'

const ADMINISTRATOR_ROLE_ID = '01900000-0000-7000-8000-000000000001'

export class FinancialTitles1731600000000 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`
			ALTER TABLE financial_titles
				ADD COLUMN installment_number integer NOT NULL DEFAULT 1
					CHECK (installment_number > 0),
				ADD COLUMN paid_on date,
				ADD COLUMN stock_entry_id uuid REFERENCES stock_entries(id) ON DELETE RESTRICT
		`)
		await queryRunner.query(`
			UPDATE financial_titles SET paid_on = due_date
			WHERE status = 'quitado' AND paid_on IS NULL
		`)
		await queryRunner.query(`
			CREATE UNIQUE INDEX financial_titles_stock_installment_idx
			ON financial_titles (stock_entry_id, installment_number)
			WHERE stock_entry_id IS NOT NULL
		`)
		await queryRunner.query(`
			CREATE INDEX financial_titles_due_date_idx
			ON financial_titles (title_type, status, due_date)
		`)

		for (const key of ['ReadFinancialTitles', 'SettleReceivables', 'SettlePayables'] as const) {
			const bit = Permission[key]
			await queryRunner.query(
				`INSERT INTO permissions (key, bit) VALUES ($1, $2)
				ON CONFLICT (key) DO UPDATE SET bit = EXCLUDED.bit`,
				[key, bit.toString()],
			)
		}
		await queryRunner.query(
			'UPDATE roles SET permissions_mask = $1, updated_at = $2 WHERE id = $3',
			[allPermissionsMask().toString(), new Date(), ADMINISTRATOR_ROLE_ID],
		)
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		const addedPermissions = (
			Permission.ReadFinancialTitles.value
			| Permission.SettleReceivables.value
			| Permission.SettlePayables.value
		).toString()
		await queryRunner.query(
			`UPDATE roles
			SET permissions_mask = ((permissions_mask::numeric)::bigint & ~$1::bigint)::numeric`,
			[addedPermissions],
		)
		await queryRunner.query(`
			DELETE FROM permissions
			WHERE key IN ('ReadFinancialTitles', 'SettleReceivables', 'SettlePayables')
		`)
		await queryRunner.query('DROP INDEX financial_titles_due_date_idx')
		await queryRunner.query('DROP INDEX financial_titles_stock_installment_idx')
		await queryRunner.query(`
			ALTER TABLE financial_titles
				DROP COLUMN stock_entry_id,
				DROP COLUMN paid_on,
				DROP COLUMN installment_number
		`)
	}
}
