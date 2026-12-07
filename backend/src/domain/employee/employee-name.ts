import { AppError } from '../../shared/errors/app.error.js'
import { ValueObject } from '../../shared/seedwork/value-object.js'

export class EmployeeName extends ValueObject<string> {
	private constructor(value: string) {
		super(value)
	}

	public static create(value: string): EmployeeName {
		const normalized = value.trim()
		if (!normalized) throw new AppError('INVALID_PARAMETERS', 'O nome do funcionário é obrigatório.')
		return new EmployeeName(normalized)
	}
}
