import { envValidationSchema } from './env.validation'

const base = { DATABASE_PASSWORD: 'test', JWT_ACCESS_SECRET: 'a'.repeat(32), JWT_REFRESH_SECRET: 'b'.repeat(32), SSH_HOST: 'router.internal', SSH_USERNAME: 'labguard', SSH_PRIVATE_KEY_PATH: '/test/key', SSH_HOST_FINGERPRINT: 'SHA256:test', SSH_WAN_INTERFACE: 'eth0' }
const internal = { INTERNAL_FIREWALL_TLS_CERT: '/test/cert', INTERNAL_FIREWALL_TLS_KEY: '/test/key', INTERNAL_FIREWALL_TOKEN: 's'.repeat(64), INTERNAL_FIREWALL_CLIENT_IPS: '192.168.122.254' }

describe('Internal firewall configuration validation', () => {
  it('keeps the internal listener disabled until explicitly configured', () => {
    const { value, error } = envValidationSchema.validate(base)
    expect(error).toBeUndefined()
    expect(value.INTERNAL_FIREWALL_TLS_CERT).toBeUndefined()
  })
  it('accepts a separate HTTPS service configuration', () => {
    expect(envValidationSchema.validate({ ...base, ...internal }).error).toBeUndefined()
  })
  it('does not include an invalid service secret in startup validation errors', () => {
    const secret = 'service-secret+do-not-log'
    expect(envValidationSchema.validate({ ...base, ...internal, INTERNAL_FIREWALL_TOKEN: secret }).error?.message).not.toContain(secret)
  })
  it.each(['INTERNAL_FIREWALL_TLS_KEY', 'INTERNAL_FIREWALL_TOKEN', 'INTERNAL_FIREWALL_CLIENT_IPS'])('requires %s when enabling TLS', key => {
    const config: Record<string, unknown> = { ...base, ...internal }
    delete config[key]
    expect(envValidationSchema.validate(config).error).toBeDefined()
  })
  it.each([
    { INTERNAL_FIREWALL_TOKEN: 'weak' }, { INTERNAL_FIREWALL_PORT: 3000 },
    { INTERNAL_FIREWALL_BIND: 'public.example.com' }, { SSH_WAN_INTERFACE: 'eth0;id' },
    { INTERNAL_FIREWALL_CLIENT_IPS: '*' },
  ])('rejects invalid internal configuration %j', invalid => {
    expect(envValidationSchema.validate({ ...base, ...internal, ...invalid }).error).toBeDefined()
  })
})
