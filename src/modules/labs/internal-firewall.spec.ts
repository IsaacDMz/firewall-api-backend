import { jest } from '@jest/globals'
import { ExecutionContext } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { InternalFirewallGuard } from './internal-firewall.guard'
import { InternalFirewallController } from './internal-firewall.controller'
import { LabsService } from './labs.service'

const token = 's'.repeat(64)
const settings = { INTERNAL_FIREWALL_PORT: 3443, INTERNAL_FIREWALL_CLIENT_IPS: '192.168.122.254', INTERNAL_FIREWALL_TOKEN: token }
const request = (overrides: Record<string, unknown> = {}) => ({ socket: { encrypted: true, remoteAddress: '192.168.122.254', localPort: 3443 }, headers: { authorization: `Bearer ${token}` }, ...overrides })
const context = (value: unknown) => ({ switchToHttp: () => ({ getRequest: () => value }) }) as ExecutionContext

describe('Internal firewall service authentication (mock TCP/TLS context)', () => {
  const guard = new InternalFirewallGuard(new ConfigService(settings))
  it('accepts the independent service token only on the dedicated TLS port from Router-1', () => {
    expect(guard.canActivate(context(request()))).toBe(true)
  })
  it.each([
    ['anonymous', { headers: {} }],
    ['user JWT', { headers: { authorization: 'Bearer professor.jwt.signature' } }],
    ['wrong token', { headers: { authorization: `Bearer ${'x'.repeat(64)}` } }],
    ['HTTP', { socket: { encrypted: false, remoteAddress: '192.168.122.254', localPort: 3443 } }],
    ['public listener', { socket: { encrypted: true, remoteAddress: '192.168.122.254', localPort: 3000 } }],
    ['wrong source, forged proxy header', { socket: { encrypted: true, remoteAddress: '192.168.122.99', localPort: 3443 }, headers: { authorization: `Bearer ${token}`, 'x-forwarded-for': '192.168.122.254' } }],
  ])('rejects %s', (_name, overrides) => {
    expect(() => guard.canActivate(context(request(overrides)))).toThrow(expect.objectContaining({ status: 401, response: { message: 'Service authentication required', code: 'SERVICE_UNAUTHORIZED' } }))
  })
  it('fails closed when service configuration is absent', () => {
    expect(() => new InternalFirewallGuard(new ConfigService()).canActivate(context(request()))).toThrow()
  })
})

describe('Internal firewall database lookup (mock repository)', () => {
  const repo = { findOneBy: jest.fn<() => Promise<Record<string, unknown> | null>>() }
  const labs = new LabsService(repo as never, {} as never, {} as never, {} as never, {} as never, {} as never)
  const controller = new InternalFirewallController(labs)
  beforeEach(() => { repo.findOneBy.mockReset() })
  it('returns only id, stored subnet and authorization for a fifth lab', async () => {
    repo.findOneBy.mockResolvedValue({ id: 5, subnet: '10.5.0.0/24', name: 'secret name', status: 'bloqueado' })
    await expect(controller.find('5')).resolves.toEqual({ id: 5, subnet: '10.5.0.0/24', authorized: true })
    expect(repo.findOneBy).toHaveBeenCalledWith({ id: 5 })
  })
  it('returns 404 for a nonexistent lab', async () => {
    repo.findOneBy.mockResolvedValue(null)
    await expect(controller.find('999')).rejects.toMatchObject({ status: 404 })
  })
  it('rejects a soft deleted lab even if an adapter returned it', async () => {
    repo.findOneBy.mockResolvedValue({ id: 5, subnet: '10.5.0.0/24', deletedAt: new Date() })
    await expect(controller.find('5')).rejects.toMatchObject({ status: 404 })
  })
  it('rejects invalid persisted subnet data', async () => {
    repo.findOneBy.mockResolvedValue({ id: 5, subnet: '10.5.0.0/24; reboot' })
    await expect(controller.find('5')).rejects.toMatchObject({ status: 403 })
  })
  it.each(['0', '-1', '01', '2147483648', '1.5', 'NaN', '1;id', '1\n', '12345678901234567890'])('rejects invalid ID %j before DB access', async (id) => {
    await expect(controller.find(id)).rejects.toMatchObject({ status: 400 })
    expect(repo.findOneBy).not.toHaveBeenCalled()
  })
  it('propagates database failure instead of authorizing a cached subnet', async () => {
    repo.findOneBy.mockRejectedValue(new Error('database unavailable'))
    await expect(controller.find('5')).rejects.toThrow('database unavailable')
  })
})
