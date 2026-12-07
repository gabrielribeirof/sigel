import { AppError } from '../../shared/errors/app.error.js'
import { ValueObject } from '../../shared/seedwork/value-object.js'

export class PermissionsMask extends ValueObject<bigint> {
	private constructor(value: bigint) {
		super(value)
	}

	public static create(value: bigint = 0n): PermissionsMask {
		if (value < 0n) {
			throw new AppError('INVALID_PARAMETERS', 'A máscara de permissões do perfil não pode ser negativa.')
		}
		return new PermissionsMask(value)
	}

	public grant(bit: bigint | { value: bigint }): PermissionsMask {
		return PermissionsMask.create(this.value | (typeof bit === 'bigint' ? bit : bit.value))
	}

	public revoke(bit: bigint | { value: bigint }): PermissionsMask {
		const value = typeof bit === 'bigint' ? bit : bit.value
		return PermissionsMask.create(this.value & ~value)
	}

	public has(bit: bigint | { value: bigint }): boolean {
		const value = typeof bit === 'bigint' ? bit : bit.value
		return (this.value & value) === value
	}

	public hasAll(...bits: Array<bigint | { value: bigint }>): boolean {
		return bits.every(bit => this.has(bit))
	}

	public hasAny(...bits: Array<bigint | { value: bigint }>): boolean {
		return bits.some(bit => this.has(bit))
	}
}
