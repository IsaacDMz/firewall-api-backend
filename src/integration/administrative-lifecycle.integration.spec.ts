import { randomUUID } from 'crypto'
import { INestApplication, ValidationPipe } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { Test } from '@nestjs/testing'
import { TypeOrmModule } from '@nestjs/typeorm'
import { jest } from '@jest/globals'
import { DataSource } from 'typeorm'
import request from 'supertest'
import * as argon2 from 'argon2'
import { HttpExceptionFilter } from '../common/filters/http-exception.filter'
import { Block } from '../database/entities/block.entity'
import { Lab, LabStatus } from '../database/entities/lab.entity'
import { User, UserRole } from '../database/entities/user.entity'
import { History } from '../database/entities/history.entity'
import { AuditLog } from '../database/entities/audit-log.entity'
import { RefreshSession } from '../database/entities/refresh-session.entity'
import { LabTeacherAssignment } from '../database/entities/lab-teacher-assignment.entity'
import { CreateInitialSchema20260921200000 } from '../database/migrations/20260921200000-create-initial-schema'
import { CreateBlocks20261026023000 } from '../database/migrations/20261026023000-create-blocks'
import { AddLabSubnetOverlapConstraint20261026024500 } from '../database/migrations/20261026024500-add-lab-subnet-overlap-constraint'
import { CreateAuditLogs20261026030000 } from '../database/migrations/20261026030000-create-audit-logs'
import { PreserveLabSubnetHostAddress20261026031500 } from '../database/migrations/20261026031500-preserve-lab-subnet-host-address'
import { AdministrativeLifecycleAndLabAssignments20261130120000 } from '../database/migrations/20261130120000-administrative-lifecycle-and-lab-assignments'
import { AuthModule } from '../modules/auth/auth.module'
import { BlocksModule } from '../modules/blocks/blocks.module'
import { LabsService } from '../modules/labs/labs.service'
import { LabsModule } from '../modules/labs/labs.module'
import { HistoryModule } from '../modules/history/history.module'
import { LabTeacherAssignmentsModule } from '../modules/lab-teacher-assignments/lab-teacher-assignments.module'
import { FirewallService } from '../modules/firewall/firewall.service'
import { FirewallObservation } from '../modules/firewall/firewall.types'

// Explicit opt in only. Never read .env or connect to the application's configured DB.
const testUrl = process.env.LABGUARD_ISOLATED_TEST_URL
const isolated = testUrl ? describe : describe.skip
const entities = [User, Block, Lab, History, AuditLog, RefreshSession, LabTeacherAssignment]
const historicalMigrations = [
  CreateInitialSchema20260921200000,
  CreateBlocks20261026023000,
  AddLabSubnetOverlapConstraint20261026024500,
  CreateAuditLogs20261026030000,
  PreserveLabSubnetHostAddress20261026031500,
]

isolated('Administrative lifecycle with isolated PostgreSQL and real HTTP guards', () => {
  let app: INestApplication
  let db: DataSource
  let admin: User
  let teacher: User
  let other: User
  let inactive: User
  let adminToken: string
  let teacherToken: string
  let teacherRefresh: string
  let otherToken: string
  let block: Block
  let lab: Lab
  let assignmentId: string
  let passwordHash: string
  let sequence = 10
  let legacyLabId: number
  const suffix = randomUUID().slice(0, 8)
  const schema = `implementation_test_${suffix}`
  const schemaOptions = { schema, extra: { options: `-c search_path=${schema},public` } }
  const firewall = {
    observeSubnet: jest.fn(async (): Promise<FirewallObservation> => ({ status: 'liberado', error: null })),
    blockInternet: jest.fn(async () => undefined),
    unblockInternet: jest.fn(async () => undefined),
  }
  const api = () => request(app.getHttpServer())
  const createLab = async (extra: Record<string, unknown> = {}) => {
    const response = await api()
      .post('/api/labs')
      .auth(adminToken, { type: 'bearer' })
      .send({ name: `lab-${suffix}-${sequence}`, subnet: `10.210.${sequence++}.0/24`, status: 'liberado', ...extra })
      .expect(201)
    return response.body as { id: number; name: string; block: { id: string; name: string } | null; subnet: string; status: LabStatus }
  }

  beforeAll(async () => {
    const url = new URL(testUrl!)
    if (!['localhost', '127.0.0.1'].includes(url.hostname) || !url.pathname.endsWith('_test')) throw new Error('Use only an explicitly disposable local database ending in _test')
    const setup = new DataSource({ type: 'postgres', url: testUrl, ...schemaOptions, entities, migrations: historicalMigrations, synchronize: false })
    await setup.initialize()
    await setup.query(`CREATE SCHEMA "${schema}"`)
    await setup.runMigrations()
    const [legacyBlock] = (await setup.query('INSERT INTO blocks(name) VALUES ($1) RETURNING id', [`legacy-${suffix}`])) as { id: string }[]
    const [legacyLab] = (await setup.query('INSERT INTO labs(name,block_id,subnet,status) VALUES ($1,$2,$3,$4) RETURNING id', [`legacy-${suffix}`, legacyBlock.id, '10.211.0.0/24', 'liberado'])) as {
      id: number
    }[]
    legacyLabId = legacyLab.id
    await setup.destroy()
    const migration = new DataSource({
      type: 'postgres',
      url: testUrl,
      ...schemaOptions,
      entities,
      migrations: [...historicalMigrations, AdministrativeLifecycleAndLabAssignments20261130120000],
      synchronize: false,
    })
    await migration.initialize()
    await migration.runMigrations()
    await migration.destroy()

    const module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => ({ auth: { accessSecret: 'test-access-secret-not-used-outside-tests', refreshSecret: 'test-refresh-secret-not-used-outside-tests', accessTtl: '15m', refreshTtl: '7d' } })],
        }),
        TypeOrmModule.forRoot({ type: 'postgres', url: testUrl, ...schemaOptions, entities, synchronize: false }),
        AuthModule,
        BlocksModule,
        LabsModule,
        HistoryModule,
        LabTeacherAssignmentsModule,
      ],
    })
      .overrideProvider(FirewallService)
      .useValue(firewall)
      .compile()
    app = module.createNestApplication()
    app.setGlobalPrefix('api')
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    app.useGlobalFilters(new HttpExceptionFilter())
    await app.init()
    db = app.get(DataSource)
    passwordHash = await argon2.hash('integration-password')
    const users = db.getRepository(User)
    admin = await users.save(users.create({ username: `admin-${suffix}`, email: `admin-${suffix}@example.test`, passwordHash, role: UserRole.ADMIN, isActive: true }))
    teacher = await users.save(users.create({ username: `teacher-${suffix}`, email: `teacher-${suffix}@example.test`, passwordHash, role: UserRole.PROFESSOR, isActive: true }))
    other = await users.save(users.create({ username: `other-${suffix}`, email: `other-${suffix}@example.test`, passwordHash, role: UserRole.PROFESSOR, isActive: true }))
    inactive = await users.save(users.create({ username: `inactive-${suffix}`, email: `inactive-${suffix}@example.test`, passwordHash, role: UserRole.PROFESSOR, isActive: false }))
    const login = async (user: User) =>
      (await api().post('/api/auth/login').send({ email: user.email, password: 'integration-password' }).expect(200)).body as { accessToken: string; refreshToken: string }
    adminToken = (await login(admin)).accessToken
    const teacherTokens = await login(teacher)
    teacherToken = teacherTokens.accessToken
    teacherRefresh = teacherTokens.refreshToken
    otherToken = (await login(other)).accessToken
    block = await db.getRepository(Block).save({ name: `block-${suffix}` })
    lab = await db.getRepository(Lab).save({ name: `assigned-${suffix}`, subnet: '10.212.0.0/24', status: LabStatus.LIBERADO, blockId: block.id })
  }, 30000)

  beforeEach(() => {
    jest.clearAllMocks()
    firewall.observeSubnet.mockResolvedValue({ status: 'liberado', error: null })
  })
  afterAll(async () => {
    if (app) {
      await db.query(`DROP SCHEMA "${schema}" CASCADE`)
      await app.close()
    }
  })

  it('denies the internal route over the public HTTP listener, including user JWTs', async () => {
    await api().get(`/api/internal/firewall/labs/${lab.id}`).expect(401)
    await api().get(`/api/internal/firewall/labs/${lab.id}`).auth(adminToken, { type: 'bearer' }).expect(401)
  })
  it('reads the committed PostgreSQL association without waiting on the SSH caller row lock', async () => {
    const runner = db.createQueryRunner()
    await runner.connect()
    await runner.startTransaction()
    try {
      await runner.manager.getRepository(Lab).findOne({ where: { id: lab.id }, lock: { mode: 'pessimistic_write' } })
      await expect(app.get(LabsService).findFirewallAuthorization(String(lab.id))).resolves.toEqual({ id: lab.id, subnet: lab.subnet, authorized: true })
    } finally {
      await runner.rollbackTransaction()
      await runner.release()
    }
  })
  it('commits a new blocked lab before its independent firewall authorization query', async () => {
    firewall.observeSubnet.mockResolvedValueOnce({ status: 'liberado', error: null }).mockResolvedValueOnce({ status: 'bloqueado', error: null })
    firewall.blockInternet.mockImplementationOnce(async () => {
      const stored = await db.getRepository(Lab).findOneByOrFail({ name: `dynamic-${suffix}` })
      await expect(app.get(LabsService).findFirewallAuthorization(String(stored.id))).resolves.toEqual({ id: stored.id, subnet: stored.subnet, authorized: true })
    })
    await api().post('/api/labs').auth(adminToken, { type: 'bearer' }).send({ name: `dynamic-${suffix}`, subnet: '10.215.0.0/24' }).expect(201)
    expect(firewall.blockInternet).toHaveBeenCalledTimes(1)
  })

  it('preserves the pre-migration lab, association and subnet', async () => {
    expect(await db.getRepository(Lab).findOneByOrFail({ id: legacyLabId })).toMatchObject({ subnet: '10.211.0.0/24', deletedAt: null, updatedBy: null })
  })
  it('registers only inactive professors and rejects inactive login', async () => {
    const response = await api()
      .post('/api/auth/register')
      .send({ username: `public-${suffix}`, email: `public-${suffix}@example.test`, password: 'integration-password' })
      .expect(201)
    expect(response.body).toMatchObject({ role: 'PROFESSOR', isActive: false })
    expect(response.body.passwordHash).toBeUndefined()
    await api()
      .post('/api/auth/login')
      .send({ email: `public-${suffix}@example.test`, password: 'integration-password' })
      .expect(403)
  })
  it('creates and lists a lab without block', async () => {
    const created = await createLab()
    expect(created.block).toBeNull()
    const response = await api().get('/api/labs?withoutBlock=true').auth(teacherToken, { type: 'bearer' }).expect(200)
    expect(response.body).toContainEqual(created)
    expect(response.body.every((row: { block: unknown }) => row.block === null)).toBe(true)
  })
  it('creates a lab with block and filters it', async () => {
    const created = await createLab({ blockId: block.id })
    expect(created.block).toEqual({ id: block.id, name: block.name })
    const response = await api().get(`/api/labs?blockId=${block.id}`).auth(teacherToken, { type: 'bearer' }).expect(200)
    expect(response.body).toContainEqual(created)
  })
  it('removes and restores the block association and records update authorship/time', async () => {
    const before = await db.getRepository(Lab).findOneByOrFail({ id: lab.id })
    await api()
      .patch(`/api/labs/${lab.id}`)
      .auth(adminToken, { type: 'bearer' })
      .send({ blockId: null })
      .expect(200)
      .expect(({ body }) => expect(body.block).toBeNull())
    const updated = await db.getRepository(Lab).findOneByOrFail({ id: lab.id })
    expect(updated.updatedBy).toBe(admin.id)
    expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(before.updatedAt.getTime())
    await api().patch(`/api/labs/${lab.id}`).auth(adminToken, { type: 'bearer' }).send({ blockId: block.id }).expect(200)
  })
  it('rejects contradictory block filters', async () => {
    await api().get(`/api/labs?blockId=${block.id}&withoutBlock=true`).auth(adminToken, { type: 'bearer' }).expect(400)
  })
  it.each(['updatedBy', 'deletedBy', 'updated_by', 'deleted_by'])('rejects forged %s in administrative lab input', async (field) => {
    await api()
      .patch(`/api/labs/${lab.id}`)
      .auth(adminToken, { type: 'bearer' })
      .send({ [field]: other.id })
      .expect(400)
  })
  it('allows administrators to block and release any lab without assignment', async () => {
    await api().patch(`/api/labs/${lab.id}/status`).auth(adminToken, { type: 'bearer' }).send({ status: 'bloqueado' }).expect(200)
    await api().patch(`/api/labs/${lab.id}/status`).auth(adminToken, { type: 'bearer' }).send({ status: 'liberado' }).expect(200)
    expect(firewall.blockInternet).toHaveBeenCalledTimes(1)
    expect(firewall.unblockInternet).toHaveBeenCalledTimes(1)
  })
  it.each(['bloqueado', 'liberado'])('denies an unassigned professor setting %s including no-op', async (status) => {
    await api()
      .patch(`/api/labs/${lab.id}/status`)
      .auth(teacherToken, { type: 'bearer' })
      .send({ status })
      .expect(403)
      .expect(({ body }) => expect(body.code).toBe('LAB_ACCESS_DENIED'))
    expect(firewall.blockInternet).not.toHaveBeenCalled()
    expect(firewall.unblockInternet).not.toHaveBeenCalled()
  })
  it.each(['firewall-status', 'firewall-reconcile'])('denies unassigned %s without SSH', async (route) => {
    const call = route === 'firewall-status' ? api().get(`/api/labs/${lab.id}/${route}`) : api().post(`/api/labs/${lab.id}/${route}`).send({})
    await call.auth(teacherToken, { type: 'bearer' }).expect(403)
    expect(firewall.observeSubnet).not.toHaveBeenCalled()
  })
  it('prevents firewall bypass via administrative lab update', async () => {
    await api().patch(`/api/labs/${lab.id}`).auth(teacherToken, { type: 'bearer' }).send({ subnet: '10.213.0.0/24' }).expect(403)
    expect(firewall.blockInternet).not.toHaveBeenCalled()
  })
  it('rejects professor assignment management', async () => {
    await api().post('/api/lab-teacher-assignments').auth(teacherToken, { type: 'bearer' }).send({ labId: lab.id, teacherId: teacher.id }).expect(403)
    await api().get('/api/lab-teacher-assignments').auth(teacherToken, { type: 'bearer' }).expect(403)
    await api().delete(`/api/lab-teacher-assignments/${randomUUID()}`).auth(teacherToken, { type: 'bearer' }).expect(403)
  })
  it.each(['admin', 'inactive'])('rejects assignment to %s', async (kind) => {
    await api()
      .post('/api/lab-teacher-assignments')
      .auth(adminToken, { type: 'bearer' })
      .send({ labId: lab.id, teacherId: kind === 'admin' ? admin.id : inactive.id })
      .expect(409)
      .expect(({ body }) => expect(body.code).toBe('TEACHER_NOT_ELIGIBLE'))
  })
  it('creates assignment with real actor and date, without sensitive user fields', async () => {
    const response = await api().post('/api/lab-teacher-assignments').auth(adminToken, { type: 'bearer' }).send({ labId: lab.id, teacherId: teacher.id }).expect(201)
    assignmentId = response.body.id
    expect(response.body).toEqual({
      id: expect.any(String),
      lab: { id: lab.id, name: lab.name },
      teacher: { id: teacher.id, username: teacher.username },
      assignedAt: expect.any(String),
      assignedBy: { id: admin.id, username: admin.username },
      status: 'active',
      removedAt: null,
      removedBy: null,
    })
  })
  it('rejects duplicate active assignments with controlled conflict', async () => {
    await api()
      .post('/api/lab-teacher-assignments')
      .auth(adminToken, { type: 'bearer' })
      .send({ labId: lab.id, teacherId: teacher.id })
      .expect(409)
      .expect(({ body }) => expect(body.code).toBe('ASSIGNMENT_ALREADY_EXISTS'))
  })
  it('enforces active uniqueness during concurrent requests', async () => {
    const attempts = await Promise.all([1, 2].map(() => api().post('/api/lab-teacher-assignments').auth(adminToken, { type: 'bearer' }).send({ labId: lab.id, teacherId: other.id })))
    expect(attempts.map((response) => response.status).sort()).toEqual([201, 409])
    expect(await db.getRepository(LabTeacherAssignment).countBy({ labId: lab.id, teacherId: other.id })).toBe(1)
  })
  it('allows assigned professor block, release, observation and reconciliation', async () => {
    await api().patch(`/api/labs/${lab.id}/status`).auth(teacherToken, { type: 'bearer' }).send({ status: 'bloqueado' }).expect(200)
    await api().patch(`/api/labs/${lab.id}/status`).auth(teacherToken, { type: 'bearer' }).send({ status: 'liberado' }).expect(200)
    await api().get(`/api/labs/${lab.id}/firewall-status`).auth(teacherToken, { type: 'bearer' }).expect(200)
    await api().post(`/api/labs/${lab.id}/firewall-reconcile`).auth(teacherToken, { type: 'bearer' }).send({}).expect(200)
    expect((await db.getRepository(Lab).findOneByOrFail({ id: lab.id })).updatedBy).toBe(teacher.id)
  })
  it('revokes assignment and immediately denies all subsequent firewall operations', async () => {
    await api().delete(`/api/lab-teacher-assignments/${assignmentId}`).auth(adminToken, { type: 'bearer' }).expect(204)
    for (const status of ['bloqueado', 'liberado']) await api().patch(`/api/labs/${lab.id}/status`).auth(teacherToken, { type: 'bearer' }).send({ status }).expect(403)
    await api().post(`/api/labs/${lab.id}/firewall-reconcile`).auth(teacherToken, { type: 'bearer' }).expect(403)
    await api().get(`/api/labs/${lab.id}/firewall-status`).auth(teacherToken, { type: 'bearer' }).expect(403)
    const row = await db.getRepository(LabTeacherAssignment).findOneByOrFail({ id: assignmentId })
    expect(row.removedBy).toBe(admin.id)
    expect(row.removedAt).toBeInstanceOf(Date)
    expect(firewall.observeSubnet).not.toHaveBeenCalled()
  })
  it('returns removed history filtered by lab and teacher, and creates a new row on reassignment', async () => {
    const response = await api().get(`/api/lab-teacher-assignments?labId=${lab.id}&teacherId=${teacher.id}&status=removed`).auth(adminToken, { type: 'bearer' }).expect(200)
    expect(response.body).toHaveLength(1)
    expect(response.body[0]).toMatchObject({ id: assignmentId, status: 'removed', removedBy: { id: admin.id, username: admin.username } })
    const created = await api().post('/api/lab-teacher-assignments').auth(adminToken, { type: 'bearer' }).send({ labId: lab.id, teacherId: teacher.id }).expect(201)
    expect(created.body.id).not.toBe(assignmentId)
  })
  it('supports many labs per teacher and many teachers per lab', async () => {
    const secondLab = await createLab()
    await api().post('/api/lab-teacher-assignments').auth(adminToken, { type: 'bearer' }).send({ labId: secondLab.id, teacherId: teacher.id }).expect(201)
    const response = await api().get(`/api/lab-teacher-assignments?teacherId=${teacher.id}`).auth(adminToken, { type: 'bearer' }).expect(200)
    expect(response.body).toHaveLength(2)
    expect(await db.getRepository(LabTeacherAssignment).countBy({ labId: lab.id })).toBe(3)
  })
  it('blocks lab deletion for a stored blocking policy without SSH changes', async () => {
    const created = await createLab({ status: 'bloqueado' })
    firewall.blockInternet.mockClear()
    await api()
      .delete(`/api/labs/${created.id}`)
      .auth(adminToken, { type: 'bearer' })
      .expect(409)
      .expect(({ body }) => expect(body.code).toBe('LAB_BLOCKING_POLICY_ACTIVE'))
    expect(firewall.observeSubnet).not.toHaveBeenCalled()
    expect(firewall.blockInternet).not.toHaveBeenCalled()
    expect(firewall.unblockInternet).not.toHaveBeenCalled()
  })
  it.each(['blocked', 'unknown'])('blocks deletion if remote state is %s', async (kind) => {
    const created = await createLab()
    firewall.observeSubnet.mockResolvedValue(kind === 'blocked' ? { status: 'bloqueado', error: null } : { status: 'desconhecido', error: { message: 'Unknown', code: 'FIREWALL_STATE_UNKNOWN' } })
    await api()
      .delete(`/api/labs/${created.id}`)
      .auth(adminToken, { type: 'bearer' })
      .expect(kind === 'blocked' ? 409 : 502)
    expect(firewall.unblockInternet).not.toHaveBeenCalled()
  })
  it('blocks deleting a block with live labs', async () => {
    await api()
      .delete(`/api/blocks/${block.id}`)
      .auth(adminToken, { type: 'bearer' })
      .expect(409)
      .expect(({ body }) => expect(body.code).toBe('BLOCK_IN_USE'))
  })
  it('soft deletes lab and preserves history and assignment references', async () => {
    const histories = await db.getRepository(History).countBy({ labId: lab.id })
    await api().delete(`/api/labs/${lab.id}`).auth(adminToken, { type: 'bearer' }).expect(204)
    expect(await db.getRepository(Lab).findOneBy({ id: lab.id })).toBeNull()
    expect(await db.getRepository(Lab).findOne({ where: { id: lab.id }, withDeleted: true })).toMatchObject({ deletedAt: expect.any(Date), deletedBy: admin.id, updatedBy: admin.id })
    expect(await db.getRepository(History).countBy({ labId: lab.id })).toBe(histories)
    const assignments = await api().get(`/api/lab-teacher-assignments?labId=${lab.id}&status=all`).auth(adminToken, { type: 'bearer' }).expect(200)
    expect(assignments.body).toHaveLength(3)
    expect(assignments.body[0].lab.id).toBe(lab.id)
    await api().patch(`/api/labs/${lab.id}`).auth(adminToken, { type: 'bearer' }).send({ name: 'changed' }).expect(404)
    await api().patch(`/api/labs/${lab.id}/status`).auth(adminToken, { type: 'bearer' }).send({ status: 'bloqueado' }).expect(404)
    await api().post('/api/lab-teacher-assignments').auth(adminToken, { type: 'bearer' }).send({ labId: lab.id, teacherId: teacher.id }).expect(404)
  })
  it('soft deletes unreferenced block and refuses reuse or changes', async () => {
    // Detach remaining live lab(s) through actual endpoints.
    const active = await db.getRepository(Lab).findBy({ blockId: block.id })
    for (const row of active) await api().patch(`/api/labs/${row.id}`).auth(adminToken, { type: 'bearer' }).send({ blockId: null }).expect(200)
    await api().delete(`/api/blocks/${block.id}`).auth(adminToken, { type: 'bearer' }).expect(204)
    expect(await db.getRepository(Block).findOne({ where: { id: block.id }, withDeleted: true })).toMatchObject({ deletedBy: admin.id, updatedBy: admin.id, deletedAt: expect.any(Date) })
    await api().get(`/api/blocks/${block.id}`).auth(adminToken, { type: 'bearer' }).expect(404)
    await api().patch(`/api/blocks/${block.id}`).auth(adminToken, { type: 'bearer' }).send({ name: 'changed' }).expect(404)
    await api()
      .post('/api/labs')
      .auth(adminToken, { type: 'bearer' })
      .send({ name: `bad-${suffix}`, subnet: '10.214.0.0/24', status: 'liberado', blockId: block.id })
      .expect(404)
  })
  it('records block and user update authorship', async () => {
    const newBlock = await db.getRepository(Block).save({ name: `edit-${suffix}` })
    await api()
      .patch(`/api/blocks/${newBlock.id}`)
      .auth(adminToken, { type: 'bearer' })
      .send({ name: `edited-${suffix}` })
      .expect(200)
    expect((await db.getRepository(Block).findOneByOrFail({ id: newBlock.id })).updatedBy).toBe(admin.id)
    await api().patch(`/api/users/${inactive.id}/active`).auth(adminToken, { type: 'bearer' }).send({ isActive: true }).expect(200)
    expect((await db.getRepository(User).findOneByOrFail({ id: inactive.id })).updatedBy).toBe(admin.id)
  })
  it('soft deletes teacher, revokes refresh sessions and rejects existing access and refresh tokens', async () => {
    await api().delete(`/api/users/${teacher.id}`).auth(adminToken, { type: 'bearer' }).expect(204)
    expect(await db.getRepository(User).findOneBy({ id: teacher.id })).toBeNull()
    expect(await db.getRepository(User).findOne({ where: { id: teacher.id }, withDeleted: true })).toMatchObject({
      deletedBy: admin.id,
      updatedBy: admin.id,
      isActive: true,
      deletedAt: expect.any(Date),
    })
    expect((await db.getRepository(RefreshSession).findBy({ userId: teacher.id })).every((row) => row.revokedAt !== null)).toBe(true)
    await api().get('/api/labs').auth(teacherToken, { type: 'bearer' }).expect(401)
    await api().post('/api/auth/refresh').send({ refreshToken: teacherRefresh }).expect(401)
    await api().post('/api/auth/login').send({ email: teacher.email, password: 'integration-password' }).expect(401)
    await api().patch(`/api/users/${teacher.id}/active`).auth(adminToken, { type: 'bearer' }).send({ isActive: true }).expect(404)
    const existingLab = await db.getRepository(Lab).findOneOrFail({ where: { status: LabStatus.LIBERADO } })
    await api().post('/api/lab-teacher-assignments').auth(adminToken, { type: 'bearer' }).send({ labId: existingLab.id, teacherId: teacher.id }).expect(404)
    const history = await api().get(`/api/lab-teacher-assignments?teacherId=${teacher.id}&status=all`).auth(adminToken, { type: 'bearer' }).expect(200)
    expect(history.body.length).toBeGreaterThan(0)
    expect(history.body[0].teacher.username).toBe(teacher.username)
    const users = await api().get('/api/users').auth(adminToken, { type: 'bearer' }).expect(200)
    expect(users.body.some((row: { id: string }) => row.id === teacher.id)).toBe(false)
  })
  it('rejects authorship fields on user and block DTOs', async () => {
    await api().patch(`/api/users/${inactive.id}/active`).auth(adminToken, { type: 'bearer' }).send({ isActive: true, updatedBy: other.id }).expect(400)
    await api()
      .post('/api/blocks')
      .auth(adminToken, { type: 'bearer' })
      .send({ name: `forged-${suffix}`, deletedBy: other.id })
      .expect(400)
  })
  it('keeps global identity and subnet reservations after soft deletion', async () => {
    await api().post('/api/auth/register').send({ username: teacher.username, email: teacher.email, password: 'integration-password' }).expect(409)
    await api()
      .post('/api/labs')
      .auth(adminToken, { type: 'bearer' })
      .send({ name: `reuse-${suffix}`, subnet: lab.subnet, status: 'liberado' })
      .expect(409)
  })
  it('preserves connectivity history and audit events after administrative deletion', async () => {
    const history = await api().get('/api/history').auth(adminToken, { type: 'bearer' }).expect(200)
    expect(history.body).toContainEqual(expect.objectContaining({ lab: lab.name, user: teacher.username }))
    const audit = await api().get('/api/history/audit').auth(adminToken, { type: 'bearer' }).expect(200)
    for (const action of ['LAB_DELETED', 'USER_DELETED', 'BLOCK_DELETED', 'LAB_TEACHER_ASSIGNED', 'LAB_TEACHER_REMOVED'])
      expect(audit.body).toContainEqual(expect.objectContaining({ action, actorId: admin.id }))
  })
  it('refuses migration rollback that would discard real lifecycle/assignment data', async () => {
    const runner = db.createQueryRunner()
    try {
      await expect(new AdministrativeLifecycleAndLabAssignments20261130120000().down(runner)).rejects.toThrow('Rollback would lose')
      expect(await db.getRepository(LabTeacherAssignment).count()).toBeGreaterThan(0)
    } finally {
      await runner.release()
    }
  })
  it('prevents self-deletion and professor user administration', async () => {
    await api().delete(`/api/users/${admin.id}`).auth(adminToken, { type: 'bearer' }).expect(403)
    await api().delete(`/api/users/${inactive.id}`).auth(otherToken, { type: 'bearer' }).expect(403)
    await api().patch(`/api/users/${inactive.id}/promote-admin`).auth(otherToken, { type: 'bearer' }).expect(403)
  })
})
