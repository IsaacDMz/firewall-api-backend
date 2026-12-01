import { UserRole } from '../../database/entities/user.entity'
import { EntityManager } from 'typeorm'
import { jest } from '@jest/globals'
import { Block } from '../../database/entities/block.entity'
import { BlocksService } from './blocks.service'

const actor = { id: '0aabce83-c7eb-4df6-a509-5722fc599339', username: 'admin', role: UserRole.ADMIN }
const auditService = { record: jest.fn(async () => undefined) }

const block = {
  id: 'faabce83-c7eb-4df6-a509-5722fc599339',
  name: 'Bloco A',
  createdAt: new Date('2026-10-26T00:00:00.000Z'),
}

describe('BlocksService', () => {
  it('creates a block', async () => {
    const blocksRepository = {
      create: jest.fn((data) => data),
      save: jest.fn(async (data: object) => ({ ...block, ...data })),
    }
    const service = new BlocksService(blocksRepository as never, {} as never, auditService as never)

    await expect(service.create({ name: block.name }, actor, '1aabce83-c7eb-4df6-a509-5722fc599339')).resolves.toEqual({
      id: block.id,
      name: block.name,
      createdAt: block.createdAt,
    })
  })

  it('lists blocks ordered by name', async () => {
    const blocksRepository = { find: jest.fn(async () => [block]) }
    const service = new BlocksService(blocksRepository as never, {} as never, auditService as never)

    await expect(service.findAll()).resolves.toHaveLength(1)
    expect(blocksRepository.find).toHaveBeenCalledWith({ order: { name: 'ASC' } })
  })

  it('does not remove a block that is in use by a lab', async () => {
    const blocksRepository = { findOne: jest.fn(async () => block), remove: jest.fn(), manager: {} as EntityManager }
    const labsRepository = { exists: jest.fn(async () => true) }
    Object.assign(blocksRepository.manager, {
      transaction: async (work: (manager: EntityManager) => Promise<unknown>) => work({ getRepository: (entity: unknown) => (entity === Block ? blocksRepository : labsRepository) } as never),
    })
    const service = new BlocksService(blocksRepository as never, labsRepository as never, auditService as never)

    await expect(service.remove(block.id, actor, '1aabce83-c7eb-4df6-a509-5722fc599339')).rejects.toMatchObject({ response: { code: 'BLOCK_IN_USE' } })
    expect(blocksRepository.remove).not.toHaveBeenCalled()
  })
})
