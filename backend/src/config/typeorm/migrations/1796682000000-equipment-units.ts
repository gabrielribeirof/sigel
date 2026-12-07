import type { MigrationInterface, QueryRunner } from 'typeorm'

export class EquipmentUnits1796682000000 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`
			CREATE TABLE equipment_units (
				id uuid PRIMARY KEY,
				equipment_id uuid NOT NULL REFERENCES equipments(id) ON DELETE RESTRICT,
				unit_number integer NOT NULL CHECK (unit_number > 0),
				code varchar NOT NULL UNIQUE,
				status varchar(32) NOT NULL
					CHECK (status IN (
						'novo', 'disponivel', 'locado', 'manutencao',
						'em_manutencao_externa', 'baixado'
					)),
				created_at timestamptz NOT NULL DEFAULT now(),
				UNIQUE (equipment_id, unit_number)
			)
		`)
		await queryRunner.query(`
			INSERT INTO equipment_units (id, equipment_id, unit_number, code, status)
			SELECT gen_random_uuid(), e.id, units.unit_number,
				e.id::text || '-' || units.unit_number::text,
				CASE
					WHEN units.unit_number <= e.available_quantity THEN 'disponivel'
					WHEN units.unit_number <= e.available_quantity + e.rented_quantity THEN 'locado'
					WHEN units.unit_number <= e.available_quantity + e.rented_quantity + e.maintenance_quantity
						THEN 'manutencao'
					WHEN units.unit_number <= e.available_quantity + e.rented_quantity
						+ e.maintenance_quantity + e.in_service_quantity THEN 'em_manutencao_externa'
					ELSE 'baixado'
				END
			FROM equipments e
			CROSS JOIN LATERAL generate_series(
				1,
				e.available_quantity + e.rented_quantity + e.maintenance_quantity
					+ e.in_service_quantity + e.written_off_quantity
			) AS units(unit_number)
		`)
		await queryRunner.query(`
			CREATE INDEX equipment_units_equipment_status_idx
				ON equipment_units (equipment_id, status, unit_number)
		`)
		await queryRunner.query(`
			CREATE TABLE rental_item_units (
				rental_item_id uuid NOT NULL REFERENCES rental_items(id) ON DELETE CASCADE,
				equipment_unit_id uuid NOT NULL REFERENCES equipment_units(id) ON DELETE RESTRICT,
				returned_condition varchar(20)
					CHECK (returned_condition IS NULL OR returned_condition IN ('bom', 'danificado')),
				PRIMARY KEY (rental_item_id, equipment_unit_id)
			)
		`)
		await queryRunner.query(`
			CREATE UNIQUE INDEX rental_item_units_active_unit_idx
				ON rental_item_units (equipment_unit_id)
				WHERE returned_condition IS NULL
		`)
		await queryRunner.query(`
			CREATE TABLE stock_entry_units (
				stock_entry_id uuid NOT NULL REFERENCES stock_entries(id) ON DELETE CASCADE,
				equipment_unit_id uuid NOT NULL REFERENCES equipment_units(id) ON DELETE RESTRICT,
				PRIMARY KEY (stock_entry_id, equipment_unit_id)
			)
		`)
		await queryRunner.query(`
			CREATE INDEX stock_entry_units_unit_idx ON stock_entry_units (equipment_unit_id)
		`)
		await queryRunner.query(`
			DO $$
			DECLARE
				rental_item RECORD;
				unit RECORD;
				assigned_count integer;
			BEGIN
				FOR rental_item IN
					SELECT ri.id, ri.equipment_id, ri.quantity
					FROM rental_items ri
					JOIN rentals r ON r.id = ri.rental_id
					WHERE r.status = 'pendente'
					ORDER BY r.created_at, ri.equipment_id, ri.id
				LOOP
					assigned_count := 0;
					FOR unit IN
						SELECT eu.id
						FROM equipment_units eu
						WHERE eu.equipment_id = rental_item.equipment_id
							AND eu.status = 'locado'
							AND NOT EXISTS (
								SELECT 1
								FROM rental_item_units riu
								WHERE riu.equipment_unit_id = eu.id
							)
						ORDER BY eu.unit_number
						LIMIT rental_item.quantity
						FOR UPDATE
					LOOP
						INSERT INTO rental_item_units (rental_item_id, equipment_unit_id)
						VALUES (rental_item.id, unit.id);
						assigned_count := assigned_count + 1;
					END LOOP;
					IF assigned_count <> rental_item.quantity THEN
						RAISE EXCEPTION
							'Não foi possível vincular todas as unidades da locação %; esperado %, encontrado %.',
							rental_item.id, rental_item.quantity, assigned_count;
					END IF;
				END LOOP;
			END $$;
		`)
		await queryRunner.query(`
			ALTER TABLE rentals
				ADD COLUMN returned_by_employee_id uuid REFERENCES employees(id) ON DELETE SET NULL
		`)
		await queryRunner.query(`
			ALTER TABLE acquisition_requests
				ADD COLUMN requester_employee_id uuid REFERENCES employees(id) ON DELETE SET NULL,
				ADD COLUMN evaluated_by_employee_id uuid REFERENCES employees(id) ON DELETE SET NULL
		`)
		await queryRunner.query(`
			ALTER TABLE stock_entries
				ADD COLUMN responsible_employee_id uuid REFERENCES employees(id) ON DELETE SET NULL
		`)
		await queryRunner.query(`
			UPDATE stock_entries entry
			SET responsible_employee_id = employee.id
			FROM users account
			JOIN employees employee ON employee.id = account.employee_id
			WHERE entry.responsible_id = account.id
				AND entry.responsible_employee_id IS NULL
		`)
		await queryRunner.query(`
			UPDATE acquisition_requests request
			SET requester_employee_id = employee.id
			FROM users account
			JOIN employees employee ON employee.id = account.employee_id
			WHERE request.requester_id = account.id
				AND request.requester_employee_id IS NULL
		`)
		await queryRunner.query(`
			UPDATE acquisition_requests request
			SET evaluated_by_employee_id = employee.id
			FROM users account
			JOIN employees employee ON employee.id = account.employee_id
			WHERE request.evaluated_by = account.id
				AND request.evaluated_by_employee_id IS NULL
		`)
		await queryRunner.query(`
			ALTER TABLE stock_entries DROP CONSTRAINT IF EXISTS stock_entries_entry_type_check
		`)
		await queryRunner.query(`
			ALTER TABLE stock_entries ADD CONSTRAINT stock_entries_entry_type_check
				CHECK (entry_type IN ('compra', 'envio_manutencao', 'retorno_manutencao', 'baixa'))
		`)
		await queryRunner.query(`
			ALTER TABLE equipments
				DROP CONSTRAINT IF EXISTS equipments_inventory_quantities_check,
				DROP CONSTRAINT IF EXISTS equipments_status_check,
				DROP COLUMN status,
				DROP COLUMN available_quantity,
				DROP COLUMN rented_quantity,
				DROP COLUMN maintenance_quantity,
				DROP COLUMN in_service_quantity,
				DROP COLUMN written_off_quantity
		`)
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		const writtenOffEntries = await queryRunner.query(
			'SELECT 1 FROM stock_entries WHERE entry_type = \'baixa\' LIMIT 1',
		)
		if (writtenOffEntries.length) {
			throw new Error('Não é possível reverter a migração enquanto houver baixas registradas.')
		}
		await queryRunner.query(`
			ALTER TABLE equipments
				ADD COLUMN status varchar NOT NULL DEFAULT 'disponivel',
				ADD COLUMN available_quantity integer NOT NULL DEFAULT 0,
				ADD COLUMN rented_quantity integer NOT NULL DEFAULT 0,
				ADD COLUMN maintenance_quantity integer NOT NULL DEFAULT 0,
				ADD COLUMN in_service_quantity integer NOT NULL DEFAULT 0,
				ADD COLUMN written_off_quantity integer NOT NULL DEFAULT 0
		`)
		await queryRunner.query(`
			UPDATE equipments e SET
				available_quantity = inventory.available,
				rented_quantity = inventory.rented,
				maintenance_quantity = inventory.maintenance,
				in_service_quantity = inventory.in_service,
				written_off_quantity = inventory.written_off,
				status = CASE
					WHEN inventory.available > 0 THEN 'disponivel'
					WHEN inventory.rented > 0 THEN 'locado'
					WHEN inventory.maintenance + inventory.in_service > 0 THEN 'manutencao'
					ELSE 'baixado'
				END
			FROM (
				SELECT equipment_id,
					COUNT(*) FILTER (WHERE status IN ('novo', 'disponivel'))::int AS available,
					COUNT(*) FILTER (WHERE status = 'locado')::int AS rented,
					COUNT(*) FILTER (WHERE status = 'manutencao')::int AS maintenance,
					COUNT(*) FILTER (WHERE status = 'em_manutencao_externa')::int AS in_service,
					COUNT(*) FILTER (WHERE status = 'baixado')::int AS written_off
				FROM equipment_units
				GROUP BY equipment_id
			) inventory
			WHERE e.id = inventory.equipment_id
		`)
		await queryRunner.query(`
			ALTER TABLE equipments ADD CONSTRAINT equipments_inventory_quantities_check CHECK (
				available_quantity >= 0 AND rented_quantity >= 0
				AND maintenance_quantity >= 0 AND in_service_quantity >= 0
				AND written_off_quantity >= 0
			)
		`)
		await queryRunner.query('DROP INDEX rental_item_units_active_unit_idx')
		await queryRunner.query('DROP TABLE rental_item_units')
		await queryRunner.query('DROP INDEX equipment_units_equipment_status_idx')
		await queryRunner.query('DROP TABLE equipment_units')
		await queryRunner.query(`
			ALTER TABLE rentals DROP COLUMN returned_by_employee_id
		`)
		await queryRunner.query(`
			ALTER TABLE acquisition_requests
				DROP COLUMN evaluated_by_employee_id,
				DROP COLUMN requester_employee_id
		`)
		await queryRunner.query('DROP INDEX IF EXISTS stock_entry_units_unit_idx')
		await queryRunner.query('DROP TABLE IF EXISTS stock_entry_units')
		await queryRunner.query('ALTER TABLE stock_entries DROP CONSTRAINT stock_entries_entry_type_check')
		await queryRunner.query(`
			ALTER TABLE stock_entries
				ADD CONSTRAINT stock_entries_entry_type_check
				CHECK (entry_type IN ('compra', 'envio_manutencao', 'retorno_manutencao'))
		`)
		await queryRunner.query('ALTER TABLE stock_entries DROP COLUMN responsible_employee_id')
	}
}
