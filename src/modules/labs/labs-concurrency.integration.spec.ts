import { CreateInitialSchema20260921200000 } from '../../database/migrations/20260921200000-create-initial-schema'
import { CreateBlocks20261026023000 } from '../../database/migrations/20261026023000-create-blocks'
import { AddLabSubnetOverlapConstraint20261026024500 } from '../../database/migrations/20261026024500-add-lab-subnet-overlap-constraint'
import { CreateAuditLogs20261026030000 } from '../../database/migrations/20261026030000-create-audit-logs'
import { PreserveLabSubnetHostAddress20261026031500 } from '../../database/migrations/20261026031500-preserve-lab-subnet-host-address'
import { AdministrativeLifecycleAndLabAssignments20261130120000 } from '../../database/migrations/20261130120000-administrative-lifecycle-and-lab-assignments'
import { randomUUID } from 'crypto'
import { jest } from '@jest/globals'
import { DataSource } from 'typeorm'
import { User, UserRole } from '../../database/entities/user.entity'
import { Block } from '../../database/entities/block.entity'
import { Lab, LabStatus } from '../../database/entities/lab.entity'
import { LabsService } from './labs.service'

// Opt in only to an explicitly disposable local database; no application .env.
const testUrl = process.env.LABGUARD_ISOLATED_TEST_URL
const describePostgres = testUrl ? describe : describe.skip

describePostgres('Lab operation locking with PostgreSQL', () => {
  let dataSource: DataSource
  let labs: Lab[]
  const schema = `locking_test_${randomUUID().replaceAll('-', '')}`

  beforeAll(async () => {
    const url = new URL(testUrl!)
    if (!['localhost', '127.0.0.1'].includes(url.hostname) || !url.pathname.endsWith('_test')) throw new Error('Use an explicitly disposable local database ending in _test')
    dataSource = new DataSource({
      type: 'postgres',
      url: testUrl,
      schema,
      extra: { options: `-c search_path=${schema},public` },
      entities: [Lab, Block, User],
      migrations: [
        CreateInitialSchema20260921200000,
        CreateBlocks20261026023000,
        AddLabSubnetOverlapConstraint20261026024500,
        CreateAuditLogs20261026030000,
        PreserveLabSubnetHostAddress20261026031500,
        AdministrativeLifecycleAndLabAssignments20261130120000,
      ],
      synchronize: false,
      connectTimeoutMS: 3000,
    })
    await dataSource.initialize()
    await dataSource.query(`CREATE SCHEMA "${schema}"`)
    await dataSource.runMigrations()
    labs = await dataSource.getRepository(Lab).save([
      { name: 'Locking lab A', subnet: '10.240.1.0/24', status: LabStatus.LIBERADO, blockId: null },
      { name: 'Locking lab B', subnet: '10.240.2.0/24', status: LabStatus.LIBERADO, blockId: null },
    ])
  })

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource.query(`DROP SCHEMA "${schema}" CASCADE`)
      await dataSource.destroy()
    }
  })

  it('holds the row lock across SSH observation, rejects conflicting operations from another service, and releases it afterwards', async () => {
    const lab = labs[0]
    const actor = { id: '0aabce83-c7eb-4df6-a509-5722fc599339', username: 'test', role: UserRole.ADMIN }
    let release!: () => void
    let started!: () => void
    const waitForRelease = new Promise<void>((resolve) => {
      release = resolve
    })
    const waitForStart = new Promise<void>((resolve) => {
      started = resolve
    })
    const observer = jest.fn(async (subnet: string) => ({ status: labs.find((value) => value.subnet === subnet)!.status, error: null }))
    observer.mockImplementationOnce(async () => {
      started()
      await waitForRelease
      return { status: lab.status, error: null }
    })
    const firewall = { observeSubnet: observer, blockInternet: jest.fn(), unblockInternet: jest.fn() }
    const audit = { record: jest.fn(async () => undefined) }
    const service = () => new LabsService(dataSource.getRepository(Lab), dataSource.getRepository(Block), dataSource, firewall as never, {} as never, audit as never)
    const firstService = service()
    const secondService = service()
    const pending = firstService.reconcileFirewall(lab.id, actor, 'first')

    try {
      await waitForStart
      const conflict = { status: 409, response: { code: 'LAB_OPERATION_IN_PROGRESS' } }
      await expect(secondService.reconcileFirewall(lab.id, actor, 'second')).rejects.toMatchObject(conflict)
      await expect(secondService.updateStatus(lab.id, { status: LabStatus.BLOQUEADO }, actor, 'block')).rejects.toMatchObject(conflict)
      await expect(secondService.updateStatus(lab.id, { status: LabStatus.LIBERADO }, actor, 'unblock')).rejects.toMatchObject(conflict)
      await expect(secondService.update(lab.id, { name: 'must not persist' }, actor, 'update')).rejects.toMatchObject(conflict)
      await expect(secondService.reconcileFirewall(labs[1].id, actor, 'other-lab')).resolves.toMatchObject({ success: true, changeApplied: false })
      expect(firewall.blockInternet).not.toHaveBeenCalled()
      expect(firewall.unblockInternet).not.toHaveBeenCalled()
    } finally {
      release()
      await pending
    }

    await expect(secondService.reconcileFirewall(lab.id, actor, 'after-release')).resolves.toMatchObject({ success: true, changeApplied: false })
    expect(await dataSource.getRepository(Lab).findOneByOrFail({ id: lab.id })).toMatchObject({ name: lab.name, status: lab.status, subnet: lab.subnet })
  })

  it('releases the row lock when an operation throws', async () => {
    const lab = labs[0]
    const actor = { id: '0aabce83-c7eb-4df6-a509-5722fc599339', username: 'test', role: UserRole.ADMIN }
    const observer = jest.fn(async () => ({ status: lab.status, error: null }))
    observer.mockRejectedValueOnce(new Error('unexpected test failure'))
    const service = new LabsService(
      dataSource.getRepository(Lab),
      dataSource.getRepository(Block),
      dataSource,
      { observeSubnet: observer } as never,
      {} as never,
      { record: jest.fn(async () => undefined) } as never,
    )

    await expect(service.reconcileFirewall(lab.id, actor, 'failure')).rejects.toThrow('unexpected test failure')
    await expect(service.reconcileFirewall(lab.id, actor, 'retry')).resolves.toMatchObject({ success: true })
  })
})
