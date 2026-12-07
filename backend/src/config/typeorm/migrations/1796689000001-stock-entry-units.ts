import type { MigrationInterface, QueryRunner } from 'typeorm'

export class StockEntryUnits1796689000001 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`
			CREATE TABLE IF NOT EXISTS stock_entry_units (
				stock_entry_id uuid NOT NULL REFERENCES stock_entries(id) ON DELETE CASCADE,
				equipment_unit_id uuid NOT NULL REFERENCES equipment_units(id) ON DELETE RESTRICT,
				PRIMARY KEY (stock_entry_id, equipment_unit_id)
			)
		`)
		await queryRunner.query(`
			CREATE INDEX IF NOT EXISTS stock_entry_units_unit_idx
				ON stock_entry_units (equipment_unit_id)
		`)
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query('DROP INDEX IF EXISTS stock_entry_units_unit_idx')
		await queryRunner.query('DROP TABLE IF EXISTS stock_entry_units')
	}
}
