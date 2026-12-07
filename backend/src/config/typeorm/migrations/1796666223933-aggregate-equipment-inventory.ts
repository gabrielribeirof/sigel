import type { MigrationInterface, QueryRunner } from 'typeorm'

export class AggregateEquipmentInventory1796666223933 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`
			ALTER TABLE equipments
				ADD COLUMN IF NOT EXISTS available_quantity integer NOT NULL DEFAULT 0,
				ADD COLUMN IF NOT EXISTS rented_quantity integer NOT NULL DEFAULT 0,
				ADD COLUMN IF NOT EXISTS maintenance_quantity integer NOT NULL DEFAULT 0,
				ADD COLUMN IF NOT EXISTS in_service_quantity integer NOT NULL DEFAULT 0,
				ADD COLUMN IF NOT EXISTS written_off_quantity integer NOT NULL DEFAULT 0
		`)
		await queryRunner.query(`
			UPDATE equipments
			SET available_quantity = CASE WHEN status = 'disponivel' THEN 1 ELSE 0 END,
				rented_quantity = CASE WHEN status = 'locado' THEN 1 ELSE 0 END,
				maintenance_quantity = CASE WHEN status = 'manutencao' THEN 1 ELSE 0 END,
				written_off_quantity = CASE WHEN status = 'baixado' THEN 1 ELSE 0 END
			WHERE available_quantity = 0 AND rented_quantity = 0
				AND maintenance_quantity = 0 AND in_service_quantity = 0
				AND written_off_quantity = 0
		`)
		await queryRunner.query(`
			ALTER TABLE rental_items
				ADD COLUMN IF NOT EXISTS quantity integer NOT NULL DEFAULT 1,
				ADD COLUMN IF NOT EXISTS returned_good_quantity integer NOT NULL DEFAULT 0,
				ADD COLUMN IF NOT EXISTS returned_damaged_quantity integer NOT NULL DEFAULT 0
		`)
		await queryRunner.query(`
			UPDATE rental_items
			SET returned_good_quantity = CASE WHEN condition_on_return = 'bom' THEN 1 ELSE 0 END,
				returned_damaged_quantity = CASE WHEN condition_on_return = 'danificado' THEN 1 ELSE 0 END
			WHERE condition_on_return IS NOT NULL
				AND returned_good_quantity = 0 AND returned_damaged_quantity = 0
		`)
		await queryRunner.query(`
			DO $$
			BEGIN
				IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'equipments_inventory_quantities_check') THEN
					ALTER TABLE equipments ADD CONSTRAINT equipments_inventory_quantities_check CHECK (
						available_quantity >= 0 AND rented_quantity >= 0
						AND maintenance_quantity >= 0 AND in_service_quantity >= 0
						AND written_off_quantity >= 0
					);
				END IF;
				IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rental_items_quantities_check') THEN
					ALTER TABLE rental_items ADD CONSTRAINT rental_items_quantities_check CHECK (
						quantity > 0 AND returned_good_quantity >= 0
						AND returned_damaged_quantity >= 0
						AND returned_good_quantity + returned_damaged_quantity <= quantity
					);
				END IF;
			END $$;
		`)
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query('ALTER TABLE rental_items DROP CONSTRAINT IF EXISTS rental_items_quantities_check')
		await queryRunner.query(`
			ALTER TABLE rental_items
				DROP COLUMN IF EXISTS returned_damaged_quantity,
				DROP COLUMN IF EXISTS returned_good_quantity,
				DROP COLUMN IF EXISTS quantity
		`)
		await queryRunner.query(
			'ALTER TABLE equipments DROP CONSTRAINT IF EXISTS equipments_inventory_quantities_check',
		)
		await queryRunner.query(`
			ALTER TABLE equipments
				DROP COLUMN IF EXISTS written_off_quantity,
				DROP COLUMN IF EXISTS in_service_quantity,
				DROP COLUMN IF EXISTS maintenance_quantity,
				DROP COLUMN IF EXISTS rented_quantity,
				DROP COLUMN IF EXISTS available_quantity
		`)
	}
}
