import { Column, Entity, PrimaryColumn } from 'typeorm'

@Entity('rental_item_units')
export class RentalItemUnitTypeormEntity {
	@PrimaryColumn({
		name: 'rental_item_id',
		type: 'uuid',
	})
	rentalItemId!: string

	@PrimaryColumn({
		name: 'equipment_unit_id',
		type: 'uuid',
	})
	equipmentUnitId!: string

	@Column({
		name: 'returned_condition',
		type: 'varchar',
		nullable: true,
	})
	returnedCondition!: 'bom' | 'danificado' | null
}
