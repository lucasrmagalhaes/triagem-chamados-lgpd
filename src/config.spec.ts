import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { carregarArquivoEnv, carregarConfig, identificadorEmbedding } from './config';

describe('configuracao', () => {
  afterEach(() => {
    delete process.env.TRIAGEM_TESTE_A;
    delete process.env.TRIAGEM_TESTE_B;
  });

  it('sem variaveis cai no modo local: memoria, heuristica, embedding por hash e API aberta', () => {
    const config = carregarConfig({});
    expect(config.port).toBe(3000);
    expect(config.databaseUrl).toBeUndefined();
    expect(config.forcarHeuristica).toBe(true);
    expect(config.tokenApi).toBeUndefined();
    expect(config.limitePorMinuto).toBe(120);
    expect(config.avaliacaoReal).toBe(false);
    expect(identificadorEmbedding(config)).toBe('local/hash-256-v2');
  });

  it('so sai da heuristica com chave e sem FORCAR_HEURISTICA', () => {
    expect(carregarConfig({ AI_GATEWAY_API_KEY: 'chave' }).forcarHeuristica).toBe(false);
    expect(carregarConfig({ AI_GATEWAY_API_KEY: 'chave', FORCAR_HEURISTICA: 'true' }).forcarHeuristica).toBe(true);
    const gateway = carregarConfig({ USAR_EMBEDDING_GATEWAY: 'true', MODELO_EMBEDDING: 'x/y' });
    expect(identificadorEmbedding(gateway)).toBe('x/y@256');
  });

  it('recusa valores invalidos na subida, em vez de falhar na primeira requisicao', () => {
    expect(() => carregarConfig({ LIMIAR_CONFIANCA: '1.5' })).toThrow('LIMIAR_CONFIANCA');
    expect(() => carregarConfig({ LIMIAR_CONFIANCA: 'abc' })).toThrow('LIMIAR_CONFIANCA');
    expect(() => carregarConfig({ PORT: 'tres mil' })).toThrow('PORT');
    expect(() => carregarConfig({ LIMITE_REQUISICOES_POR_MINUTO: '-1' })).toThrow('LIMITE_REQUISICOES');
    expect(() => carregarConfig({ API_TOKEN: 'curto' })).toThrow('API_TOKEN');
  });

  it('le o .env sem sobrescrever o que ja esta no ambiente', () => {
    const arquivo = path.join(mkdtempSync(path.join(tmpdir(), 'triagem-')), '.env');
    writeFileSync(
      arquivo,
      '# comentario\nTRIAGEM_TESTE_A=do-arquivo\nTRIAGEM_TESTE_B = com espaco \nlinha sem igual\n',
    );
    process.env.TRIAGEM_TESTE_A = 'do-ambiente';
    carregarArquivoEnv(arquivo);
    expect(process.env.TRIAGEM_TESTE_A).toBe('do-ambiente');
    expect(process.env.TRIAGEM_TESTE_B).toBe('com espaco');
    expect(() => carregarArquivoEnv(path.join(tmpdir(), 'nao-existe.env'))).not.toThrow();
  });
});
