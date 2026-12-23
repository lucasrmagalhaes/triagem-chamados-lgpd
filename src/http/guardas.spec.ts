import type { ExecutionContext } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { GuardaLimite } from './guardas';

function contexto(ip: string): ExecutionContext {
  return { switchToHttp: () => ({ getRequest: () => ({ ip, headers: {} }) }) } as unknown as ExecutionContext;
}

describe('limite de requisicoes', () => {
  it('conta por IP e abre uma janela nova depois de um minuto', () => {
    let relogio = 1_000;
    const guarda = new GuardaLimite(2, () => relogio);
    expect(guarda.canActivate(contexto('10.0.0.1'))).toBe(true);
    expect(guarda.canActivate(contexto('10.0.0.1'))).toBe(true);
    expect(() => guarda.canActivate(contexto('10.0.0.1'))).toThrow('limite de requisicoes excedido');
    expect(guarda.canActivate(contexto('10.0.0.2'))).toBe(true);

    relogio += 60_000;
    expect(guarda.canActivate(contexto('10.0.0.1'))).toBe(true);
  });

  it('fica desligado com limite zero', () => {
    const guarda = new GuardaLimite(0);
    for (let i = 0; i < 50; i += 1) expect(guarda.canActivate(contexto('10.0.0.1'))).toBe(true);
  });
});
