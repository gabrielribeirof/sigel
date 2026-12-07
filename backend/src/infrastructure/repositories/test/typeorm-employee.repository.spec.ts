import { jest } from '@jest/globals'
import type { Repository } from 'typeorm'
import { EmployeeTypeormEntity } from '../../../config/typeorm/entities/employee.typeorm-entity.js'
import { TypeORMEmployeeRepository } from '../typeorm/employee.repository.js'

describe('TypeORMEmployeeRepository', () => {
	it.each([true, false])('checks the linked account and employee termination state: %s', async (active) => {
		const query = jest.fn().mockResolvedValue([{ active }])
		const manager = { query }
		const repository = { manager } as unknown as Repository<EmployeeTypeormEntity>
		const sut = new TypeORMEmployeeRepository(repository)

		await expect(sut.hasActiveEmployeeForUser('user-id')).resolves.toBe(active)
		expect(query).toHaveBeenCalledWith(
			expect.stringContaining('account.active = true'),
			['user-id'],
		)
		expect(query.mock.calls[0][0]).toContain('employee.termination_date IS NULL')
	})
})
