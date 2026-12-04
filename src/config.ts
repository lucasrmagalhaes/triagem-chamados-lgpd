import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  AGENTES_LOCAIS,
  type AgenteLocal,
  DIMENSOES_EMBEDDING,
  LIMIAR_PADRAO,
  MODELO_EMBEDDING_PADRAO,
  MODELO_HEURISTICO,
  MODELO_TRIAGEM_PADRAO,
  MODELOS_AVALIACAO_PADRAO,
} from './dominio/taxonomia';
import { IDENTIFICADOR_EMBEDDING_LOCAL } from './embeddings/local';

export type ConfigApp = {
  port: number;
  databaseUrl?: string;
  limiar: number;
  modeloTriagem: string;
  modeloEmbedding: string;
  dimensoes: number;
  chaveGateway?: string;
  usarEmbeddingGateway: boolean;
  modelosAvaliacao: string[];
  avaliacaoReal: boolean;
  langfuse: boolean;
  registrarConteudo: boolean;
  forcarHeuristica: boolean;
  /** Classificador usado sem chave de modelo. O padrao e o que foi melhor na validacao cruzada do treino. */
  agenteLocal: AgenteLocal;
  /** Token exigido em Authorization: Bearer. Vazio deixa a API aberta (so para desenvolvimento local). */
  tokenApi?: string;
  /** Segredo do HMAC que gera hashOriginal. Vazio cai no SHA-256 puro. */
  segredoHash?: string;
  /** Requisicoes por minuto por IP. 0 desliga o limite. */
  limitePorMinuto: number;
  /** Liga TLS na conexao com o Postgres (o RDS exige). */
  databaseSsl: boolean;
};

export function carregarArquivoEnv(caminho = path.join(process.cwd(), '.env')): void {
  if (!existsSync(caminho)) return;
  for (const linha of readFileSync(caminho, 'utf8').split('\n')) {
    const texto = linha.trim();
    if (!texto || texto.startsWith('#')) continue;
    const separador = texto.indexOf('=');
    if (separador < 0) continue;
    const chave = texto.slice(0, separador).trim();
    const valor = texto.slice(separador + 1).trim();
    if (process.env[chave] === undefined) process.env[chave] = valor;
  }
}

export function carregarConfig(env: NodeJS.ProcessEnv = process.env): ConfigApp {
  const limiar = Number(env.LIMIAR_CONFIANCA ?? LIMIAR_PADRAO);
  if (!Number.isFinite(limiar) || limiar <= 0 || limiar >= 1) {
    throw new Error('LIMIAR_CONFIANCA deve ser um numero entre 0 e 1.');
  }
  const port = Number(env.PORT?.trim() || 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('PORT deve ser um inteiro entre 0 e 65535.');
  }
  const limitePorMinuto = Number(env.LIMITE_REQUISICOES_POR_MINUTO?.trim() || 120);
  if (!Number.isInteger(limitePorMinuto) || limitePorMinuto < 0) {
    throw new Error('LIMITE_REQUISICOES_POR_MINUTO deve ser um inteiro maior ou igual a 0.');
  }
  const tokenApi = env.API_TOKEN?.trim() || undefined;
  if (tokenApi && tokenApi.length < 16) {
    throw new Error('API_TOKEN deve ter pelo menos 16 caracteres.');
  }
  const chaveGateway = env.AI_GATEWAY_API_KEY?.trim() || undefined;
  const agenteLocal = (env.AGENTE_LOCAL?.trim() || MODELO_HEURISTICO) as AgenteLocal;
  if (!AGENTES_LOCAIS.includes(agenteLocal)) {
    throw new Error(`AGENTE_LOCAL deve ser um de: ${AGENTES_LOCAIS.join(', ')}.`);
  }
  return {
    port,
    databaseUrl: env.DATABASE_URL?.trim() || undefined,
    limiar,
    modeloTriagem: env.MODELO_TRIAGEM?.trim() || MODELO_TRIAGEM_PADRAO,
    modeloEmbedding: env.MODELO_EMBEDDING?.trim() || MODELO_EMBEDDING_PADRAO,
    dimensoes: DIMENSOES_EMBEDDING,
    chaveGateway,
    usarEmbeddingGateway: env.USAR_EMBEDDING_GATEWAY === 'true',
    modelosAvaliacao: (env.AVALIACAO_MODELOS || MODELOS_AVALIACAO_PADRAO.join(','))
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
    avaliacaoReal: env.AVALIACAO_REAL === 'true',
    langfuse: Boolean(env.LANGFUSE_PUBLIC_KEY && env.LANGFUSE_SECRET_KEY),
    registrarConteudo: env.LANGFUSE_REGISTRAR_CONTEUDO !== 'false',
    forcarHeuristica: env.FORCAR_HEURISTICA === 'true' || !chaveGateway,
    agenteLocal,
    tokenApi,
    segredoHash: env.HASH_SEGREDO?.trim() || undefined,
    limitePorMinuto,
    databaseSsl: env.DATABASE_SSL === 'true',
  };
}

export function identificadorEmbedding(config: ConfigApp): string {
  if (!config.usarEmbeddingGateway) return IDENTIFICADOR_EMBEDDING_LOCAL;
  return `${config.modeloEmbedding}@${config.dimensoes}`;
}
