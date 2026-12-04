import { createHash, timingSafeEqual } from 'node:crypto';
import { type CanActivate, type ExecutionContext, HttpException, SetMetadata } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import type { Request } from 'express';

const ROTA_PUBLICA = 'rota_publica';

/** Marca um controlador ou rota que nao exige token (hoje, so a checagem de saude). */
export const Publico = () => SetMetadata(ROTA_PUBLICA, true);

/**
 * Exige `Authorization: Bearer <API_TOKEN>`. Sem token configurado a API fica aberta,
 * o que so serve para desenvolvimento local: o bootstrap avisa no log.
 */
export class GuardaToken implements CanActivate {
  private readonly esperado?: Buffer;

  constructor(
    private readonly reflector: Reflector,
    token: string | undefined,
  ) {
    this.esperado = token ? resumo(token) : undefined;
  }

  canActivate(contexto: ExecutionContext): boolean {
    if (!this.esperado) return true;
    const publica = this.reflector.getAllAndOverride<boolean>(ROTA_PUBLICA, [
      contexto.getHandler(),
      contexto.getClass(),
    ]);
    if (publica) return true;
    const cabecalho = contexto.switchToHttp().getRequest<Request>().headers.authorization ?? '';
    const [esquema, valor] = cabecalho.split(' ');
    // Compara os resumos para o tempo nao depender do tamanho nem do prefixo do token.
    if (esquema?.toLowerCase() === 'bearer' && valor && timingSafeEqual(resumo(valor), this.esperado)) return true;
    throw new HttpException('token ausente ou invalido', 401);
  }
}

/**
 * Janela fixa de um minuto por IP, em memoria. Protege uma instancia so: com mais de uma
 * replica, ou atras de um balanceador sem `trust proxy`, o limite precisa ir para a borda.
 */
export class GuardaLimite implements CanActivate {
  private readonly janelas = new Map<string, { inicio: number; total: number }>();

  constructor(
    private readonly limitePorMinuto: number,
    private readonly agora: () => number = Date.now,
  ) {}

  canActivate(contexto: ExecutionContext): boolean {
    if (this.limitePorMinuto <= 0) return true;
    const requisicao = contexto.switchToHttp().getRequest<Request>();
    const chave = requisicao.ip ?? requisicao.socket?.remoteAddress ?? 'desconhecido';
    const agora = this.agora();
    const janela = this.janelas.get(chave);
    if (!janela || agora - janela.inicio >= 60_000) {
      if (this.janelas.size > 10_000) this.limpar(agora);
      this.janelas.set(chave, { inicio: agora, total: 1 });
      return true;
    }
    janela.total += 1;
    if (janela.total > this.limitePorMinuto) throw new HttpException('limite de requisicoes excedido', 429);
    return true;
  }

  private limpar(agora: number): void {
    for (const [chave, janela] of this.janelas) {
      if (agora - janela.inicio >= 60_000) this.janelas.delete(chave);
    }
  }
}

function resumo(valor: string): Buffer {
  return createHash('sha256').update(valor).digest();
}
