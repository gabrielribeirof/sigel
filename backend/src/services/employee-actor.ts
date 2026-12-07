import type { EntityManager } from 'typeorm'
import { ForbiddenError } from '../shared/errors/app.error.js'

export async function requireActiveEmployee(manager: EntityManager, userId: string): Promise<string> {
	const rows = await manager.query(
		`SELECT employee.id
		FROM users account
		JOIN employees employee ON employee.id = account.employee_id
		WHERE account.id = $1 AND account.active = true
			AND employee.termination_date IS NULL`,
		[userId],
	) as Array<{ id: string }>
	if (!rows.length) {
		throw new ForbiddenError('Esta operação exige um usuário vinculado a um funcionário ativo.')
	}
	return rows[0].id
}
