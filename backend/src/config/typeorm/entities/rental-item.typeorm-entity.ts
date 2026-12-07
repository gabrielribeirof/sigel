import { Column, Entity, PrimaryColumn } from 'typeorm'

@Entity('rental_items')
export class RentalItemTypeormEntity {
	@PrimaryColumn('uuid') id!: string

	@Column({
		name: 'rental_id',
		type: 'uuid',
	}) rentalId!: string

	@Column({
		name: 'equipment_id',
		type: 'uuid',
	}) equipmentId!: string

	@Column({
		name: 'quantity',
		type: 'integer',
	}) quantity!: number

	@Column({
		name: 'condition_on_return',
		type: 'varchar',
		nullable: true,
	}) conditionOnReturn!: 'bom' | 'danificado' | null

	@Column({
		name: 'returned_good_quantity',
		type: 'integer',
	}) returnedGoodQuantity!: number

	@Column({
		name: 'returned_damaged_quantity',
		type: 'integer',
	}) returnedDamagedQuantity!: number
}
