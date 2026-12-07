import type { MigrationInterface, QueryRunner } from 'typeorm'

export class EquipmentUnitUuidReference1796689000000 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`
			DO $$
			BEGIN
				IF NOT EXISTS (
					SELECT 1
					FROM pg_constraint constraint_row
					JOIN pg_attribute attribute_row
						ON attribute_row.attrelid = constraint_row.conrelid
						AND attribute_row.attnum = constraint_row.conkey[1]
					WHERE constraint_row.conrelid = 'equipment_units'::regclass
						AND constraint_row.contype = 'p'
						AND array_length(constraint_row.conkey, 1) = 1
						AND attribute_row.attname = 'id'
						AND attribute_row.atttypid = 'uuid'::regtype
				) THEN
					RAISE EXCEPTION 'equipment_units.id must be the UUID primary key.';
				END IF;
			END $$;
		`)
		await queryRunner.query(`
			ALTER TABLE equipment_units
				ALTER COLUMN id SET DEFAULT gen_random_uuid()
		`)
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`
			ALTER TABLE equipment_units
				ALTER COLUMN id DROP DEFAULT
		`)
	}
}
