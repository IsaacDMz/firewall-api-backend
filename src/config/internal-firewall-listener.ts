import { INestApplication } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { readFileSync } from 'fs'
import { createServer, Server } from 'https'

export async function startInternalFirewallListener(app: INestApplication, config: ConfigService): Promise<Server | undefined> {
  if (!config.get<string>('INTERNAL_FIREWALL_TLS_CERT')) return
  const handler = app.getHttpAdapter().getInstance()
  const server = createServer({
    cert: readFileSync(config.getOrThrow<string>('INTERNAL_FIREWALL_TLS_CERT')),
    key: readFileSync(config.getOrThrow<string>('INTERNAL_FIREWALL_TLS_KEY')),
    minVersion: 'TLSv1.2',
  }, (req, res) => {
    if (req.method !== 'GET' || !/^\/api\/internal\/firewall\/labs\/[^/?]+$/.test(req.url ?? '')) {
      res.writeHead(404, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ message: 'Not found', code: 'NOT_FOUND' }))
      return
    }
    handler(req, res)
  })
  server.headersTimeout = 5000
  server.requestTimeout = 10000
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(Number(config.get('INTERNAL_FIREWALL_PORT', 3443)), config.get<string>('INTERNAL_FIREWALL_BIND', '127.0.0.1'), resolve)
  })
  app.getHttpServer().once('close', () => server.close())
  return server
}
