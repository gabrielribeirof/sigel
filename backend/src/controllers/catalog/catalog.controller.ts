import { randomUUID } from 'node:crypto'
import type { Repository } from 'typeorm'
import {
	StatusCode,
	type HttpServer,
	type Request,
	type Response,
} from '../../infrastructure/http/http.types.js'
import { CategoryTypeormEntity } from '../../config/typeorm/entities/category.typeorm-entity.js'
import { EquipmentTypeormEntity } from '../../config/typeorm/entities/equipment.typeorm-entity.js'
import { PromotionTypeormEntity } from '../../config/typeorm/entities/promotion.typeorm-entity.js'
import { TypeORMDataSource } from '../../config/typeorm/data-source.js'
import type { Authorizer } from '../../domain/auth/authorizer.js'
import { Permission } from '../../domain/role/permission.js'
import { PermissionRequirement } from '../../domain/role/permission-requirement.js'

type RecordData = Record<string, unknown>
type CatalogEntity = CategoryTypeormEntity | EquipmentTypeormEntity | PromotionTypeormEntity
type CategoryRepository = Repository<CategoryTypeormEntity>
type EquipmentRepository = Repository<EquipmentTypeormEntity>
type PromotionRepository = Repository<PromotionTypeormEntity>
type CatalogRepository = CategoryRepository | EquipmentRepository | PromotionRepository

const fields = {
	categories: ['name', 'description'],
	equipments: ['code', 'name', 'categoryId', 'dailyRate', 'status', 'storageInstructions'],
	promotions: ['name', 'startDate', 'endDate', 'discountPercent', 'rentalTarget'],
} as const

const catalogPermission: Record<keyof typeof fields, PermissionRequirement> = {
	categories: PermissionRequirement.any(Permission.ManageCatalog, Permission.ManageCategories),
	equipments: PermissionRequirement.any(Permission.ManageCatalog, Permission.ManageEquipments),
	promotions: PermissionRequirement.any(Permission.ManageCatalog, Permission.ManagePromotions),
}

function payload(value: unknown, keys: readonly string[]): RecordData {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		throw new Error('Informe os dados do cadastro.')
	}
	return Object.fromEntries(Object.entries(value).filter(([key]) => keys.includes(key)))
}

function required(data: RecordData, key: string): void {
	if (data[key] === undefined || data[key] === null || String(data[key]).trim() === '') {
		throw new Error(`Campo obrigatório: ${key}`)
	}
}

export class CatalogController {
	constructor(
		http: HttpServer,
		private categories: Repository<CategoryTypeormEntity>,
		private equipments: Repository<EquipmentTypeormEntity>,
		private promotions: Repository<PromotionTypeormEntity>,
		private authorizer: Authorizer,
	) {
		for (const name of ['categories', 'equipments', 'promotions'] as const) {
			http.register('GET', `/${name}`, () => this.list(name), { public: true })
			http.register('POST', `/${name}`, req => this.save(name, req))
			http.register('PUT', `/${name}/:id`, req => this.save(name, req))
			http.register('DELETE', `/${name}/:id`, req => this.remove(name, req))
		}
	}

	private repository(name: keyof typeof fields): CatalogRepository {
		return {
			categories: this.categories,
			equipments: this.equipments,
			promotions: this.promotions,
		}[name]
	}

	async list(name: keyof typeof fields): Promise<Response> {
		const rows: CatalogEntity[] = await this.repository(name).find({ order: { name: 'ASC' } })
		if (name === 'promotions') {
			const enriched = await Promise.all(rows.map(async (row) => {
				const equipmentRows = await TypeORMDataSource.query(
					'SELECT equipment_id FROM promotion_equipments WHERE promotion_id = $1',
					[row.id],
				) as { equipment_id: string }[]
				return {
					...row,
					equipmentIds: equipmentRows.map(r => r.equipment_id),
				}
			}))
			return {
				statusCode: StatusCode.Ok,
				body: enriched,
			}
		}
		return {
			statusCode: StatusCode.Ok,
			body: rows,
		}
	}

	async save(name: keyof typeof fields, req: Request): Promise<Response> {
		await this.authorizer.authorize(req.userId, catalogPermission[name])
		try {
			const data = payload(req.body, fields[name])
			const id = req.params.id ?? randomUUID()
			const repo = this.repository(name)
			const existing = req.params.id ? await repo.findOneBy({ id }) : null
			if (req.params.id && !existing) {
				return {
					statusCode: StatusCode.NotFound,
					body: { message: 'Registro não encontrado' },
				}
			}
			const existingData: RecordData = existing ? { ...existing } : {}
			const requiredFields = name === 'categories'
				? ['name']
				: name === 'equipments'
					? ['code', 'name', 'categoryId', 'dailyRate', 'status']
					: ['name', 'startDate', 'endDate', 'discountPercent', 'rentalTarget']
			for (const key of requiredFields) {
				required(
					{
						...existingData,
						...data,
					},
					key,
				)
			}
			if (name === 'equipments') {
				if (
					data.dailyRate !== undefined
					&& (!Number.isFinite(Number(data.dailyRate)) || Number(data.dailyRate) < 0)
				) {
					throw new Error('Diária inválida')
				}
				if (
					data.status !== undefined
					&& !['disponivel', 'locado', 'manutencao', 'baixado'].includes(String(data.status))
				) {
					throw new Error('Situação inválida')
				}
				const categoryId = String(data.categoryId ?? existingData.categoryId)
				if (!await this.categories.findOneBy({ id: categoryId })) {
					throw new Error('Categoria não encontrada')
				}
			}
			if (name === 'promotions') {
				const v = {
					...existingData,
					...data,
				}
				const start = String(v.startDate)
				const end = String(v.endDate)
				const validDate = (value: string): boolean => {
					if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
					return !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`))
				}
				if (!validDate(start) || !validDate(end)) {
					throw new Error('Informe datas válidas.')
				}
				if (end < start) {
					throw new Error('Data final anterior à inicial')
				}
				if (
					Number(v.discountPercent) < 0
					|| Number(v.discountPercent) > 100
					|| !Number.isFinite(Number(v.discountPercent))
				) {
					throw new Error('Desconto deve estar entre 0 e 100')
				}
				if (!Number.isInteger(Number(v.rentalTarget)) || Number(v.rentalTarget) <= 0) {
					throw new Error('Meta inválida')
				}
			}
			let row: CatalogEntity
			if (name === 'promotions') {
				const ids = (req.body as RecordData).equipmentIds ?? []
				if (!Array.isArray(ids) || ids.some(x => typeof x !== 'string')) {
					throw new Error('Equipamentos inválidos')
				}
				const unique = [...new Set(ids as string[])]
				row = await TypeORMDataSource.transaction(async (manager) => {
					for (const equipmentId of unique) {
						if (!await manager.getRepository(EquipmentTypeormEntity).findOneBy({ id: equipmentId })) {
							throw new Error('Equipamento inexistente')
						}
					}
					const saved = await manager.getRepository(PromotionTypeormEntity).save({
						...existing,
						...data,
						id,
						...(!existing ? { rentalCount: 0 } : {}),
					})
					await manager.query('DELETE FROM promotion_equipments WHERE promotion_id = $1', [id])
					for (const equipmentId of unique) {
						await manager.query(
							'INSERT INTO promotion_equipments (promotion_id,equipment_id) VALUES ($1,$2)',
							[id, equipmentId],
						)
					}
					return saved
				})
			}
			else {
				row = await (repo as Repository<CatalogEntity>).save({
					...existing,
					...data,
					id,
				})
			}
			return {
				statusCode: existing ? StatusCode.Ok : StatusCode.Created,
				body: row,
			}
		}
		catch (error) {
			return {
				statusCode: StatusCode.BadRequest,
				body: { message: error instanceof Error ? error.message : 'Dados inválidos' },
			}
		}
	}

	async remove(name: keyof typeof fields, req: Request): Promise<Response> {
		await this.authorizer.authorize(req.userId, catalogPermission[name])
		try {
			const result = await this.repository(name).delete(req.params.id)
			return {
				statusCode: result.affected ? StatusCode.Ok : StatusCode.NotFound,
				body: null,
			}
		}
		catch {
			return {
				statusCode: StatusCode.BadRequest,
				body: { message: 'Registro vinculado a outros dados; não pode ser excluído.' },
			}
		}
	}
}
