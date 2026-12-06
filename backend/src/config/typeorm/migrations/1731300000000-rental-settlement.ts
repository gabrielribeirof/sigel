import type { MigrationInterface, QueryRunner } from 'typeorm'

export class RentalSettlement1731300000000 implements MigrationInterface {
	async up(q: QueryRunner): Promise<void> {
		await q.query(`ALTER TABLE rentals
			ADD COLUMN promotion_id uuid REFERENCES promotions(id) ON DELETE SET NULL,
			ADD COLUMN total_cents bigint CHECK (total_cents >= 0)`)
		await q.query(`CREATE TABLE rental_receivables (
			rental_id uuid NOT NULL REFERENCES rentals(id) ON DELETE RESTRICT,
			installment integer NOT NULL CHECK (installment > 0),
			due_date date NOT NULL,
			amount_cents bigint NOT NULL CHECK (amount_cents >= 0),
			paid_on date,
			PRIMARY KEY (rental_id, installment)
		)`)
	}

	async down(q: QueryRunner): Promise<void> {
		await q.query('DROP TABLE rental_receivables')
		await q.query('ALTER TABLE rentals DROP COLUMN total_cents, DROP COLUMN promotion_id')
	}
}
