import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { createHash, timingSafeEqual } from 'crypto'
import { Request } from 'express'
import { TLSSocket } from 'tls'

@Injectable()
export class InternalFirewallGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>()
    const socket = request.socket as TLSSocket
    const allowed = this.config.get<string>('INTERNAL_FIREWALL_CLIENT_IPS', '').split(',').map((ip) => ip.trim())
    const expected = this.config.get<string>('INTERNAL_FIREWALL_TOKEN', '')
    const supplied = request.headers.authorization ?? ''
    // Never trust X-Forwarded-* or user JWTs. Only the dedicated TLS listener and TCP peer count.
    if (
      !socket.encrypted || socket.localPort !== Number(this.config.get('INTERNAL_FIREWALL_PORT', 3443)) ||
      !allowed.includes(socket.remoteAddress ?? '') || expected.length < 43 ||
      !timingSafeEqual(createHash('sha256').update(supplied).digest(), createHash('sha256').update(`Bearer ${expected}`).digest())
    ) {
      throw new UnauthorizedException({ message: 'Service authentication required', code: 'SERVICE_UNAUTHORIZED' })
    }
    return true
  }
}
