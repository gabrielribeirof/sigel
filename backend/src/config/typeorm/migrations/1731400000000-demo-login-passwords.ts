import { MigrationInterface, QueryRunner } from 'typeorm'

const CLIENT_PASSWORD_HASH = [
	'$argon2id$v=19$m=19456,t=2,p=1$ZSLVY507MmFTmQKp7SrFmw$',
	'dJgYVcYwBW2lDeUHtL5CNQXFboPQrNbfR+9sIvKxxEA',
].join('')
const ADMIN_PASSWORD_HASH = [
	'$argon2id$v=19$m=19456,t=2,p=1$VG9Su+kj8NLiWaxSPV/0Iw$',
	'1rnaYhrI/HHgQvtKJ4s7NOnFg4CvIAfaKobQ9jlqdnY',
].join('')
const EMPLOYEE_PASSWORD_HASH = [
	'$argon2id$v=19$m=19456,t=2,p=1$70usSoxR3kiJKjTN0tjFqQ$',
	'+cPn3tzhZROp5fjW9tr9W1oY3hfMFydb8dAFqp723xg',
].join('')

export class DemoLoginPasswords1731400000000 implements MigrationInterface {
	public async up(q: QueryRunner): Promise<void> {
		await q.query(`INSERT INTO roles (id, name, permissions_mask, created_at, updated_at)
VALUES ('01900000-0000-7000-8000-000000000028', 'Cliente', 0, NOW(), NOW())
ON CONFLICT (name) DO NOTHING;

INSERT INTO users (id, email, password_hash, role_id, employee_id, active, created_at, updated_at)
SELECT '01900000-0000-7000-8000-000000000029', 'cliente@eventpro.com.br',
	'${CLIENT_PASSWORD_HASH}', id, NULL, true, NOW(), NOW()
FROM roles WHERE name = 'Cliente'
ON CONFLICT (email) DO NOTHING;

UPDATE users
SET password_hash = '${ADMIN_PASSWORD_HASH}', active = true, updated_at = NOW()
WHERE email = 'admin@eventpro.com.br';

UPDATE users
SET password_hash = '${EMPLOYEE_PASSWORD_HASH}', active = true, updated_at = NOW()
WHERE email = 'funcionario@eventpro.com.br';

UPDATE users
SET password_hash = '${CLIENT_PASSWORD_HASH}', active = true, updated_at = NOW()
WHERE email = 'cliente@eventpro.com.br';
`)
	}

	public async down(): Promise<void> {
		// Password resets are intentionally irreversible; preserve existing accounts.
	}
}
