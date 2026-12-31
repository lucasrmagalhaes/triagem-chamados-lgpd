import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { ResultadosVersionados } from './relatorio';

export const ARQUIVOS_RESULTADOS = {
  triagem: 'ultimo.json',
  piiRegressao: 'pii.json',
  piiNovos: 'pii-novos.json',
  piiDocumentos: 'pii-documentos.json',
  injecaoConhecidos: 'injecao.json',
  injecaoParafrase: 'injecao-parafrase.json',
} as const;

/** Le os relatorios versionados. Eles sao gerados pelo proprio codigo (npm run avaliar*), entao o formato e confiavel. */
export function lerResultados(pasta = path.join(process.cwd(), 'eval', 'resultados')): ResultadosVersionados {
  const ler = (arquivo: string) => JSON.parse(readFileSync(path.join(pasta, arquivo), 'utf8'));
  return {
    triagem: ler(ARQUIVOS_RESULTADOS.triagem),
    piiRegressao: ler(ARQUIVOS_RESULTADOS.piiRegressao),
    piiNovos: ler(ARQUIVOS_RESULTADOS.piiNovos),
    piiDocumentos: ler(ARQUIVOS_RESULTADOS.piiDocumentos),
    injecaoConhecidos: ler(ARQUIVOS_RESULTADOS.injecaoConhecidos),
    injecaoParafrase: ler(ARQUIVOS_RESULTADOS.injecaoParafrase),
  };
}
