-- Atualização incremental do SIGEL para RF19 e RF_F4.
-- Recomendado: iniciar o backend e deixar o TypeORM executar
-- 1731200000000-create-rentals-and-returns.ts.
-- Este script manual também contempla bancos que já possuem a migration antiga 1731100000000.

BEGIN;

SET LOCAL search_path = public, pg_catalog;

SELECT pg_advisory_xact_lock(hashtext('sigel_schema_integrado'));

CREATE TABLE IF NOT EXISTS migrations (id serial PRIMARY KEY, "timestamp" bigint NOT NULL, name varchar NOT NULL);

LOCK TABLE migrations IN EXCLUSIVE MODE;

DO $sigel$
BEGIN
    IF EXISTS (SELECT 1 FROM migrations WHERE name = 'CreateIdentityAndAccess1730500000000') THEN RETURN; END IF;

    CREATE TABLE roles (
      id uuid PRIMARY KEY,
      name varchar(120) NOT NULL UNIQUE,
      permissions_mask numeric(39, 0) NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL
    );

    CREATE TABLE permissions (
      key varchar(120) PRIMARY KEY,
      bit numeric(39, 0) NOT NULL UNIQUE
    );

    CREATE TABLE employees (
      id uuid PRIMARY KEY,
      registration varchar(80) NOT NULL UNIQUE,
      name varchar(200) NOT NULL,
      sector varchar(40) NOT NULL,
      admission_date date NOT NULL,
      termination_date date,
      user_id uuid UNIQUE,
      created_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL
    );

    CREATE TABLE users (
      id uuid PRIMARY KEY,
      email varchar(255) NOT NULL UNIQUE,
      password_hash varchar(255) NOT NULL,
      role_id uuid NOT NULL REFERENCES roles(id),
      employee_id uuid UNIQUE,
      active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL
    );

    ALTER TABLE employees
    ADD CONSTRAINT employees_user_id_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL;

    ALTER TABLE users
    ADD CONSTRAINT users_employee_id_fk FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE SET NULL;

    INSERT INTO permissions (key, bit) VALUES ('ManageUsers', '1');

    INSERT INTO permissions (key, bit) VALUES ('ManageEmployees', '2');

    INSERT INTO permissions (key, bit) VALUES ('ManageRoles', '4');

    INSERT INTO permissions (key, bit) VALUES ('ManageCategories', '8');

    INSERT INTO permissions (key, bit) VALUES ('ManageEquipments', '16');

    INSERT INTO permissions (key, bit) VALUES ('ManagePromotions', '32');

    INSERT INTO permissions (key, bit) VALUES ('ManageCustomers', '64');

    INSERT INTO permissions (key, bit) VALUES ('ManageSuppliers', '128');

    INSERT INTO permissions (key, bit) VALUES ('RegisterRentals', '256');

    INSERT INTO permissions (key, bit) VALUES ('RegisterReturns', '512');

    INSERT INTO roles (id, name, permissions_mask, created_at, updated_at) VALUES ('01900000-0000-7000-8000-000000000001', 'Administrador', '1023', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

    INSERT INTO users (
      id,
      email,
      password_hash,
      role_id,
      employee_id,
      active,
      created_at,
      updated_at
    ) VALUES ('01900000-0000-7000-8000-000000000002', 'admin@eventpro.com.br', '$argon2id$v=19$m=19456,t=2,p=1$VG9Su+kj8NLiWaxSPV/0Iw$1rnaYhrI/HHgQvtKJ4s7NOnFg4CvIAfaKobQ9jlqdnY', '01900000-0000-7000-8000-000000000001', NULL, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

    INSERT INTO migrations ("timestamp", name) VALUES (1730500000000, 'CreateIdentityAndAccess1730500000000');
END;
$sigel$;

DO $sigel$
BEGIN
    IF EXISTS (SELECT 1 FROM migrations WHERE name = 'CreateAuthTokens1730600000000') THEN RETURN; END IF;

    CREATE TABLE auth_tokens (
      id uuid PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type varchar(20) NOT NULL CHECK (type IN ('access', 'refresh')),
      token_hash varchar(128) NOT NULL UNIQUE,
      expires_at timestamptz NOT NULL,
      revoked_at timestamptz,
      created_at timestamptz NOT NULL
    );

    CREATE INDEX auth_tokens_user_active_idx ON auth_tokens (user_id, revoked_at);

    INSERT INTO migrations ("timestamp", name) VALUES (1730600000000, 'CreateAuthTokens1730600000000');
END;
$sigel$;

DO $sigel$
BEGIN
    IF EXISTS (SELECT 1 FROM migrations WHERE name = 'CreateCatalog1730700000000') THEN RETURN; END IF;

    IF EXISTS (SELECT 1 FROM migrations WHERE name = 'CreateCatalog1730800000000') THEN
        IF to_regclass('categories') IS NULL OR to_regclass('equipments') IS NULL OR to_regclass('promotions') IS NULL OR to_regclass('promotion_equipments') IS NULL THEN
            RAISE EXCEPTION 'Catálogo preexistente incompleto.';
        END IF;
    ELSE

    CREATE TABLE categories (
    	id uuid PRIMARY KEY,
    	name varchar NOT NULL UNIQUE,
    	description text
    );

    CREATE TABLE equipments (
    	id uuid PRIMARY KEY,
    	code varchar NOT NULL UNIQUE,
    	name varchar NOT NULL,
    	category_id uuid NOT NULL REFERENCES categories(id),
    	daily_rate numeric(12, 2) NOT NULL CHECK(daily_rate >= 0),
    	status varchar NOT NULL DEFAULT 'disponivel'
    		CHECK(status IN ('disponivel', 'locado', 'manutencao', 'baixado')),
    	storage_instructions text
    );

    CREATE TABLE promotions (
    	id uuid PRIMARY KEY,
    	name varchar NOT NULL,
    	start_date date NOT NULL,
    	end_date date NOT NULL,
    	discount_percent numeric(5, 2) NOT NULL
    		CHECK(discount_percent >= 0 AND discount_percent <= 100),
    	rental_target integer NOT NULL CHECK(rental_target > 0),
    	rental_count integer NOT NULL DEFAULT 0,
    	CHECK(end_date >= start_date)
    );

    CREATE TABLE promotion_equipments (
    	promotion_id uuid NOT NULL REFERENCES promotions(id) ON DELETE CASCADE,
    	equipment_id uuid NOT NULL REFERENCES equipments(id) ON DELETE RESTRICT,
    	PRIMARY KEY(promotion_id, equipment_id)
    );

    END IF;

    INSERT INTO migrations ("timestamp", name) VALUES (1730700000000, 'CreateCatalog1730700000000');
END;
$sigel$;

DO $sigel$
BEGIN
    IF EXISTS (SELECT 1 FROM migrations WHERE name = 'AddCatalogPermissions1730800000000') THEN RETURN; END IF;

    DELETE FROM permissions WHERE (key = 'ManageUsers' AND bit <> '1') OR (bit = '1' AND key <> 'ManageUsers');

    INSERT INTO permissions (key, bit) VALUES ('ManageUsers', '1') ON CONFLICT (key) DO NOTHING;

    DELETE FROM permissions WHERE (key = 'ManageEmployees' AND bit <> '2') OR (bit = '2' AND key <> 'ManageEmployees');

    INSERT INTO permissions (key, bit) VALUES ('ManageEmployees', '2') ON CONFLICT (key) DO NOTHING;

    DELETE FROM permissions WHERE (key = 'ManageRoles' AND bit <> '4') OR (bit = '4' AND key <> 'ManageRoles');

    INSERT INTO permissions (key, bit) VALUES ('ManageRoles', '4') ON CONFLICT (key) DO NOTHING;

    DELETE FROM permissions WHERE (key = 'ManageCategories' AND bit <> '8') OR (bit = '8' AND key <> 'ManageCategories');

    INSERT INTO permissions (key, bit) VALUES ('ManageCategories', '8') ON CONFLICT (key) DO NOTHING;

    DELETE FROM permissions WHERE (key = 'ManageEquipments' AND bit <> '16') OR (bit = '16' AND key <> 'ManageEquipments');

    INSERT INTO permissions (key, bit) VALUES ('ManageEquipments', '16') ON CONFLICT (key) DO NOTHING;

    DELETE FROM permissions WHERE (key = 'ManagePromotions' AND bit <> '32') OR (bit = '32' AND key <> 'ManagePromotions');

    INSERT INTO permissions (key, bit) VALUES ('ManagePromotions', '32') ON CONFLICT (key) DO NOTHING;

    DELETE FROM permissions WHERE (key = 'ManageCustomers' AND bit <> '64') OR (bit = '64' AND key <> 'ManageCustomers');

    INSERT INTO permissions (key, bit) VALUES ('ManageCustomers', '64') ON CONFLICT (key) DO NOTHING;

    DELETE FROM permissions WHERE (key = 'ManageSuppliers' AND bit <> '128') OR (bit = '128' AND key <> 'ManageSuppliers');

    INSERT INTO permissions (key, bit) VALUES ('ManageSuppliers', '128') ON CONFLICT (key) DO NOTHING;

    DELETE FROM permissions WHERE (key = 'RegisterRentals' AND bit <> '256') OR (bit = '256' AND key <> 'RegisterRentals');

    INSERT INTO permissions (key, bit) VALUES ('RegisterRentals', '256') ON CONFLICT (key) DO NOTHING;

    DELETE FROM permissions WHERE (key = 'RegisterReturns' AND bit <> '512') OR (bit = '512' AND key <> 'RegisterReturns');

    INSERT INTO permissions (key, bit) VALUES ('RegisterReturns', '512') ON CONFLICT (key) DO NOTHING;

    UPDATE roles SET permissions_mask = '1023', updated_at = CURRENT_TIMESTAMP WHERE id = '01900000-0000-7000-8000-000000000001';

    INSERT INTO migrations ("timestamp", name) VALUES (1730800000000, 'AddCatalogPermissions1730800000000');
END;
$sigel$;

DO $sigel$
BEGIN
    IF EXISTS (SELECT 1 FROM migrations WHERE name = 'CreateCustomersSuppliers1730900000000') THEN RETURN; END IF;

    CREATE TABLE IF NOT EXISTS customers (
    	id uuid PRIMARY KEY,
    	type varchar(2) NOT NULL CHECK (type IN ('PF', 'PJ')),
    	name varchar(200) NOT NULL,
    	document varchar(14) NOT NULL UNIQUE,
    	email varchar(255),
    	phone varchar(20),
    	address varchar(400),
    	created_at timestamptz NOT NULL,
    	updated_at timestamptz NOT NULL,
    	CONSTRAINT customers_document_type CHECK (
    		(type = 'PF' AND length(document) = 11) OR (type = 'PJ' AND length(document) = 14)
    	)
    );

    CREATE TABLE IF NOT EXISTS suppliers (
    	id uuid PRIMARY KEY,
    	name varchar(200) NOT NULL,
    	document varchar(14) NOT NULL UNIQUE CHECK (length(document) = 14),
    	email varchar(255),
    	phone varchar(20),
    	address varchar(400),
    	created_at timestamptz NOT NULL,
    	updated_at timestamptz NOT NULL
    );

    INSERT INTO migrations ("timestamp", name) VALUES (1730900000000, 'CreateCustomersSuppliers1730900000000');
END;
$sigel$;

DO $sigel$
BEGIN
    IF EXISTS (SELECT 1 FROM migrations WHERE name = 'AddPartyPermissions1731000000000') THEN RETURN; END IF;

    DELETE FROM permissions WHERE (key = 'ManageUsers' AND bit <> '1') OR (bit = '1' AND key <> 'ManageUsers');

    INSERT INTO permissions (key, bit) VALUES ('ManageUsers', '1') ON CONFLICT (key) DO NOTHING;

    DELETE FROM permissions WHERE (key = 'ManageEmployees' AND bit <> '2') OR (bit = '2' AND key <> 'ManageEmployees');

    INSERT INTO permissions (key, bit) VALUES ('ManageEmployees', '2') ON CONFLICT (key) DO NOTHING;

    DELETE FROM permissions WHERE (key = 'ManageRoles' AND bit <> '4') OR (bit = '4' AND key <> 'ManageRoles');

    INSERT INTO permissions (key, bit) VALUES ('ManageRoles', '4') ON CONFLICT (key) DO NOTHING;

    DELETE FROM permissions WHERE (key = 'ManageCategories' AND bit <> '8') OR (bit = '8' AND key <> 'ManageCategories');

    INSERT INTO permissions (key, bit) VALUES ('ManageCategories', '8') ON CONFLICT (key) DO NOTHING;

    DELETE FROM permissions WHERE (key = 'ManageEquipments' AND bit <> '16') OR (bit = '16' AND key <> 'ManageEquipments');

    INSERT INTO permissions (key, bit) VALUES ('ManageEquipments', '16') ON CONFLICT (key) DO NOTHING;

    DELETE FROM permissions WHERE (key = 'ManagePromotions' AND bit <> '32') OR (bit = '32' AND key <> 'ManagePromotions');

    INSERT INTO permissions (key, bit) VALUES ('ManagePromotions', '32') ON CONFLICT (key) DO NOTHING;

    DELETE FROM permissions WHERE (key = 'ManageCustomers' AND bit <> '64') OR (bit = '64' AND key <> 'ManageCustomers');

    INSERT INTO permissions (key, bit) VALUES ('ManageCustomers', '64') ON CONFLICT (key) DO NOTHING;

    DELETE FROM permissions WHERE (key = 'ManageSuppliers' AND bit <> '128') OR (bit = '128' AND key <> 'ManageSuppliers');

    INSERT INTO permissions (key, bit) VALUES ('ManageSuppliers', '128') ON CONFLICT (key) DO NOTHING;

    DELETE FROM permissions WHERE (key = 'RegisterRentals' AND bit <> '256') OR (bit = '256' AND key <> 'RegisterRentals');

    INSERT INTO permissions (key, bit) VALUES ('RegisterRentals', '256') ON CONFLICT (key) DO NOTHING;

    DELETE FROM permissions WHERE (key = 'RegisterReturns' AND bit <> '512') OR (bit = '512' AND key <> 'RegisterReturns');

    INSERT INTO permissions (key, bit) VALUES ('RegisterReturns', '512') ON CONFLICT (key) DO NOTHING;

    UPDATE roles SET permissions_mask = '1023', updated_at = CURRENT_TIMESTAMP WHERE id = '01900000-0000-7000-8000-000000000001';

    INSERT INTO migrations ("timestamp", name) VALUES (1731000000000, 'AddPartyPermissions1731000000000');
END;
$sigel$;

DO $sigel$
BEGIN
    IF EXISTS (SELECT 1 FROM migrations WHERE name = 'CreateRentalsAndReturns1731200000000') THEN RETURN; END IF;

    IF EXISTS (SELECT 1 FROM migrations WHERE name = 'CreateRentals1730900000000') THEN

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

    CREATE FUNCTION sigel_sync_rental_columns() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
    	
    IF TG_OP = 'INSERT' THEN
    	NEW.pickup_date := COALESCE(NEW.pickup_date, NEW.withdrawal_date);
    	NEW.withdrawal_date := COALESCE(NEW.withdrawal_date, NEW.pickup_date);
    ELSIF NEW.pickup_date IS DISTINCT FROM OLD.pickup_date AND NEW.withdrawal_date IS NOT DISTINCT FROM OLD.withdrawal_date THEN
    	NEW.withdrawal_date := NEW.pickup_date;
    ELSIF NEW.withdrawal_date IS DISTINCT FROM OLD.withdrawal_date AND NEW.pickup_date IS NOT DISTINCT FROM OLD.pickup_date THEN
    	NEW.pickup_date := NEW.withdrawal_date;
    END IF;
    IF NEW.pickup_date IS DISTINCT FROM NEW.withdrawal_date THEN
    	RAISE EXCEPTION 'Valores divergentes para pickup_date e withdrawal_date.';
    END IF;


    IF TG_OP = 'INSERT' THEN
    	NEW.created_by_user_id := COALESCE(NEW.created_by_user_id, NEW.responsible_user_id);
    	NEW.responsible_user_id := COALESCE(NEW.responsible_user_id, NEW.created_by_user_id);
    ELSIF NEW.created_by_user_id IS DISTINCT FROM OLD.created_by_user_id AND NEW.responsible_user_id IS NOT DISTINCT FROM OLD.responsible_user_id THEN
    	NEW.responsible_user_id := NEW.created_by_user_id;
    ELSIF NEW.responsible_user_id IS DISTINCT FROM OLD.responsible_user_id AND NEW.created_by_user_id IS NOT DISTINCT FROM OLD.created_by_user_id THEN
    	NEW.created_by_user_id := NEW.responsible_user_id;
    END IF;
    IF NEW.created_by_user_id IS DISTINCT FROM NEW.responsible_user_id THEN
    	RAISE EXCEPTION 'Valores divergentes para created_by_user_id e responsible_user_id.';
    END IF;


    IF TG_OP = 'INSERT' THEN
    	NEW.employee_id := COALESCE(NEW.employee_id, NEW.responsible_employee_id);
    	NEW.responsible_employee_id := COALESCE(NEW.responsible_employee_id, NEW.employee_id);
    ELSIF NEW.employee_id IS DISTINCT FROM OLD.employee_id AND NEW.responsible_employee_id IS NOT DISTINCT FROM OLD.responsible_employee_id THEN
    	NEW.responsible_employee_id := NEW.employee_id;
    ELSIF NEW.responsible_employee_id IS DISTINCT FROM OLD.responsible_employee_id AND NEW.employee_id IS NOT DISTINCT FROM OLD.employee_id THEN
    	NEW.employee_id := NEW.responsible_employee_id;
    END IF;
    IF NEW.employee_id IS DISTINCT FROM NEW.responsible_employee_id THEN
    	RAISE EXCEPTION 'Valores divergentes para employee_id e responsible_employee_id.';
    END IF;

    	IF TG_OP = 'UPDATE' THEN NEW.updated_at := now(); END IF;
    	RETURN NEW;
    END $$;
    CREATE TRIGGER sigel_sync_rental_columns BEFORE INSERT OR UPDATE ON rentals
    	FOR EACH ROW EXECUTE FUNCTION sigel_sync_rental_columns();
    CREATE FUNCTION sigel_sync_item_condition() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
    	IF TG_OP = 'INSERT' THEN
    		IF NEW.condition_on_return IS NULL THEN
    			NEW.condition_on_return := CASE NEW.return_condition WHEN 'avariado' THEN 'danificado' ELSE NEW.return_condition END;
    		ELSIF NEW.return_condition IS NULL THEN
    			NEW.return_condition := CASE NEW.condition_on_return WHEN 'danificado' THEN 'avariado' ELSE NEW.condition_on_return END;
    		END IF;
    	ELSIF NEW.condition_on_return IS DISTINCT FROM OLD.condition_on_return
    		AND NEW.return_condition IS NOT DISTINCT FROM OLD.return_condition THEN
    		NEW.return_condition := CASE NEW.condition_on_return WHEN 'danificado' THEN 'avariado' ELSE NEW.condition_on_return END;
    	ELSIF NEW.return_condition IS DISTINCT FROM OLD.return_condition
    		AND NEW.condition_on_return IS NOT DISTINCT FROM OLD.condition_on_return THEN
    		NEW.condition_on_return := CASE NEW.return_condition WHEN 'avariado' THEN 'danificado' ELSE NEW.return_condition END;
    	END IF;
    	IF NEW.condition_on_return IS DISTINCT FROM
    		(CASE NEW.return_condition WHEN 'avariado' THEN 'danificado' ELSE NEW.return_condition END) THEN
    		RAISE EXCEPTION 'Estados de vistoria divergentes.';
    	END IF;
    	IF NEW.condition_on_return IS NOT NULL AND NEW.returned_at IS NULL THEN NEW.returned_at := now(); END IF;
    	RETURN NEW;
    END $$;
    CREATE TRIGGER sigel_sync_item_condition BEFORE INSERT OR UPDATE ON rental_items
    	FOR EACH ROW EXECUTE FUNCTION sigel_sync_item_condition();

    END IF;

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
);
ALTER TABLE rentals
    ADD COLUMN IF NOT EXISTS expected_return_date date,
    ADD COLUMN IF NOT EXISTS actual_return_date date,
    ADD COLUMN IF NOT EXISTS status varchar(20) NOT NULL DEFAULT 'pendente',
    ADD COLUMN IF NOT EXISTS created_by_user_id uuid;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='rentals' AND column_name='return_date') THEN
        EXECUTE 'UPDATE rentals SET expected_return_date=return_date WHERE expected_return_date IS NULL';
        ALTER TABLE rentals ALTER COLUMN return_date DROP NOT NULL;
    END IF;
END $$;

UPDATE rentals r
SET created_by_user_id = COALESCE(e.user_id, '01900000-0000-7000-8000-000000000002'::uuid)
FROM employees e
WHERE r.employee_id=e.id AND r.created_by_user_id IS NULL;
UPDATE rentals SET created_by_user_id='01900000-0000-7000-8000-000000000002'
WHERE created_by_user_id IS NULL;
ALTER TABLE rentals ALTER COLUMN expected_return_date SET NOT NULL;
ALTER TABLE rentals ALTER COLUMN created_by_user_id SET NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='rentals_created_by_user_id_fk') THEN
        ALTER TABLE rentals ADD CONSTRAINT rentals_created_by_user_id_fk
            FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='rentals_expected_return_check') THEN
        ALTER TABLE rentals ADD CONSTRAINT rentals_expected_return_check CHECK (expected_return_date >= pickup_date);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='rentals_status_check') THEN
        ALTER TABLE rentals ADD CONSTRAINT rentals_status_check CHECK (status IN ('pendente','concluida'));
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS rental_items (
    id uuid PRIMARY KEY,
    rental_id uuid NOT NULL REFERENCES rentals(id) ON DELETE CASCADE,
    equipment_id uuid NOT NULL REFERENCES equipments(id) ON DELETE RESTRICT,
    condition_on_return varchar(20),
    UNIQUE (rental_id,equipment_id)
);
ALTER TABLE rental_items
    ADD COLUMN IF NOT EXISTS id uuid,
    ADD COLUMN IF NOT EXISTS condition_on_return varchar(20);
UPDATE rental_items SET id=gen_random_uuid() WHERE id IS NULL;
ALTER TABLE rental_items ALTER COLUMN id SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS rental_items_id_unique ON rental_items(id);

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='rental_items_condition_check') THEN
        ALTER TABLE rental_items ADD CONSTRAINT rental_items_condition_check
            CHECK (condition_on_return IS NULL OR condition_on_return IN ('bom','danificado'));
    END IF;
END $$;

INSERT INTO permissions (key, bit) VALUES
    ('RegisterRentals', '256'),
    ('RegisterReturns', '512')
ON CONFLICT (key) DO UPDATE SET bit = EXCLUDED.bit;

INSERT INTO roles (id, name, permissions_mask, created_at, updated_at)
VALUES ('01900000-0000-7000-8000-000000000020', 'Funcionário', '768', NOW(), NOW())
ON CONFLICT (name) DO NOTHING;

INSERT INTO employees (id, registration, name, sector, admission_date, created_at, updated_at)
VALUES ('01900000-0000-7000-8000-000000000027', 'DEMO-001',
        'Funcionário Demonstração', 'service', CURRENT_DATE, NOW(), NOW())
ON CONFLICT (registration) DO NOTHING;

INSERT INTO users (id, email, password_hash, role_id, employee_id, active, created_at, updated_at)
SELECT '01900000-0000-7000-8000-000000000026', 'funcionario@eventpro.com.br',
       '$argon2id$v=19$m=19456,t=2,p=1$70usSoxR3kiJKjTN0tjFqQ$+cPn3tzhZROp5fjW9tr9W1oY3hfMFydb8dAFqp723xg',
       r.id, e.id, TRUE, NOW(), NOW()
FROM roles r CROSS JOIN employees e
WHERE r.name = 'Funcionário' AND e.registration = 'DEMO-001'
ON CONFLICT (email) DO NOTHING;

UPDATE employees
SET user_id = (SELECT id FROM users WHERE email = 'funcionario@eventpro.com.br'),
    updated_at = NOW()
WHERE registration = 'DEMO-001' AND user_id IS NULL
  AND EXISTS (SELECT 1 FROM users u WHERE u.email = 'funcionario@eventpro.com.br' AND u.employee_id = employees.id);

INSERT INTO customers (id, type, name, document, email, created_at, updated_at)
VALUES ('01900000-0000-7000-8000-000000000021', 'PF', 'Cliente Demonstração',
        '00000000000', 'cliente.demo@eventpro.com.br', NOW(), NOW())
ON CONFLICT (document) DO NOTHING;

INSERT INTO categories (id, name, description)
VALUES ('01900000-0000-7000-8000-000000000022', 'Som', 'Equipamentos de áudio')
ON CONFLICT (name) DO NOTHING;

INSERT INTO equipments (id, code, name, category_id, daily_rate, status)
SELECT v.id, v.code, v.name, c.id, v.daily_rate, 'disponivel'
FROM (VALUES
    ('01900000-0000-7000-8000-000000000023'::uuid, 'DEMO-SOM-001', 'Caixa de som', 80.00::numeric),
    ('01900000-0000-7000-8000-000000000024'::uuid, 'DEMO-SOM-002', 'Caixa de som', 80.00::numeric),
    ('01900000-0000-7000-8000-000000000025'::uuid, 'DEMO-MIC-001', 'Microfone', 30.00::numeric)
) AS v(id, code, name, daily_rate)
CROSS JOIN categories c
WHERE c.name = 'Som'
ON CONFLICT (code) DO NOTHING;

UPDATE roles
SET permissions_mask = '1023', updated_at = NOW()
WHERE id = '01900000-0000-7000-8000-000000000001';

UPDATE roles
SET permissions_mask = ((permissions_mask::numeric)::bigint | 768)::numeric,
    updated_at = NOW()
WHERE NOT EXISTS (SELECT 1 FROM migrations WHERE name = 'CreateRentals1730900000000')
AND EXISTS (
    SELECT 1 FROM users u JOIN employees e ON e.id=u.employee_id
    WHERE u.role_id=roles.id
);

    INSERT INTO migrations ("timestamp", name) VALUES (1731200000000, 'CreateRentalsAndReturns1731200000000');
END;
$sigel$;

DO $sigel$
BEGIN
    IF EXISTS (SELECT 1 FROM migrations WHERE name = 'RentalSettlement1731300000000') THEN RETURN; END IF;

    ALTER TABLE rentals
    ADD COLUMN promotion_id uuid REFERENCES promotions(id) ON DELETE SET NULL,
    ADD COLUMN total_cents bigint CHECK (total_cents >= 0);

    CREATE TABLE rental_receivables (
    	rental_id uuid NOT NULL REFERENCES rentals(id) ON DELETE RESTRICT,
    	installment integer NOT NULL CHECK (installment > 0),
    	due_date date NOT NULL,
    	amount_cents bigint NOT NULL CHECK (amount_cents >= 0),
    	paid_on date,
    	PRIMARY KEY (rental_id, installment)
    );

    INSERT INTO migrations ("timestamp", name) VALUES (1731300000000, 'RentalSettlement1731300000000');
END;
$sigel$;

DO $sigel$
BEGIN
    IF EXISTS (SELECT 1 FROM migrations WHERE name = 'DemoLoginPasswords1731400000000') THEN RETURN; END IF;
INSERT INTO roles (id, name, permissions_mask, created_at, updated_at)
VALUES ('01900000-0000-7000-8000-000000000028', 'Cliente', 0, NOW(), NOW())
ON CONFLICT (name) DO NOTHING;

INSERT INTO users (id, email, password_hash, role_id, employee_id, active, created_at, updated_at)
SELECT '01900000-0000-7000-8000-000000000029', 'cliente@eventpro.com.br', '$argon2id$v=19$m=19456,t=2,p=1$ZSLVY507MmFTmQKp7SrFmw$dJgYVcYwBW2lDeUHtL5CNQXFboPQrNbfR+9sIvKxxEA', id, NULL, true, NOW(), NOW()
FROM roles WHERE name = 'Cliente'
ON CONFLICT (email) DO NOTHING;

UPDATE users SET password_hash = '$argon2id$v=19$m=19456,t=2,p=1$VG9Su+kj8NLiWaxSPV/0Iw$1rnaYhrI/HHgQvtKJ4s7NOnFg4CvIAfaKobQ9jlqdnY', active = true, updated_at = NOW() WHERE email = 'admin@eventpro.com.br';

UPDATE users SET password_hash = '$argon2id$v=19$m=19456,t=2,p=1$70usSoxR3kiJKjTN0tjFqQ$+cPn3tzhZROp5fjW9tr9W1oY3hfMFydb8dAFqp723xg', active = true, updated_at = NOW() WHERE email = 'funcionario@eventpro.com.br';

UPDATE users SET password_hash = '$argon2id$v=19$m=19456,t=2,p=1$ZSLVY507MmFTmQKp7SrFmw$dJgYVcYwBW2lDeUHtL5CNQXFboPQrNbfR+9sIvKxxEA', active = true, updated_at = NOW() WHERE email = 'cliente@eventpro.com.br';

    INSERT INTO migrations ("timestamp", name) VALUES (1731400000000, 'DemoLoginPasswords1731400000000');
END;
$sigel$;

COMMIT;
