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
import { requireActiveEmployee } from '../../services/employee-actor.js'
import { AppError } from '../../shared/errors/app.error.js'

type RecordData = Record<string, unknown>
type CatalogEntity = CategoryTypeormEntity | EquipmentTypeormEntity | PromotionTypeormEntity
type CategoryRepository = Repository<CategoryTypeormEntity>
type EquipmentRepository = Repository<EquipmentTypeormEntity>
type PromotionRepository = Repository<PromotionTypeormEntity>
type CatalogRepository = CategoryRepository | EquipmentRepository | PromotionRepository

const fields = {
	categories: ['name', 'description'],
	equipments: ['code', 'name', 'categoryId', 'dailyRate', 'storageInstructions'],
	promotions: ['name', 'startDate', 'endDate', 'discountPercent', 'rentalTarget'],
} as const

const catalogPermission: Record<keyof typeof fields, PermissionRequirement> = {
	categories: PermissionRequirement.any(Permission.ManageCatalog, Permission.ManageCategories),
	equipments: PermissionRequirement.any(Permission.ManageCatalog, Permission.ManageEquipments),
	promotions: PermissionRequirement.any(Permission.ManageCatalog, Permission.ManagePromotions),
}
const catalogReadPermission: Record<keyof typeof fields, PermissionRequirement> = {
	categories: PermissionRequirement.any(
		Permission.ManageCatalog,
		Permission.ManageCategories,
		Permission.ManageEquipments,
	),
	equipments: PermissionRequirement.any(
		Permission.ManageCatalog,
		Permission.ManageEquipments,
		Permission.ManagePromotions,
		Permission.ManageAcquisitionRequests,
		Permission.ManageStockEntries,
		Permission.ReadReports,
	),
	promotions: PermissionRequirement.any(
		Permission.ManageCatalog,
		Permission.ManagePromotions,
	),
}
const UUID_PATTERN
	= /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const fieldLabels: Record<string, string> = {
	name: 'nome',
	code: 'código',
	categoryId: 'categoria',
	dailyRate: 'diária',
	startDate: 'data inicial',
	endDate: 'data final',
	discountPercent: 'desconto',
	rentalTarget: 'meta de locações',
}

function payload(value: unknown, keys: readonly string[]): RecordData {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		throw new AppError('INVALID_PARAMETERS', 'Informe os dados do cadastro.')
	}
	return Object.fromEntries(Object.entries(value).filter(([key]) => keys.includes(key)))
}

function required(data: RecordData, key: string): void {
	if (data[key] === undefined || data[key] === null || String(data[key]).trim() === '') {
		throw new AppError('INVALID_PARAMETERS', `Campo obrigatório: ${fieldLabels[key] ?? key}.`)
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
			http.register('GET', `/${name}`, req => this.list(name, req))
			http.register('POST', `/${name}`, req => this.save(name, req))
			http.register('PUT', `/${name}/:id`, req => this.save(name, req))
			http.register('DELETE', `/${name}/:id`, req => this.remove(name, req))
		}
		http.register('GET', '/equipments/:id/units', req => this.listEquipmentUnits(req))
		http.register(
			'PATCH',
			'/equipments/:equipmentId/units/:unitId/write-off',
			req => this.writeOffEquipmentUnit(req),
		)
	}

	private repository(name: keyof typeof fields): CatalogRepository {
		return {
			categories: this.categories,
			equipments: this.equipments,
			promotions: this.promotions,
		}[name]
	}

	async list(name: keyof typeof fields, request: Request): Promise<Response> {
		await this.authorizer.authorize(request.userId, catalogReadPermission[name])
		const rows: CatalogEntity[] = await this.repository(name).find({ order: { name: 'ASC' } })
		if (name === 'equipments') {
			const counts = await TypeORMDataSource.query(`
				SELECT equipment_id AS "equipmentId",
					COUNT(*) FILTER (WHERE status IN ('novo', 'disponivel'))::int AS "availableQuantity",
					COUNT(*) FILTER (WHERE status = 'locado')::int AS "rentedQuantity",
					COUNT(*) FILTER (WHERE status = 'manutencao')::int AS "maintenanceQuantity",
					COUNT(*) FILTER (WHERE status = 'em_manutencao_externa')::int AS "inServiceQuantity",
					COUNT(*) FILTER (WHERE status = 'baixado')::int AS "writtenOffQuantity"
				FROM equipment_units
				GROUP BY equipment_id
			`) as Array<Record<string, unknown> & { equipmentId: string }>
			const countByEquipmentId = new Map(counts.map(row => [row.equipmentId, row]))
			return {
				statusCode: StatusCode.Ok,
				body: rows.map((row) => {
					const count = countByEquipmentId.get(row.id)
					return {
						...row,
						availableQuantity: count?.availableQuantity ?? 0,
						rentedQuantity: count?.rentedQuantity ?? 0,
						maintenanceQuantity: count?.maintenanceQuantity ?? 0,
						inServiceQuantity: count?.inServiceQuantity ?? 0,
						writtenOffQuantity: count?.writtenOffQuantity ?? 0,
					}
				}),
			}
		}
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

	async listEquipmentUnits(request: Request): Promise<Response> {
		await this.authorizer.authorize(request.userId, catalogPermission.equipments)
		if (!UUID_PATTERN.test(request.params.id)) {
			return {
				statusCode: StatusCode.BadRequest,
				body: { message: 'Identificador de equipamento inválido.' },
			}
		}
		const rows = await TypeORMDataSource.query(
			`SELECT id, equipment_id AS "equipmentId", unit_number AS "unitNumber", code, status,
				created_at AS "createdAt"
			FROM equipment_units WHERE equipment_id = $1 ORDER BY unit_number`,
			[request.params.id],
		)
		return {
			statusCode: StatusCode.Ok,
			body: rows,
		}
	}

	async writeOffEquipmentUnit(request: Request): Promise<Response> {
		await this.authorizer.authorize(request.userId, catalogPermission.equipments)
		if (
			!request.userId
			|| !UUID_PATTERN.test(request.params.equipmentId)
			|| !UUID_PATTERN.test(request.params.unitId)
		) {
			return {
				statusCode: StatusCode.BadRequest,
				body: { message: 'Identificadores inválidos.' },
			}
		}
		const body = request.body && typeof request.body === 'object' && !Array.isArray(request.body)
			? request.body as Record<string, unknown>
			: {}
		const note = body.note === undefined || body.note === null || body.note === '' ? null : body.note
		if (note !== null && (typeof note !== 'string' || note.length > 500)) {
			return {
				statusCode: StatusCode.BadRequest,
				body: { message: 'A observação deve ter no máximo 500 caracteres.' },
			}
		}
		return TypeORMDataSource.transaction(async (manager) => {
			const employeeId = await requireActiveEmployee(manager, request.userId!)
			const units = await manager.query(
				`SELECT id, code, status FROM equipment_units
				WHERE id = $1 AND equipment_id = $2 FOR UPDATE`,
				[request.params.unitId, request.params.equipmentId],
			) as Array<{
				id: string
				code: string
				status: string
			}>
			if (!units.length) {
				return {
					statusCode: StatusCode.NotFound,
					body: { message: 'Unidade não encontrada.' },
				}
			}
			if (!['novo', 'disponivel', 'manutencao'].includes(units[0].status)) {
				return {
					statusCode: 409,
					body: { message: 'Somente unidades disponíveis ou aguardando manutenção podem ser baixadas.' },
				}
			}
			await manager.query(
				`UPDATE equipment_units SET status = 'baixado'
				WHERE id = $1 AND status = $2`,
				[units[0].id, units[0].status],
			)
			const stockEntryId = randomUUID()
			await manager.query(
				`INSERT INTO stock_entries (
					id, equipment_id, entry_type, quantity, reference_note, responsible_id,
					responsible_employee_id
				) VALUES ($1, $2, 'baixa', 1, $3, $4, $5)`,
				[
					stockEntryId,
					request.params.equipmentId,
					note ?? `Baixa da unidade ${units[0].code}`,
					request.userId,
					employeeId,
				],
			)
			await manager.query(
				'INSERT INTO stock_entry_units (stock_entry_id, equipment_unit_id) VALUES ($1, $2)',
				[stockEntryId, units[0].id],
			)
			return {
				statusCode: StatusCode.Ok,
				body: {
					id: units[0].id,
					code: units[0].code,
					status: 'baixado',
				},
			}
		})
	}

	async save(name: keyof typeof fields, req: Request): Promise<Response> {
		await this.authorizer.authorize(req.userId, catalogPermission[name])
		try {
			if (
				name === 'equipments'
				&& req.body !== null
				&& typeof req.body === 'object'
				&& !Array.isArray(req.body)
				&& Object.hasOwn(req.body, 'status')
			) {
				throw new AppError(
					'INVALID_PARAMETERS',
					'A situação do equipamento é atualizada apenas pelos fluxos de estoque e locação.',
				)
			}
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
					? ['code', 'name', 'categoryId', 'dailyRate']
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
					throw new AppError('INVALID_PARAMETERS', 'Diária inválida')
				}
				const categoryId = String(data.categoryId ?? existingData.categoryId)
				if (!await this.categories.findOneBy({ id: categoryId })) {
					throw new AppError('INVALID_PARAMETERS', 'Categoria não encontrada')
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
					const parsed = new Date(`${value}T00:00:00.000Z`)
					return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
				}
				if (!validDate(start) || !validDate(end)) {
					throw new AppError('INVALID_PARAMETERS', 'Informe datas válidas.')
				}
				if (end < start) {
					throw new AppError('INVALID_PARAMETERS', 'Data final anterior à inicial')
				}
				if (
					Number(v.discountPercent) < 0
					|| Number(v.discountPercent) > 100
					|| !Number.isFinite(Number(v.discountPercent))
				) {
					throw new AppError('INVALID_PARAMETERS', 'Desconto deve estar entre 0 e 100')
				}
				if (!Number.isInteger(Number(v.rentalTarget)) || Number(v.rentalTarget) <= 0) {
					throw new AppError('INVALID_PARAMETERS', 'Meta inválida')
				}
			}
			let row: CatalogEntity
			if (name === 'promotions') {
				const ids = (req.body as RecordData).equipmentIds ?? []
				if (!Array.isArray(ids) || ids.some(x => typeof x !== 'string')) {
					throw new AppError('INVALID_PARAMETERS', 'Equipamentos inválidos')
				}
				const unique = [...new Set(ids as string[])]
				row = await TypeORMDataSource.transaction(async (manager) => {
					for (const equipmentId of unique) {
						if (!await manager.getRepository(EquipmentTypeormEntity).findOneBy({ id: equipmentId })) {
							throw new AppError('INVALID_PARAMETERS', 'Equipamento inexistente')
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
				if (name === 'equipments') {
					row = await TypeORMDataSource.transaction(async (manager) => {
						const saved = await manager.getRepository(EquipmentTypeormEntity).save({
							...existing,
							...data,
							id,
						})
						if (existing && data.code !== undefined && data.code !== existingData.code) {
							await manager.query(
								`UPDATE equipment_units
								SET code = $1 || '-' || unit_number::text
								WHERE equipment_id = $2`,
								[saved.code, saved.id],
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
			}
			return {
				statusCode: existing ? StatusCode.Ok : StatusCode.Created,
				body: row,
			}
		}
		catch (error) {
			if (error instanceof AppError) {
				return {
					statusCode: error.statusCode,
					body: { message: error.message },
				}
			}
			const dbError = error as {
				driverError?: { code?: string }
				code?: string
			}
			const dbCode = dbError?.driverError?.code ?? dbError?.code
			if (dbCode === '23505') {
				return {
					statusCode: 409,
					body: { message: 'Já existe um registro cadastrado com esses dados.' },
				}
			}
			return {
				statusCode: StatusCode.BadRequest,
				body: { message: 'Dados inválidos.' },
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
