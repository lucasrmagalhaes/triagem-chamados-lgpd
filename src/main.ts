import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { APLICACAO, AppModule } from './app.module';
import type { Aplicacao } from './composicao';
import { carregarArquivoEnv } from './config';
import { FiltroErros } from './http/filtro';
import { iniciarObservabilidade } from './observabilidade/langfuse';

async function bootstrap(): Promise<void> {
  carregarArquivoEnv();
  await iniciarObservabilidade();
  const app = await NestFactory.create(AppModule);
  app.useGlobalFilters(new FiltroErros());
  app.enableShutdownHooks();
  const { config } = app.get<Aplicacao>(APLICACAO);
  if (!config.tokenApi) {
    console.warn('API_TOKEN vazio: a API esta sem autenticacao. Use assim so em desenvolvimento local.');
  }
  if (!config.segredoHash) {
    console.warn('HASH_SEGREDO vazio: hashOriginal e um SHA-256 sem segredo.');
  }
  await app.listen(config.port);
  console.log(`triagem ouvindo na porta ${config.port}`);
}

bootstrap().catch((erro: unknown) => {
  console.error(erro);
  process.exit(1);
});
