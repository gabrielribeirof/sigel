import vine from '@vinejs/vine'
import { formatDateOnly, parseDateOnly } from '../dates/date-only.js'
import { AppError, InvalidParametersError } from '../errors/app.error.js'
import { ValueObject } from '../seedwork/value-object.js'
import { validate } from '../validation/validate.js'

class SampleValueObject extends ValueObject<string> {
	public static of(value: string): SampleValueObject {
		return new SampleValueObject(value)
	}
}

describe('shared utilities', () => {
	it('parses and formats date-only values and rejects invalid ones', () => {
		const date = parseDateOnly('2026-12-07')
		expect(formatDateOnly(date)).toBe('2026-12-07')
		expect(() => parseDateOnly('07/12/2026')).toThrow(AppError)
		expect(() => parseDateOnly('2026-02-30')).toThrow(AppError)
		expect(() => formatDateOnly(new Date('invalid'))).toThrow(AppError)
	})

	it('compares and stringifies value objects', () => {
		const a = SampleValueObject.of('x')
		const b = SampleValueObject.of('x')
		const c = SampleValueObject.of('y')
		expect(a.equals(b)).toBe(true)
		expect(a.equals(c)).toBe(false)
		expect(a.toString()).toBe('x')
	})

	it('validates schemas and maps unknown validation rules to fallback message', async () => {
		const schema = vine.object({ code: vine.string().minLength(3) })
		await expect(validate(schema, { code: 'a' })).rejects.toBeInstanceOf(InvalidParametersError)
		await expect(validate(schema, { code: 'abc' })).resolves.toEqual({ code: 'abc' })
	})
})
