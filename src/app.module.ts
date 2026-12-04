import { Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { type Aplicacao, comporAplicacao } from './composicao';
import {
  AuditoriaController,
  ChamadosController,
  ContratoController,
  RevisaoController,
  SaudeController,
} from './http/controladores';
import { GuardaLimite, GuardaToken } from './http/guardas';
import { encerrarObservabilidade } from './observabilidade/langfuse';
import { TriagemService } from './triagem/pipeline';

export const APLICACAO = Symbol('APLICACAO');

@Module({
  controllers: [ChamadosController, RevisaoController, AuditoriaController, SaudeController, ContratoController],
  providers: [
    {
      provide: APLICACAO,
      useFactory: () => comporAplicacao(),
    },
    {
      provide: TriagemService,
      useFactory: (aplicacao: Aplicacao) => aplicacao.triagem,
      inject: [APLICACAO],
    },
    // A ordem importa: o limite roda antes do token, entao tentativa de adivinhar token tambem conta.
    {
      provide: APP_GUARD,
      useFactory: (aplicacao: Aplicacao) => new GuardaLimite(aplicacao.config.limitePorMinuto),
      inject: [APLICACAO],
    },
    {
      provide: APP_GUARD,
      useFactory: (aplicacao: Aplicacao, reflector: Reflector) => new GuardaToken(reflector, aplicacao.config.tokenApi),
      inject: [APLICACAO, Reflector],
    },
  ],
})
export class AppModule implements OnApplicationShutdown {
  constructor(@Inject(APLICACAO) private readonly aplicacao: Aplicacao) {}

  async onApplicationShutdown(): Promise<void> {
    await this.aplicacao.banco.fechar();
    await encerrarObservabilidade();
  }
}
