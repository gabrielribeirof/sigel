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
       '$argon2id$v=19$m=19456,t=2,p=1$IIehMmEbeu890agfljj45g$MTlzWxlKDqm+aU5Tc5kEBMAFVriR6edLrDbFe6hHcks',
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

COMMIT;
