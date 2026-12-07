import { MigrationInterface, QueryRunner } from 'typeorm'
import { Permission, allPermissionsMask } from '../../../domain/role/permission.js'

const ADMINISTRATOR_ROLE_ID = '01900000-0000-7000-8000-000000000001'

export class CreateRentalsAndReturns1731200000000 implements MigrationInterface {
	public async up(q: QueryRunner): Promise<void> {
		const [legacy] = await q.query('SELECT 1 FROM migrations WHERE name = \'CreateRentals1730900000000\'')
		if (legacy) await this.adaptLegacyRentals(q)
		await q.query(`
			CREATE TABLE IF NOT EXISTS rentals (
				id uuid PRIMARY KEY,
				customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
				employee_id uuid REFERENCES employees(id) ON DELETE SET NULL,
				created_by_user_id uuid,
				pickup_date date NOT NULL,
				expected_return_date date,
				actual_return_date date,
				status varchar(20) NOT NULL DEFAULT 'pendente',
				created_at timestamptz NOT NULL
			)
		`)
		await q.query(`
			ALTER TABLE rentals
			ADD COLUMN IF NOT EXISTS expected_return_date date,
			ADD COLUMN IF NOT EXISTS actual_return_date date,
			ADD COLUMN IF NOT EXISTS status varchar(20) NOT NULL DEFAULT 'pendente',
			ADD COLUMN IF NOT EXISTS created_by_user_id uuid
		`)
		await q.query(`
			DO $$
			BEGIN
				IF EXISTS (
					SELECT 1 FROM information_schema.columns
					WHERE table_name = 'rentals' AND column_name = 'return_date'
				) THEN
					EXECUTE 'UPDATE rentals SET expected_return_date = return_date WHERE expected_return_date IS NULL';
				END IF;
			END $$;
		`)
		await q.query(`
			UPDATE rentals r
			SET created_by_user_id = COALESCE(e.user_id, '01900000-0000-7000-8000-000000000002'::uuid)
			FROM employees e
			WHERE r.employee_id = e.id AND r.created_by_user_id IS NULL
		`)
		await q.query(`
			UPDATE rentals
			SET created_by_user_id = '01900000-0000-7000-8000-000000000002'
			WHERE created_by_user_id IS NULL
		`)
		await q.query('ALTER TABLE rentals ALTER COLUMN expected_return_date SET NOT NULL')
		await q.query('ALTER TABLE rentals ALTER COLUMN created_by_user_id SET NOT NULL')
		await q.query(`
			DO $$
			BEGIN
				IF EXISTS (
					SELECT 1 FROM information_schema.columns
					WHERE table_name = 'rentals' AND column_name = 'return_date'
				) THEN
					ALTER TABLE rentals ALTER COLUMN return_date DROP NOT NULL;
				END IF;
			END $$;
		`)
		await q.query(`
			DO $$
			BEGIN
				IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rentals_created_by_user_id_fk') THEN
					ALTER TABLE rentals ADD CONSTRAINT rentals_created_by_user_id_fk
					FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT;
				END IF;
				IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rentals_expected_return_check') THEN
					ALTER TABLE rentals
						ADD CONSTRAINT rentals_expected_return_check
						CHECK (expected_return_date >= pickup_date);
				END IF;
				IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rentals_status_check') THEN
					ALTER TABLE rentals ADD CONSTRAINT rentals_status_check CHECK (status IN ('pendente','concluida'));
				END IF;
			END $$;
		`)
		await q.query(`
			CREATE TABLE IF NOT EXISTS rental_items (
				id uuid PRIMARY KEY,
				rental_id uuid NOT NULL REFERENCES rentals(id) ON DELETE CASCADE,
				equipment_id uuid NOT NULL REFERENCES equipments(id) ON DELETE RESTRICT,
				condition_on_return varchar(20),
				UNIQUE (rental_id, equipment_id)
			)
		`)
		await q.query(`
			ALTER TABLE rental_items
			ADD COLUMN IF NOT EXISTS id uuid,
			ADD COLUMN IF NOT EXISTS condition_on_return varchar(20)
		`)
		await q.query('UPDATE rental_items SET id = gen_random_uuid() WHERE id IS NULL')
		await q.query('ALTER TABLE rental_items ALTER COLUMN id SET NOT NULL')
		await q.query('CREATE UNIQUE INDEX IF NOT EXISTS rental_items_id_unique ON rental_items(id)')
		await q.query(`
			DO $$
			BEGIN
				IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rental_items_condition_check') THEN
					ALTER TABLE rental_items ADD CONSTRAINT rental_items_condition_check
					CHECK (condition_on_return IS NULL OR condition_on_return IN ('bom','danificado'));
				END IF;
			END $$;
		`)
		for (const [key, bit] of Object.entries(Permission)) {
			await q.query(
				`INSERT INTO permissions (key, bit) VALUES ($1, $2)
				ON CONFLICT (key) DO UPDATE SET bit = EXCLUDED.bit`,
				[key, bit.toString()],
			)
		}
		await q.query(
			'UPDATE roles SET permissions_mask = $1, updated_at = $2 WHERE id = $3',
			[allPermissionsMask().toString(), new Date(), ADMINISTRATOR_ROLE_ID],
		)
		const now = new Date()
		await q.query(
			`INSERT INTO roles (id, name, permissions_mask, created_at, updated_at)
			 VALUES ($1, 'Funcionário', $2, $3, $3)
			 ON CONFLICT (name) DO NOTHING`,
			['01900000-0000-7000-8000-000000000020',
				(Permission.RegisterRentals.value | Permission.RegisterReturns.value).toString(), now],
		)
		await q.query(
			`INSERT INTO employees (
				id, registration, name, sector, admission_date, termination_date,
				user_id, created_at, updated_at
			)
			 VALUES ('01900000-0000-7000-8000-000000000027', 'DEMO-001', 'Funcionário Demonstração',
				'service', CURRENT_DATE, NULL, NULL, $1, $1)
			 ON CONFLICT (registration) DO NOTHING`,
			[now],
		)
		let userConflictClause = 'DO NOTHING'
		if (!legacy) {
			userConflictClause = `DO UPDATE SET
				password_hash = EXCLUDED.password_hash,
				role_id = EXCLUDED.role_id,
				employee_id = EXCLUDED.employee_id,
				active = true,
				updated_at = EXCLUDED.updated_at`
		}
		await q.query(
			`INSERT INTO users (id, email, password_hash, role_id, employee_id, active, created_at, updated_at)
			 SELECT '01900000-0000-7000-8000-000000000026', 'funcionario@eventpro.com.br',
				'$argon2id$v=19$m=19456,t=2,p=1$70usSoxR3kiJKjTN0tjFqQ$+cPn3tzhZROp5fjW9tr9W1oY3hfMFydb8dAFqp723xg',
				r.id, e.id, true, $1, $1
			 FROM roles r CROSS JOIN employees e
			 WHERE r.name = 'Funcionário' AND e.registration = 'DEMO-001'
			 ON CONFLICT (email) ${userConflictClause}`,
			[now],
		)
		await q.query(
			`UPDATE employees
				SET user_id = (SELECT id FROM users WHERE email = 'funcionario@eventpro.com.br'),
				updated_at = $1 WHERE registration = 'DEMO-001'
				AND EXISTS (
					SELECT 1 FROM users u
					WHERE u.email = 'funcionario@eventpro.com.br'
						AND u.employee_id = employees.id
				)
				AND employees.user_id IS NULL`,
			[now],
		)
		await q.query(
			`INSERT INTO customers (
				id, type, name, document, email, phone, address, created_at, updated_at
			)
			 VALUES (
				$1, 'PF', 'Cliente Demonstração', '00000000000',
				'cliente.demo@eventpro.com.br', NULL, NULL, $2, $2
			 )
			 ON CONFLICT (document) DO NOTHING`,
			['01900000-0000-7000-8000-000000000021', now],
		)
		await q.query(
			`INSERT INTO categories (id, name, description)
			 VALUES ('01900000-0000-7000-8000-000000000022', 'Som', 'Equipamentos de áudio')
			 ON CONFLICT (name) DO NOTHING`,
		)
		await q.query(
			`INSERT INTO equipments (id, code, name, category_id, daily_rate, status, storage_instructions)
			 SELECT v.id, v.code, v.name, c.id, v.daily_rate, 'disponivel', NULL
			 FROM (VALUES
				('01900000-0000-7000-8000-000000000023'::uuid, 'DEMO-SOM-001', 'Caixa de som', 80.00::numeric),
				('01900000-0000-7000-8000-000000000024'::uuid, 'DEMO-SOM-002', 'Caixa de som', 80.00::numeric),
				('01900000-0000-7000-8000-000000000025'::uuid, 'DEMO-MIC-001', 'Microfone', 30.00::numeric)
			 ) AS v(id, code, name, daily_rate)
			 CROSS JOIN categories c WHERE c.name = 'Som'
			 ON CONFLICT (code) DO NOTHING`,
		)

		if (legacy) return
		const employeeBits = (Permission.RegisterRentals.value | Permission.RegisterReturns.value).toString()
		await q.query(`
			UPDATE roles
			SET permissions_mask = (permissions_mask::numeric::bigint | $1::bigint)::numeric,
				updated_at = $2
			WHERE EXISTS (
				SELECT 1 FROM users u
				JOIN employees e ON e.id = u.employee_id
				WHERE u.role_id = roles.id
			)
		`, [employeeBits, new Date()])
	}

	private async adaptLegacyRentals(q: QueryRunner): Promise<void> {
		await q.query(`
			ALTER TABLE rentals
				ADD COLUMN pickup_date date,
				ADD COLUMN created_by_user_id uuid,
				ADD COLUMN employee_id uuid REFERENCES employees(id) ON DELETE SET NULL;
			UPDATE rentals SET pickup_date = withdrawal_date, created_by_user_id = responsible_user_id,
				employee_id = responsible_employee_id;
			ALTER TABLE rentals ALTER COLUMN pickup_date SET NOT NULL;
			ALTER TABLE rental_items ADD COLUMN condition_on_return varchar(20);
			UPDATE rental_items SET condition_on_return =
				CASE return_condition WHEN 'avariado' THEN 'danificado' ELSE return_condition END
				WHERE return_condition IS NOT NULL;
		`)
		const aliases = [
			['pickup_date', 'withdrawal_date'],
			['created_by_user_id', 'responsible_user_id'],
			['employee_id', 'responsible_employee_id'],
		]
		const synchronize = aliases.map(([current, previous]) => `
			IF TG_OP = 'INSERT' THEN
				NEW.${current} := COALESCE(NEW.${current}, NEW.${previous});
				NEW.${previous} := COALESCE(NEW.${previous}, NEW.${current});
			ELSIF NEW.${current} IS DISTINCT FROM OLD.${current}
				AND NEW.${previous} IS NOT DISTINCT FROM OLD.${previous} THEN
				NEW.${previous} := NEW.${current};
			ELSIF NEW.${previous} IS DISTINCT FROM OLD.${previous}
				AND NEW.${current} IS NOT DISTINCT FROM OLD.${current} THEN
				NEW.${current} := NEW.${previous};
			END IF;
			IF NEW.${current} IS DISTINCT FROM NEW.${previous} THEN
				RAISE EXCEPTION 'Valores divergentes para ${current} e ${previous}.';
			END IF;
		`).join('\n')
		await q.query(`
			CREATE FUNCTION sigel_sync_rental_columns() RETURNS trigger LANGUAGE plpgsql AS $$
			BEGIN
				${synchronize}
				IF TG_OP = 'UPDATE' THEN NEW.updated_at := now(); END IF;
				RETURN NEW;
			END $$;
			CREATE TRIGGER sigel_sync_rental_columns BEFORE INSERT OR UPDATE ON rentals
				FOR EACH ROW EXECUTE FUNCTION sigel_sync_rental_columns();
			CREATE FUNCTION sigel_sync_item_condition() RETURNS trigger LANGUAGE plpgsql AS $$
			BEGIN
				IF TG_OP = 'INSERT' THEN
					IF NEW.condition_on_return IS NULL THEN
						NEW.condition_on_return := CASE NEW.return_condition
							WHEN 'avariado' THEN 'danificado' ELSE NEW.return_condition END;
					ELSIF NEW.return_condition IS NULL THEN
						NEW.return_condition := CASE NEW.condition_on_return
							WHEN 'danificado' THEN 'avariado' ELSE NEW.condition_on_return END;
					END IF;
				ELSIF NEW.condition_on_return IS DISTINCT FROM OLD.condition_on_return
					AND NEW.return_condition IS NOT DISTINCT FROM OLD.return_condition THEN
					NEW.return_condition := CASE NEW.condition_on_return
						WHEN 'danificado' THEN 'avariado' ELSE NEW.condition_on_return END;
				ELSIF NEW.return_condition IS DISTINCT FROM OLD.return_condition
					AND NEW.condition_on_return IS NOT DISTINCT FROM OLD.condition_on_return THEN
					NEW.condition_on_return := CASE NEW.return_condition
						WHEN 'avariado' THEN 'danificado' ELSE NEW.return_condition END;
				END IF;
				IF NEW.condition_on_return IS DISTINCT FROM
					(CASE NEW.return_condition WHEN 'avariado' THEN 'danificado' ELSE NEW.return_condition END) THEN
					RAISE EXCEPTION 'Estados de vistoria divergentes.';
				END IF;
				IF NEW.condition_on_return IS NOT NULL AND NEW.returned_at IS NULL THEN
					NEW.returned_at := now();
				END IF;
				RETURN NEW;
			END $$;
			CREATE TRIGGER sigel_sync_item_condition BEFORE INSERT OR UPDATE ON rental_items
				FOR EACH ROW EXECUTE FUNCTION sigel_sync_item_condition();
		`)
	}

	public async down(q: QueryRunner): Promise<void> {
		const [legacy] = await q.query('SELECT 1 FROM migrations WHERE name = \'CreateRentals1730900000000\'')
		if (legacy) throw new Error('A reversão desta migração removeria contratos anteriores do projeto.')
		await q.query('DROP TABLE IF EXISTS rental_items')
		await q.query('DROP TABLE IF EXISTS rentals')
		await q.query('UPDATE roles SET permissions_mask = ((permissions_mask::numeric)::bigint & ~768)::numeric')
		await q.query('DELETE FROM permissions WHERE key IN (\'RegisterRentals\',\'RegisterReturns\')')
	}
}
