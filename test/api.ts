import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { FiltroErros } from '../src/http/filtro';

const VARIAVEIS = [
  'DATABASE_URL',
  'AI_GATEWAY_API_KEY',
  'LANGFUSE_PUBLIC_KEY',
  'LANGFUSE_SECRET_KEY',
  'API_TOKEN',
  'AGENTE_LOCAL',
  'DATABASE_SSL',
  'HASH_SEGREDO',
  'LIMITE_REQUISICOES_POR_MINUTO',
];

export async function subir(env: Record<string, string> = {}): Promise<{ base: string; fechar: () => Promise<void> }> {
  for (const chave of VARIAVEIS) delete process.env[chave];
  process.env.FORCAR_HEURISTICA = 'true';
  process.env.USAR_EMBEDDING_GATEWAY = 'false';
  Object.assign(process.env, env);
  const app = await NestFactory.create(AppModule, { logger: false });
  app.useGlobalFilters(new FiltroErros());
  await app.listen(0);
  return { base: await app.getUrl(), fechar: () => app.close() };
}

export function postar(url: string, corpo: unknown, cabecalhos: Record<string, string> = {}): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...cabecalhos },
    body: JSON.stringify(corpo),
  });
}
