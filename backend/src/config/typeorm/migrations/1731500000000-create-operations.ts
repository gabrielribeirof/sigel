import type { MigrationInterface, QueryRunner } from 'typeorm'
import { Permission, allPermissionsMask } from '../../../domain/role/permission.js'

const ADMINISTRATOR_ROLE_ID = '01900000-0000-7000-8000-000000000001'
const NEW_PERMISSIONS_MASK = (
	Permission.ReadEmployees.value
	| Permission.ManageCatalog.value
	| Permission.ManageAcquisitionRequests.value
	| Permission.EvaluateAcquisitionRequests.value
	| Permission.ManageStockEntries.value
	| Permission.ReadReports.value
).toString()

export class CreateOperations1731500000000 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`
			CREATE TABLE acquisition_requests (
				id uuid PRIMARY KEY,
				requester_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
				requested_at timestamptz NOT NULL DEFAULT now(),
				justification text,
				status varchar(20) NOT NULL DEFAULT 'pendente'
					CHECK (status IN ('pendente', 'aprovada', 'rejeitada')),
				evaluated_by uuid REFERENCES users(id) ON DELETE SET NULL,
				evaluated_at timestamptz,
				evaluation_note text
			)
		`)
		await queryRunner.query(`
			CREATE TABLE acquisition_request_items (
				id uuid PRIMARY KEY,
				request_id uuid NOT NULL REFERENCES acquisition_requests(id) ON DELETE CASCADE,
				equipment_id uuid NOT NULL REFERENCES equipments(id) ON DELETE RESTRICT,
				quantity integer NOT NULL CHECK (quantity > 0),
				UNIQUE (request_id, equipment_id)
			)
		`)
		await queryRunner.query(`
			CREATE TABLE stock_entries (
				id uuid PRIMARY KEY,
				equipment_id uuid NOT NULL REFERENCES equipments(id) ON DELETE RESTRICT,
				entry_type varchar(30) NOT NULL
					CHECK (entry_type IN ('compra', 'retorno_manutencao')),
				quantity integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
				supplier_name varchar(255),
				reference_note text,
				responsible_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
				registered_at timestamptz NOT NULL DEFAULT now()
			)
		`)
		await queryRunner.query(`
			CREATE TABLE financial_titles (
				id uuid PRIMARY KEY,
				title_type varchar(20) NOT NULL CHECK (title_type IN ('pagar', 'receber')),
				description varchar(255) NOT NULL,
				amount numeric(12, 2) NOT NULL CHECK (amount >= 0),
				due_date date NOT NULL,
				status varchar(20) NOT NULL DEFAULT 'aberto'
					CHECK (status IN ('aberto', 'quitado')),
				created_at timestamptz NOT NULL DEFAULT now()
			)
		`)
		await queryRunner.query(
			`CREATE INDEX acquisition_requests_status_requested_at_idx
			ON acquisition_requests (status, requested_at DESC)`,
		)
		await queryRunner.query(
			'CREATE INDEX stock_entries_registered_at_idx ON stock_entries (registered_at DESC)',
		)
		await queryRunner.query(
			'CREATE INDEX financial_titles_created_at_idx ON financial_titles (created_at DESC)',
		)

		for (const [key, bit] of Object.entries(Permission)) {
			await queryRunner.query(
				`INSERT INTO permissions (key, bit) VALUES ($1, $2)
				ON CONFLICT (key) DO UPDATE SET bit = EXCLUDED.bit`,
				[key, bit.toString()],
			)
		}
		await queryRunner.query(
			'UPDATE roles SET permissions_mask = $1, updated_at = $2 WHERE id = $3',
			[allPermissionsMask().toString(), new Date(), ADMINISTRATOR_ROLE_ID],
		)
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(
			`UPDATE roles
			SET permissions_mask = ((permissions_mask::numeric)::bigint & ~$1::bigint)::numeric
			`,
			[NEW_PERMISSIONS_MASK],
		)
		await queryRunner.query(
			`DELETE FROM permissions
			WHERE key IN ($1, $2, $3, $4, $5, $6)`,
			[
				'ReadEmployees',
				'ManageCatalog',
				'ManageAcquisitionRequests',
				'EvaluateAcquisitionRequests',
				'ManageStockEntries',
				'ReadReports',
			],
		)
		await queryRunner.query('DROP TABLE financial_titles')
		await queryRunner.query('DROP TABLE stock_entries')
		await queryRunner.query('DROP TABLE acquisition_request_items')
		await queryRunner.query('DROP TABLE acquisition_requests')
	}
}
