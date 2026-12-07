import type { EntityManager } from 'typeorm'
import { jest } from '@jest/globals'
import { ForbiddenError } from '../../shared/errors/app.error.js'
import { requireActiveEmployee } from '../employee-actor.js'

describe('requireActiveEmployee', () => {
	it('returns the active employee linked to the user', async () => {
		const query = jest.fn().mockResolvedValue([{ id: 'employee-id' }])
		const manager = { query } as unknown as EntityManager

		await expect(requireActiveEmployee(manager, 'user-id')).resolves.toBe('employee-id')
		expect(query).toHaveBeenCalledWith(
			expect.stringContaining('employee.termination_date IS NULL'),
			['user-id'],
		)
		expect(query.mock.calls[0][0]).toContain('account.active = true')
	})

	it('rejects users without an active employee link', async () => {
		const manager = { query: jest.fn().mockResolvedValue([]) } as unknown as EntityManager

		await expect(requireActiveEmployee(manager, 'user-id')).rejects.toBeInstanceOf(ForbiddenError)
	})
})
