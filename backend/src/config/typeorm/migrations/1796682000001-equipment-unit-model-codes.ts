import type { MigrationInterface, QueryRunner } from 'typeorm'

export class EquipmentUnitModelCodes1796682000001 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query('UPDATE equipment_units SET code = id::text')
		await queryRunner.query(`
			UPDATE equipment_units unit
			SET code = equipment.code || '-' || unit.unit_number::text
			FROM equipments equipment
			WHERE equipment.id = unit.equipment_id
		`)
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query('UPDATE equipment_units SET code = id::text')
		await queryRunner.query(`
			UPDATE equipment_units
			SET code = equipment_id::text || '-' || unit_number::text
		`)
	}
}
