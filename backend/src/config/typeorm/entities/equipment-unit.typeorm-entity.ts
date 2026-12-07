import { Column, Entity, PrimaryColumn } from 'typeorm'

type AvailableEquipmentUnitStatus = 'novo' | 'disponivel'
type MaintenanceEquipmentUnitStatus = 'manutencao' | 'em_manutencao_externa'
export type EquipmentUnitStatus
	= AvailableEquipmentUnitStatus | MaintenanceEquipmentUnitStatus | 'locado' | 'baixado'

@Entity('equipment_units')
export class EquipmentUnitTypeormEntity {
	@PrimaryColumn('uuid')
	id!: string

	@Column({
		name: 'equipment_id',
		type: 'uuid',
	})
	equipmentId!: string

	@Column({
		name: 'unit_number',
		type: 'integer',
	})
	unitNumber!: number

	@Column({
		name: 'code',
		type: 'varchar',
	})
	code!: string

	@Column({
		name: 'status',
		type: 'varchar',
	})
	status!: EquipmentUnitStatus

	@Column({
		name: 'created_at',
		type: 'timestamptz',
	})
	createdAt!: Date
}
