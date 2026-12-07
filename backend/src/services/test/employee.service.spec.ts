import { EmployeeService } from '../employee.service.js'
import {
	InMemoryEmployeeRepository,
} from '../../infrastructure/repositories/in-memory/in-memory-employee.repository.js'

describe('EmployeeService', () => {
	it('reports whether a user is linked to an active employee', async () => {
		const activeService = new EmployeeService(new InMemoryEmployeeRepository())
		const activeUserId = '01900000-0000-7000-8000-000000000101'
		const terminatedUserId = '01900000-0000-7000-8000-000000000102'
		await activeService.create({
			registration: 'REG-ACTIVE',
			name: 'Funcionária Ativa',
			sector: 'administrative',
			admissionDate: new Date('2024-01-01'),
			terminationDate: null,
			userId: activeUserId,
		})
		const terminatedService = new EmployeeService(new InMemoryEmployeeRepository())
		await terminatedService.create({
			registration: 'REG-TERMINATED',
			name: 'Funcionário Desligado',
			sector: 'administrative',
			admissionDate: new Date('2024-01-01'),
			terminationDate: new Date('2025-01-01'),
			userId: terminatedUserId,
		})

		await expect(activeService.hasActiveEmployeeForUser(activeUserId)).resolves.toBe(true)
		await expect(terminatedService.hasActiveEmployeeForUser(terminatedUserId)).resolves.toBe(false)
		await expect(activeService.hasActiveEmployeeForUser('01900000-0000-7000-8000-000000000103'))
			.resolves.toBe(false)
	})

	it('should persist and update employees', async () => {
		const repository = new InMemoryEmployeeRepository()
		const sut = new EmployeeService(repository)
		const employee = await sut.create({
			registration: 'REG-1',
			name: 'Ada Lovelace',
			sector: 'administrative',
			admissionDate: new Date('2024-01-01'),
			terminationDate: null,
			userId: null,
		})

		await sut.update(employee.id, { name: 'Grace Hopper' })
		expect((await sut.findById(employee.id))?.name).toBe('Grace Hopper')
		await sut.delete(employee.id)
		expect(await sut.findById(employee.id)).toBeNull()
	})

	it('should not create duplicate registrations or update missing employees', async () => {
		const repository = new InMemoryEmployeeRepository()
		const sut = new EmployeeService(repository)
		const input = {
			registration: 'REG-1',
			name: 'Ada Lovelace',
			sector: 'administrative' as const,
			admissionDate: new Date('2024-01-01'),
			terminationDate: null,
			userId: null,
		}
		await sut.create(input)
		await expect(sut.create(input)).rejects.toThrow('Matrícula de funcionário já cadastrada.')
		await expect(sut.update('01900000-0000-7000-8000-000000000099', { name: 'Nobody' }))
			.rejects.toThrow('Funcionário não encontrado.')
	})
})
