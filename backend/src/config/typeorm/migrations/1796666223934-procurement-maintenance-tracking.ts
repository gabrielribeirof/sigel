import type { MigrationInterface, QueryRunner } from 'typeorm'

export class ProcurementMaintenanceTracking1796666223934 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`
			ALTER TABLE stock_entries
				ADD COLUMN IF NOT EXISTS supplier_id uuid REFERENCES suppliers(id) ON DELETE RESTRICT,
				ADD COLUMN IF NOT EXISTS warranty_expires_on date
		`)
		await queryRunner.query(`
			UPDATE stock_entries entry
			SET supplier_id = supplier.id
			FROM suppliers supplier
			WHERE entry.supplier_id IS NULL
				AND entry.supplier_name IS NOT NULL
				AND lower(trim(entry.supplier_name)) = lower(trim(supplier.name))
		`)
		await queryRunner.query(`
			ALTER TABLE stock_entries DROP CONSTRAINT IF EXISTS stock_entries_entry_type_check
		`)
		await queryRunner.query(`
			ALTER TABLE stock_entries ADD CONSTRAINT stock_entries_entry_type_check
				CHECK (entry_type IN ('compra', 'envio_manutencao', 'retorno_manutencao'))
		`)
		await queryRunner.query(`
			ALTER TABLE acquisition_request_items
				ADD COLUMN IF NOT EXISTS fulfilled_quantity integer NOT NULL DEFAULT 0
		`)
		await queryRunner.query(`
			DO $$
			BEGIN
				IF NOT EXISTS (
					SELECT 1 FROM pg_constraint
					WHERE conname = 'acquisition_request_items_fulfilled_quantity_check'
				) THEN
					ALTER TABLE acquisition_request_items
						ADD CONSTRAINT acquisition_request_items_fulfilled_quantity_check
						CHECK (fulfilled_quantity >= 0 AND fulfilled_quantity <= quantity);
				END IF;
			END $$;
		`)
		await queryRunner.query(`
			CREATE TABLE IF NOT EXISTS stock_entry_request_items (
				stock_entry_id uuid NOT NULL REFERENCES stock_entries(id) ON DELETE CASCADE,
				request_item_id uuid NOT NULL REFERENCES acquisition_request_items(id) ON DELETE RESTRICT,
				quantity integer NOT NULL CHECK (quantity > 0),
				PRIMARY KEY (stock_entry_id, request_item_id)
			)
		`)
		await queryRunner.query(`
			CREATE INDEX IF NOT EXISTS stock_entries_supplier_registered_idx
				ON stock_entries (supplier_id, registered_at DESC)
		`)
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query('DROP INDEX IF EXISTS stock_entries_supplier_registered_idx')
		await queryRunner.query('DROP TABLE IF EXISTS stock_entry_request_items')
		await queryRunner.query(`
			ALTER TABLE acquisition_request_items
				DROP CONSTRAINT IF EXISTS acquisition_request_items_fulfilled_quantity_check,
				DROP COLUMN IF EXISTS fulfilled_quantity
		`)
		await queryRunner.query('ALTER TABLE stock_entries DROP CONSTRAINT IF EXISTS stock_entries_entry_type_check')
		await queryRunner.query(`
			ALTER TABLE stock_entries ADD CONSTRAINT stock_entries_entry_type_check
				CHECK (entry_type IN ('compra', 'retorno_manutencao'))
		`)
		await queryRunner.query(`
			ALTER TABLE stock_entries
				DROP COLUMN IF EXISTS warranty_expires_on,
				DROP COLUMN IF EXISTS supplier_id
		`)
	}
}
