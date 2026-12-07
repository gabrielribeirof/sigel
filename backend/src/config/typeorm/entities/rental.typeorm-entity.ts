import { Column, Entity, PrimaryColumn } from 'typeorm'

@Entity('rentals')
export class RentalTypeormEntity {
	@PrimaryColumn('uuid') id!: string

	@Column({
		name: 'customer_id',
		type: 'uuid',
	}) customerId!: string

	@Column({
		name: 'employee_id',
		type: 'uuid',
		nullable: true,
	}) employeeId!: string | null

	@Column({
		name: 'created_by_user_id',
		type: 'uuid',
	}) createdByUserId!: string

	@Column({
		name: 'pickup_date',
		type: 'date',
	}) pickupDate!: string

	@Column({
		name: 'expected_return_date',
		type: 'date',
	}) expectedReturnDate!: string

	@Column({
		name: 'actual_return_date',
		type: 'date',
		nullable: true,
	}) actualReturnDate!: string | null

	@Column({
		type: 'varchar',
		default: 'pendente',
	}) status!: 'pendente' | 'concluida'

	@Column({
		name: 'created_at',
		type: 'timestamptz',
	}) createdAt!: Date
}
