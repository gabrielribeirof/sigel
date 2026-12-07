import { RoleService } from '../role.service.js'
import { UserService } from '../user.service.js'
import { InMemoryRoleRepository } from '../../infrastructure/repositories/in-memory/in-memory-role.repository.js'
import { InMemoryUserRepository } from '../../infrastructure/repositories/in-memory/in-memory-user.repository.js'
import { FakePasswordHasher } from '../../infrastructure/providers/password-hasher/fake.password-hasher.js'

describe('UserService', () => {
	it('should create, authenticate, update and delete a user using injected fakes', async () => {
		const users = new InMemoryUserRepository()
		const roles = new InMemoryRoleRepository()
		const passwords = new FakePasswordHasher()
		const sut = new UserService(users, roles, passwords)
		const role = await new RoleService(roles).create('Administrator')

		const created = await sut.create({
			email: 'admin@example.com',
			password: 'strong-password',
			roleId: role.id,
			employeeId: null,
		})
		expect(created.password.value).toBe('fake:strong-password')
		expect(await sut.authenticate('admin@example.com', 'strong-password')).toBe(created)

		const updated = await sut.update(created.id, {
			email: 'updated@example.com',
			password: 'new-password',
		})
		expect(updated.email).toBe('updated@example.com')
		expect(await sut.authenticate('updated@example.com', 'new-password')).toBe(updated)

		await sut.delete(created.id)
		expect(await sut.findById(created.id)).toBeNull()
	})

	it('should not create users with duplicate emails or unknown roles', async () => {
		const users = new InMemoryUserRepository()
		const roles = new InMemoryRoleRepository()
		const sut = new UserService(users, roles, new FakePasswordHasher())
		const role = await new RoleService(roles).create('Administrator')
		await sut.create({
			email: 'admin@example.com',
			password: 'password',
			roleId: role.id,
			employeeId: null,
		})

		await expect(sut.create({
			email: 'ADMIN@example.com',
			password: 'password',
			roleId: role.id,
			employeeId: null,
		})).rejects.toThrow('E-mail de usuário já cadastrado.')
		await expect(sut.create({
			email: 'other@example.com',
			password: 'password',
			roleId: '01900000-0000-7000-8000-000000000099',
			employeeId: null,
		})).rejects.toThrow('Perfil de acesso não encontrado.')
		expect(await sut.authenticate('admin@example.com', 'wrong')).toBeNull()
	})

	it('protects master user, validates missing refs, and revokes tokens on deactivation', async () => {
		const { MASTER_USER_ID, User } = await import('../../domain/user/user.js')
		const { Identifier } = await import('../../domain/shared/identifier.js')
		const { Password } = await import('../../domain/user/password.js')
		const { AuthToken } = await import('../../domain/auth/auth-token.js')
		const { InMemoryAuthTokenRepository } = await import(
			'../../infrastructure/repositories/in-memory/in-memory-auth-token.repository.js',
		)

		const users = new InMemoryUserRepository()
		const roles = new InMemoryRoleRepository()
		const tokens = new InMemoryAuthTokenRepository()
		const passwords = new FakePasswordHasher()
		const sut = new UserService(users, roles, passwords, tokens)
		const role = await new RoleService(roles).create('Admin')

		const master = User.reconstitute({
			id: Identifier.from(MASTER_USER_ID),
			email: 'master@example.com',
			password: await Password.create('secret123', passwords),
			roleId: Identifier.from(role.id),
			employeeId: null,
			active: true,
			createdAt: new Date(),
			updatedAt: new Date(),
		})
		await users.save(master)

		const updatedMaster = await sut.update(MASTER_USER_ID, { employeeId: '01900000-0000-7000-8000-000000000044' })
		expect(updatedMaster.employeeId?.value).toBe('01900000-0000-7000-8000-000000000044')
		await expect(sut.update(MASTER_USER_ID, { active: false })).rejects.toMatchObject({ statusCode: 409 })
		await expect(sut.delete(MASTER_USER_ID)).rejects.toMatchObject({ statusCode: 409 })
		await expect(sut.update('01900000-0000-7000-8000-000000000099', { active: false }))
			.rejects.toThrow('Usuário não encontrado.')

		const user = await sut.create({
			email: 'op@example.com',
			password: 'secret123',
			roleId: role.id,
			employeeId: '01900000-0000-7000-8000-000000000055',
		})
		expect(await sut.findAll()).toHaveLength(2)

		await expect(sut.update(user.id, { roleId: '01900000-0000-7000-8000-000000000099' }))
			.rejects.toThrow('Perfil de acesso não encontrado.')

		const token = AuthToken.create({
			userId: user.id,
			type: 'access',
			tokenHash: 'hash-1',
			expiresAt: new Date(Date.now() + 60_000),
		})
		await tokens.save(token)

		const deactivated = await sut.update(user.id, {
			employeeId: null,
			active: false,
		})
		expect(deactivated.active).toBe(false)
		expect(await tokens.findActiveByUser(user.id.value)).toHaveLength(0)
	})
})
