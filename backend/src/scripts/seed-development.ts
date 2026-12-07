import { randomUUID } from 'node:crypto'
import { EnvConfig } from '../config/env/env.config.js'
import { VineEnvValidator } from '../config/env/vine.env-validator.js'

const ADMIN_USER_ID = '01900000-0000-7000-8000-000000000002'
const EXPECTED_DATABASE = {
	host: '127.0.0.1',
	port: '5432',
	user: 'myuser',
	name: 'mydatabase',
	confirmation: 'local-dev-mydatabase',
}

const employeeNames = [
	'Ana Carolina Nunes',
	'Bruno Henrique Almeida',
	'Camila Rodrigues Costa',
	'Diego Martins Ferreira',
	'Elisa Beatriz Souza',
	'Felipe Augusto Lima',
	'Giovana Pereira Santos',
	'Heitor Carvalho Mendes',
	'Isabela Moreira Rocha',
	'João Pedro Azevedo',
	'Larissa Gomes Ribeiro',
	'Marcos Vinícius Barros',
]
const customerNames = [
	'Mariana Oliveira',
	'Rafael Fernandes',
	'Beatriz Lima',
	'Lucas Carvalho',
	'Fernanda Costa',
	'Thiago Almeida',
	'Festa Bonita Eventos Ltda.',
	'Ritmo e Luz Produções Ltda.',
	'Celebra Brasil Serviços Ltda.',
	'Palco Alto Eventos Ltda.',
	'Viva Cultura Produções Ltda.',
	'Encontro Perfeito Eventos Ltda.',
]
const supplierNames = [
	'Som do Vale Equipamentos Ltda.',
	'Luz Cênica Brasil Ltda.',
	'Palco Forte Estruturas Ltda.',
	'Geradores Horizonte Ltda.',
	'Projeção Nítida Tecnologia Ltda.',
	'Casa da Festa Mobiliário Ltda.',
	'Impacto Especial Efeitos Ltda.',
	'Cabos Seguros Distribuidora Ltda.',
	'Conecta Evento Comunicação Ltda.',
	'AudioMix Soluções Ltda.',
	'Lumina Técnica Ltda.',
	'Eventos em Rede Equipamentos Ltda.',
]
const addresses = [
	'Rua das Palmeiras, 120, Centro, São Paulo/SP, CEP 01001-000',
	'Avenida Brasil, 845, Centro, Rio de Janeiro/RJ, CEP 20040-002',
	'Rua da Bahia, 540, Centro, Belo Horizonte/MG, CEP 30160-011',
	'Rua XV de Novembro, 325, Centro, Curitiba/PR, CEP 80020-310',
	'Avenida Sete de Setembro, 1100, Centro, Salvador/BA, CEP 40060-001',
	'Rua dos Andradas, 760, Centro, Porto Alegre/RS, CEP 90020-004',
	'Rua do Comércio, 215, Centro, Recife/PE, CEP 50010-000',
	'Avenida Goiás, 410, Setor Central, Goiânia/GO, CEP 74005-010',
	'Rua da Matriz, 88, Centro, Campinas/SP, CEP 13010-100',
	'Avenida das Nações, 630, Centro, Brasília/DF, CEP 70040-010',
	'Rua São José, 175, Centro, Florianópolis/SC, CEP 88010-200',
	'Rua do Sol, 295, Centro, Fortaleza/CE, CEP 60060-170',
]
const categoryNames = [
	['Áudio', 'Caixas, microfones e mesas de som para eventos.'],
	['Iluminação', 'Refletores, moving heads e controladores de luz.'],
	['Palco e estruturas', 'Praticáveis, treliças e estruturas modulares.'],
	['Energia', 'Geradores e distribuição elétrica temporária.'],
	['Projeção e vídeo', 'Projetores, telas e equipamentos de vídeo.'],
	['Mobiliário', 'Mesas, cadeiras e mobiliário para eventos.'],
	['Efeitos especiais', 'Máquinas de fumaça e efeitos cênicos.'],
	['Cabos e distribuição', 'Cabos, extensões e acessórios de distribuição.'],
	['Comunicação', 'Rádios e acessórios de comunicação operacional.'],
	['Acessórios', 'Equipamentos de apoio para montagem e operação.'],
]
const equipmentSpecs = [
	['AUD-001', 'Caixa de som ativa 15 polegadas', 145, 'Transportar em capa acolchoada e manter seca.'],
	['ILU-001', 'Moving head LED 200 W', 185, 'Armazenar em case rígido, sem empilhar.'],
	['PAL-001', 'Praticável modular 2 x 1 m', 48, 'Guardar na horizontal e proteger os encaixes.'],
	['ENE-001', 'Gerador portátil 8 kVA', 420, 'Esvaziar o tanque antes do armazenamento.'],
	['VID-001', 'Projetor laser 6.000 lúmens', 360, 'Aguardar o resfriamento antes de guardar.'],
	['MOB-001', 'Mesa dobrável retangular', 32, 'Limpar e travar as pernas antes do transporte.'],
	['EFE-001', 'Máquina de fumaça 1.500 W', 95, 'Esvaziar o fluido após o uso.'],
	['CAB-001', 'Distribuidor de energia 32 A', 70, 'Conferir conectores antes de enrolar os cabos.'],
	['COM-001', 'Rádio comunicador profissional', 55, 'Carregar a bateria e guardar no estojo.'],
	['ACE-001', 'Tripé telescópico reforçado', 28, 'Recolher as travas antes do armazenamento.'],
	['AUD-002', 'Microfone sem fio duplo UHF', 110, 'Retirar as pilhas após o uso.'],
	['ILU-002', 'Refletor LED PAR RGBW', 42, 'Proteger a lente e evitar umidade.'],
]
const ddds = ['11', '21', '31', '41', '71', '51', '81', '62', '19', '61', '48', '85']
const sectors = ['logistics', 'assembly', 'service', 'administrative'] as const
const seedTables = [
	'employees',
	'customers',
	'suppliers',
	'categories',
	'equipments',
	'equipment_units',
	'promotions',
	'promotion_equipments',
	'acquisition_requests',
	'acquisition_request_items',
	'stock_entries',
	'stock_entry_request_items',
	'stock_entry_units',
	'financial_titles',
	'rentals',
	'rental_items',
	'rental_item_units',
	'rental_receivables',
] as const

class SeedDryRunComplete extends Error {}

function assertLocalTarget(): void {
	const target = {
		host: process.env.DATABASE_HOST,
		port: process.env.DATABASE_PORT,
		user: process.env.DATABASE_USER,
		name: process.env.DATABASE_NAME,
		confirmation: process.env.SIGEL_RESET_CONFIRM,
	}
	if (
		target.host !== EXPECTED_DATABASE.host
		|| target.port !== EXPECTED_DATABASE.port
		|| target.user !== EXPECTED_DATABASE.user
		|| target.name !== EXPECTED_DATABASE.name
		|| target.confirmation !== EXPECTED_DATABASE.confirmation
	) {
		throw new Error('Reset cancelado: o alvo não corresponde ao banco local confirmado.')
	}
}

function checkDigit(base: string, weights: number[]): number {
	const sum = [...base].reduce((total, character, index) => {
		return total + (character.charCodeAt(0) - 48) * weights[index]
	}, 0)
	const remainder = sum % 11
	return remainder < 2 ? 0 : 11 - remainder
}

function cpfFor(index: number): string {
	const base = String(180000000 + index * 7919).padStart(9, '0')
	const first = checkDigit(base, [10, 9, 8, 7, 6, 5, 4, 3, 2])
	const withFirst = `${base}${first}`
	const second = checkDigit(withFirst, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2])
	return `${withFirst}${second}`
}

function isValidCpf(document: string): boolean {
	const firstDigit = checkDigit(document.slice(0, 9), [10, 9, 8, 7, 6, 5, 4, 3, 2])
	const secondDigit = checkDigit(document.slice(0, 10), [11, 10, 9, 8, 7, 6, 5, 4, 3, 2])
	return [
		document.length === 11,
		!/^(\d)\1{10}$/.test(document),
		firstDigit === Number(document[9]),
		secondDigit === Number(document[10]),
	].every(Boolean)
}

function cnpjFor(index: number, root: string): string {
	const base = `${root}${String(index + 1).padStart(4, '0')}`
	const first = checkDigit(base, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
	const withFirst = `${base}${first}`
	const second = checkDigit(withFirst, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
	return `${withFirst}${second}`
}

function isValidCnpj(document: string): boolean {
	const firstDigit = checkDigit(document.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
	const secondDigit = checkDigit(document.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
	return [
		document.length === 14,
		!/^(\d)\1{13}$/.test(document),
		firstDigit === Number(document[12]),
		secondDigit === Number(document[13]),
	].every(Boolean)
}

function dateOffset(days: number): string {
	const value = new Date()
	value.setUTCHours(0, 0, 0, 0)
	value.setUTCDate(value.getUTCDate() + days)
	return value.toISOString().slice(0, 10)
}

function timestampOffset(days: number): string {
	return `${dateOffset(days)}T12:00:00.000Z`
}

async function seed(): Promise<void> {
	assertLocalTarget()
	await EnvConfig.init(new VineEnvValidator())
	const { TypeORMDataSource } = await import('../config/typeorm/data-source.js')
	await TypeORMDataSource.initialize()
	try {
		const dryRun = process.env.SIGEL_SEED_DRY_RUN === '1'
		const administrator = await TypeORMDataSource.query(
			`SELECT id, email, active, employee_id AS "employeeId"
			FROM users WHERE id = $1 AND email = 'admin@eventpro.com.br'`,
			[ADMIN_USER_ID],
		) as Array<{
			id: string
			email: string
			active: boolean
			employeeId: string | null
		}>
		if (administrator.length !== 1 || !administrator[0].active || administrator[0].employeeId) {
			throw new Error('Reset cancelado: o administrador esperado não está íntegro ou vinculado.')
		}

		let counts: Array<{
			table_name: string
			count: number
		}>
		try {
			counts = await TypeORMDataSource.transaction(async (manager) => {
				await manager.query('DELETE FROM auth_tokens')
				await manager.query('DELETE FROM rental_receivables')
				await manager.query('DELETE FROM rental_item_units')
				await manager.query('DELETE FROM stock_entry_request_items')
				await manager.query('DELETE FROM stock_entry_units')
				await manager.query('DELETE FROM financial_titles')
				await manager.query('DELETE FROM rental_items')
				await manager.query('DELETE FROM rentals')
				await manager.query('DELETE FROM stock_entries')
				await manager.query('DELETE FROM acquisition_request_items')
				await manager.query('DELETE FROM acquisition_requests')
				await manager.query('DELETE FROM promotion_equipments')
				await manager.query('DELETE FROM promotions')
				await manager.query('DELETE FROM equipment_units')
				await manager.query('DELETE FROM equipments')
				await manager.query('DELETE FROM categories')
				await manager.query('DELETE FROM customers')
				await manager.query('DELETE FROM suppliers')
				await manager.query('UPDATE employees SET user_id = NULL WHERE user_id IS NOT NULL')
				await manager.query('DELETE FROM users WHERE id <> $1', [ADMIN_USER_ID])
				await manager.query('DELETE FROM employees')

				const now = new Date()
				const employees = employeeNames.map((name, index) => ({
					id: randomUUID(),
					registration: `EVP-2026-${String(index + 1).padStart(3, '0')}`,
					name,
					sector: sectors[index % sectors.length],
					admissionDate: dateOffset(-900 + index * 37),
					terminationDate: index >= 10 ? dateOffset(-45 + index) : null,
				}))
				for (const [index, employee] of employees.entries()) {
					await manager.query(
						`INSERT INTO employees (
						id, registration, name, sector, admission_date, termination_date,
						user_id, created_at, updated_at
					) VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, $7)`,
						[
							employee.id,
							employee.registration,
							employee.name,
							employee.sector,
							employee.admissionDate,
							employee.terminationDate,
							new Date(now.getTime() + index),
						],
					)
				}

				const customers = customerNames.map((name, index) => {
					const type = index < 6 ? 'PF' : 'PJ'
					const document = type === 'PF'
						? cpfFor(index + 1)
						: cnpjFor(index - 5, '63847291')
					if (!(type === 'PF' ? isValidCpf(document) : isValidCnpj(document))) {
						throw new Error(`Documento de teste inválido para ${name}.`)
					}
					return {
						id: randomUUID(),
						type,
						name,
						document,
						email: `contato${String(index + 1).padStart(2, '0')}@clientes.eventpro.test`,
						phone: `+55 ${ddds[index]} 98000-${String(index + 1).padStart(4, '0')}`,
						address: addresses[index],
					}
				})
				for (const [index, customer] of customers.entries()) {
					await manager.query(
						`INSERT INTO customers (
						id, type, name, document, email, phone, address, created_at, updated_at
					) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)`,
						[
							customer.id,
							customer.type,
							customer.name,
							customer.document,
							customer.email,
							customer.phone,
							customer.address,
							new Date(now.getTime() + index),
						],
					)
				}

				const suppliers = supplierNames.map((name, index) => ({
					id: randomUUID(),
					name,
					document: cnpjFor(index + 20, '49736218'),
					email: `comercial${String(index + 1).padStart(2, '0')}@fornecedores.eventpro.test`,
					phone: `+55 ${ddds[index]} 97000-${String(index + 1).padStart(4, '0')}`,
					address: addresses[index],
				}))
				if (suppliers.some(supplier => !isValidCnpj(supplier.document))) {
					throw new Error('Foi gerado um CNPJ de fornecedor inválido.')
				}
				for (const [index, supplier] of suppliers.entries()) {
					await manager.query(
						`INSERT INTO suppliers (
						id, name, document, email, phone, address, created_at, updated_at
					) VALUES ($1, $2, $3, $4, $5, $6, $7, $7)`,
						[
							supplier.id,
							supplier.name,
							supplier.document,
							supplier.email,
							supplier.phone,
							supplier.address,
							new Date(now.getTime() + index),
						],
					)
				}

				const categories = categoryNames.map(([name, description]) => ({
					id: randomUUID(),
					name,
					description,
				}))
				for (const category of categories) {
					await manager.query(
						'INSERT INTO categories (id, name, description) VALUES ($1, $2, $3)',
						[category.id, category.name, category.description],
					)
				}

				const equipments = equipmentSpecs.map(([code, name, dailyRate, storageInstructions], index) => ({
					id: randomUUID(),
					code: String(code),
					name: String(name),
					categoryId: categories[index % categories.length].id,
					dailyRate: Number(dailyRate),
					storageInstructions: String(storageInstructions),
				}))
				for (const equipment of equipments) {
					await manager.query(
						`INSERT INTO equipments (
						id, code, name, category_id, daily_rate, storage_instructions
					) VALUES ($1, $2, $3, $4, $5, $6)`,
						[
							equipment.id,
							equipment.code,
							equipment.name,
							equipment.categoryId,
							equipment.dailyRate,
							equipment.storageInstructions,
						],
					)
				}

				const equipmentUnits = equipments.map((equipment, equipmentIndex) => {
					return Array.from({ length: 10 }, (_, unitIndex) => {
						const unitNumber = unitIndex + 1
						let status = 'disponivel'
						if (unitNumber === 1 && equipmentIndex < 8) status = 'locado'
						if (unitNumber === 1 && equipmentIndex === 9) status = 'manutencao'
						if (unitNumber === 6 && equipmentIndex === 10) status = 'em_manutencao_externa'
						if (unitNumber === 4 && equipmentIndex === 11) status = 'baixado'
						if (unitNumber === 5 && equipmentIndex === 0) status = 'novo'
						return {
							id: randomUUID(),
							equipmentId: equipment.id,
							equipmentIndex,
							unitNumber,
							code: `${equipment.code}-${unitNumber}`,
							status,
						}
					})
				}).flat()
				for (const unit of equipmentUnits) {
					await manager.query(
						`INSERT INTO equipment_units (
						id, equipment_id, unit_number, code, status
					) VALUES ($1, $2, $3, $4, $5)`,
						[unit.id, unit.equipmentId, unit.unitNumber, unit.code, unit.status],
					)
				}

				const promotions = Array.from({ length: 10 }, (_, index) => ({
					id: randomUUID(),
					name: [
						'Semana do Som',
						'Festival de Luz',
						'Temporada de Formaturas',
						'Eventos de Verão',
						'Pacote Corporativo',
						'Circuito Cultural',
						'Festa Junina',
						'Mostra de Cinema',
						'Feira de Negócios',
						'Celebração de Fim de Ano',
					][index],
					startDate: index < 3
						? dateOffset(-15)
						: index === 3
							? dateOffset(10)
							: dateOffset(-240 + index * 7),
					endDate: index < 3
						? dateOffset(60)
						: index === 3
							? dateOffset(70)
							: dateOffset(-210 + index * 7),
					discount: 8 + index * 2,
					target: 12 + index * 3,
					rentalCount: index < 4 ? 1 : 0,
				}))
				for (const promotion of promotions) {
					await manager.query(
						`INSERT INTO promotions (
						id, name, start_date, end_date, discount_percent, rental_target, rental_count
					) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
						[
							promotion.id,
							promotion.name,
							promotion.startDate,
							promotion.endDate,
							promotion.discount,
							promotion.target,
							promotion.rentalCount,
						],
					)
				}
				for (const promotion of promotions) {
					const firstEquipmentIndex = promotions.indexOf(promotion) % equipments.length
					for (const equipment of [
						equipments[firstEquipmentIndex],
						equipments[(firstEquipmentIndex + 1) % equipments.length],
					]) {
						await manager.query(
							'INSERT INTO promotion_equipments (promotion_id, equipment_id) VALUES ($1, $2)',
							[promotion.id, equipment.id],
						)
					}
				}

				const requestStatuses = [
					'aprovada',
					'aprovada',
					'aprovada',
					'aprovada',
					'aprovada',
					'aprovada',
					'aprovada',
					'aprovada',
					'aprovada',
					'aprovada',
					'pendente',
					'rejeitada',
				]
				const requests = requestStatuses.map((status, index) => ({
					id: randomUUID(),
					status,
					employee: employees[index % employees.length],
					evaluator: status === 'pendente' ? null : employees[(index + 2) % employees.length],
				}))
				for (const [index, request] of requests.entries()) {
					await manager.query(
						`INSERT INTO acquisition_requests (
						id, requester_id, requested_at, justification, status, evaluated_by,
						evaluated_at, evaluation_note, requester_employee_id, evaluated_by_employee_id
					) VALUES (
						$1, $2, $3, $4, $5, $6, $7, $8, $9, $10
					)`,
						[
							request.id,
							ADMIN_USER_ID,
							timestampOffset(-30 + index * 2),
							`Reposição planejada para atender eventos da carteira ${index + 1}.`,
							request.status,
							request.evaluator ? ADMIN_USER_ID : null,
							request.evaluator ? timestampOffset(-25 + index * 2) : null,
							request.status === 'aprovada'
								? 'Aprovada conforme planejamento e disponibilidade orçamentária.'
								: request.status === 'rejeitada'
									? 'Solicitação não priorizada neste ciclo.'
									: null,
							request.employee.id,
							request.evaluator?.id ?? null,
						],
					)
				}

				const requestItems = requests.map((request, index) => ({
					id: randomUUID(),
					requestId: request.id,
					equipmentId: equipments[index].id,
					quantity: index < 10 ? 3 : 2,
					fulfilledQuantity: index < 10 ? 1 : 0,
				}))
				for (const item of requestItems) {
					await manager.query(
						`INSERT INTO acquisition_request_items (
						id, request_id, equipment_id, quantity, fulfilled_quantity
					) VALUES ($1, $2, $3, $4, $5)`,
						[item.id, item.requestId, item.equipmentId, item.quantity, item.fulfilledQuantity],
					)
				}

				const stockEntries: Array<{
					id: string
					equipment: (typeof equipments)[number]
					supplier: (typeof suppliers)[number]
					employee: (typeof employees)[number]
					unit: (typeof equipmentUnits)[number]
					type: 'compra' | 'envio_manutencao' | 'retorno_manutencao' | 'baixa'
					quantity: number
					note: string
					warrantyExpiresOn: string | null
					registeredAt: string
				}> = Array.from({ length: 10 }, (_, index) => ({
					id: randomUUID(),
					equipment: equipments[index],
					supplier: suppliers[index],
					employee: employees[index],
					unit: equipmentUnits.find(unit => unit.equipmentIndex === index && unit.unitNumber === 2)!,
					type: 'compra',
					quantity: 1,
					note: `Nota fiscal de demonstração NF-${String(26000 + index).padStart(6, '0')}.`,
					warrantyExpiresOn: dateOffset(365 + index),
					registeredAt: timestampOffset(-24 + index),
				}))
				const maintenanceEquipment = equipments[10]
				const maintenanceUnit = equipmentUnits.find(
					unit => unit.equipmentIndex === 10 && unit.unitNumber === 3,
				)!
				stockEntries.push(
					{
						id: randomUUID(),
						equipment: maintenanceEquipment,
						supplier: suppliers[10],
						employee: employees[10],
						unit: maintenanceUnit,
						type: 'envio_manutencao',
						quantity: 1,
						note: 'Envio preventivo para revisão elétrica e calibração.',
						warrantyExpiresOn: null,
						registeredAt: timestampOffset(-12),
					},
					{
						id: randomUUID(),
						equipment: maintenanceEquipment,
						supplier: suppliers[10],
						employee: employees[11],
						unit: maintenanceUnit,
						type: 'retorno_manutencao',
						quantity: 1,
						note: 'Retorno após revisão e teste de carga aprovados.',
						warrantyExpiresOn: null,
						registeredAt: timestampOffset(-8),
					},
					{
						id: randomUUID(),
						equipment: equipments[11],
						supplier: suppliers[11],
						employee: employees[9],
						unit: equipmentUnits.find(unit => unit.equipmentIndex === 11 && unit.unitNumber === 4)!,
						type: 'baixa',
						quantity: 1,
						note: 'Baixa permanente após avaliação técnica e dano estrutural.',
						warrantyExpiresOn: null,
						registeredAt: timestampOffset(-6),
					},
				)
				for (const entry of stockEntries) {
					await manager.query(
						`INSERT INTO stock_entries (
						id, equipment_id, entry_type, quantity, supplier_name, reference_note,
						responsible_id, registered_at, supplier_id, warranty_expires_on,
						responsible_employee_id
					) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
						[
							entry.id,
							entry.equipment.id,
							entry.type,
							entry.quantity,
							entry.supplier.name,
							entry.note,
							ADMIN_USER_ID,
							entry.registeredAt,
							entry.supplier.id,
							entry.warrantyExpiresOn,
							entry.employee.id,
						],
					)
					await manager.query(
						'INSERT INTO stock_entry_units (stock_entry_id, equipment_unit_id) VALUES ($1, $2)',
						[entry.id, entry.unit.id],
					)
				}
				for (const [index, entry] of stockEntries.slice(0, 10).entries()) {
					await manager.query(
						`INSERT INTO stock_entry_request_items (stock_entry_id, request_item_id, quantity)
					VALUES ($1, $2, 1)`,
						[entry.id, requestItems[index].id],
					)
				}

				for (const [index, entry] of stockEntries.slice(0, 10).entries()) {
					const paid = index < 5
					await manager.query(
						`INSERT INTO financial_titles (
						id, title_type, description, amount, due_date, status, created_at,
						installment_number, paid_on, stock_entry_id, supplier_id
					) VALUES ($1, 'pagar', $2, $3, $4, $5, $6, 1, $7, $8, $9)`,
						[
							randomUUID(),
							`Compra de ${entry.equipment.name} — ${entry.supplier.name}`,
							entry.equipment.dailyRate * 18,
							dateOffset(paid ? -3 : 15 + index),
							paid ? 'quitado' : 'aberto',
							timestampOffset(-20 + index),
							paid ? dateOffset(-2) : null,
							entry.id,
							entry.supplier.id,
						],
					)
				}
				for (let index = 0; index < 10; index++) {
					const paid = index < 4
					await manager.query(
						`INSERT INTO financial_titles (
						id, title_type, description, amount, due_date, status, created_at,
						installment_number, paid_on, stock_entry_id, supplier_id
					) VALUES ($1, 'receber', $2, $3, $4, $5, $6, 1, $7, NULL, NULL)`,
						[
							randomUUID(),
							`Serviço de locação corporativa — ${customers[index].name}`,
							450 + index * 75,
							dateOffset(paid ? -2 : 8 + index),
							paid ? 'quitado' : 'aberto',
							timestampOffset(-12 + index),
							paid ? dateOffset(-1) : null,
						],
					)
				}

				const rentals = customers.map((customer, index) => {
					const completed = index >= 8
					const pickupOffset = completed ? -35 + index : -4 + index
					const expectedReturnOffset = completed ? pickupOffset + 6 : 8 + index
					const actualReturnOffset = completed ? pickupOffset + 7 : null
					const equipment = equipments[index]
					const totalCents = Math.round(equipment.dailyRate * 6 * 100)
					return {
						id: randomUUID(),
						customer,
						employee: employees[index],
						equipment,
						unit: equipmentUnits.find(unit => unit.equipmentIndex === index && unit.unitNumber === 1)!,
						status: completed ? 'concluida' : 'pendente',
						pickupDate: dateOffset(pickupOffset),
						expectedReturnDate: dateOffset(expectedReturnOffset),
						actualReturnDate: actualReturnOffset === null ? null : dateOffset(actualReturnOffset),
						promotion: index < 4 ? promotions[index] : null,
						totalCents,
						condition: index === 9 ? 'danificado' : completed ? 'bom' : null,
					}
				})
				for (const [index, rental] of rentals.entries()) {
					await manager.query(
						`INSERT INTO rentals (
						id, customer_id, employee_id, created_by_user_id, pickup_date,
						expected_return_date, actual_return_date, status, created_at,
						promotion_id, total_cents, returned_by_employee_id
					) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
						[
							rental.id,
							rental.customer.id,
							rental.employee.id,
							ADMIN_USER_ID,
							rental.pickupDate,
							rental.expectedReturnDate,
							rental.actualReturnDate,
							rental.status,
							timestampOffset(-16 + index),
							rental.promotion?.id ?? null,
							rental.totalCents,
							rental.status === 'concluida' ? employees[(index + 1) % employees.length].id : null,
						],
					)
					const returnedGood = rental.condition === 'bom' ? 1 : 0
					const returnedDamaged = rental.condition === 'danificado' ? 1 : 0
					const rentalItemId = randomUUID()
					await manager.query(
						`INSERT INTO rental_items (
						id, rental_id, equipment_id, quantity, condition_on_return,
						returned_good_quantity, returned_damaged_quantity
					) VALUES ($1, $2, $3, 1, $4, $5, $6)`,
						[
							rentalItemId,
							rental.id,
							rental.equipment.id,
							rental.condition,
							returnedGood,
							returnedDamaged,
						],
					)
					await manager.query(
						`INSERT INTO rental_item_units (rental_item_id, equipment_unit_id, returned_condition)
					VALUES ($1, $2, $3)`,
						[rentalItemId, rental.unit.id, rental.condition],
					)
					for (let installment = 1; installment <= 2; installment++) {
						const paidOn = rental.status === 'concluida' && installment === 1
							? dateOffset(-1)
							: null
						await manager.query(
							`INSERT INTO rental_receivables (
							rental_id, installment, due_date, amount_cents, paid_on
						) VALUES ($1, $2, $3, $4, $5)`,
							[
								rental.id,
								installment,
								dateOffset(rental.status === 'concluida' ? -2 + installment : 10 + index + installment),
								Math.floor(rental.totalCents / 2) + (installment === 2 ? rental.totalCents % 2 : 0),
								paidOn,
							],
						)
					}
				}

				const counts = await manager.query(
					`${seedTables.map(table =>
						`SELECT '${table}' AS table_name, count(*)::int AS count FROM ${table}`,
					).join('\nUNION ALL\n')} ORDER BY table_name`,
				) as Array<{
					table_name: string
					count: number
				}>
				const underfilled = counts.filter(row => row.count < 10)
				if (underfilled.length) {
					throw new Error(`Massa incompleta: ${underfilled.map(row => row.table_name).join(', ')}`)
				}
				const remainingUsers = await manager.query(
					'SELECT id FROM users ORDER BY id',
				) as Array<{ id: string }>
				if (remainingUsers.length !== 1 || remainingUsers[0].id !== ADMIN_USER_ID) {
					throw new Error('A massa não preservou somente o administrador esperado.')
				}
				if (dryRun) throw new SeedDryRunComplete()
				return counts
			})
		}
		catch (error) {
			if (!dryRun || !(error instanceof SeedDryRunComplete)) throw error
			console.info('Dry-run validado; a transação foi revertida sem alterar os dados.')
			return
		}
		console.info('Massa de desenvolvimento criada; tabelas de negócio com pelo menos 10 registros:')
		for (const row of counts) console.info(`${row.table_name}: ${row.count}`)
		console.info('users: 1 administrador preservado; roles e permissions preservadas.')
	}
	finally {
		await TypeORMDataSource.destroy()
	}
}

await seed()
