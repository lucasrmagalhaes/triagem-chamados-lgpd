import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lerDataset } from '../dataset/ler';
import { LIMIAR_PADRAO } from '../dominio/taxonomia';
import { curvaDeLimiar, erroDeCalibracao, escolherLimiar } from './limiar';
import { avaliarLocais, dobrasPorGrupo } from './local';
import { intervaloWilson } from './metricas';
import { resumirRecuperacao } from './recuperacao';

describe('metricas de recuperacao', () => {
  it('calcula precisao@k, acerto@k e MRR, contando consulta sem vizinho como zero', () => {
    const resumo = resumirRecuperacao(
      [
        { categoria: 'acesso', vizinhos: [{ categoria: 'bug' }, { categoria: 'acesso' }] },
        { categoria: 'bug', vizinhos: [{ categoria: 'bug' }, { categoria: 'bug' }] },
        { categoria: 'entrega', vizinhos: [] },
      ],
      2,
      ['acesso', 'bug', 'bug', 'entrega'],
    );
    expect(resumo.precisaoEmK).toBeCloseTo((0.5 + 1 + 0) / 3);
    expect(resumo.acertoEmK).toBeCloseTo(2 / 3);
    expect(resumo.mrr).toBeCloseTo((0.5 + 1 + 0) / 3);
    expect(resumo.acertoNoPrimeiro).toBeCloseTo(1 / 3);
    expect(resumo.precisaoAoAcaso).toBeCloseTo((1 / 4 + 2 / 4 + 1 / 4) / 3);
    expect(resumo.semVizinho).toBe(1);
  });
});

describe('curva de limiar', () => {
  const itens = [
    { confianca: 0.9, acertou: true },
    { confianca: 0.8, acertou: true },
    { confianca: 0.6, acertou: false },
    { confianca: 0.4, acertou: true },
  ];

  it('mede cobertura e acuracia dos automatizados em cada limiar', () => {
    const curva = curvaDeLimiar(itens, [0.5, 0.7, 0.95]);
    expect(curva).toEqual([
      { limiar: 0.5, cobertura: 0.75, automatizados: 3, acuracia: 2 / 3 },
      { limiar: 0.7, cobertura: 0.5, automatizados: 2, acuracia: 1 },
      { limiar: 0.95, cobertura: 0, automatizados: 0, acuracia: null },
    ]);
  });

  it('escolhe o menor limiar que bate a meta e devolve null quando nenhum bate', () => {
    const curva = curvaDeLimiar(itens, [0.5, 0.7, 0.95]);
    expect(escolherLimiar(curva, 0.9, 2)).toBe(0.7);
    expect(escolherLimiar(curva, 0.9, 3)).toBeNull();
    expect(escolherLimiar(curva, 0.6, 3)).toBe(0.5);
  });

  it('o ECE e zero com confianca calibrada e cresce com excesso de confianca', () => {
    const calibrado = [
      ...Array.from({ length: 8 }, () => ({ confianca: 0.8, acertou: true })),
      ...Array.from({ length: 2 }, () => ({ confianca: 0.8, acertou: false })),
    ];
    expect(erroDeCalibracao(calibrado)).toBeCloseTo(0);
    expect(erroDeCalibracao(calibrado.map((item) => ({ ...item, confianca: 1 })))).toBeCloseTo(0.2);
    expect(erroDeCalibracao([])).toBe(0);
  });

  it('o intervalo de Wilson abre com n pequeno', () => {
    const pequeno = intervaloWilson(40, 60);
    expect(pequeno.inferior).toBeCloseTo(0.541, 2);
    expect(pequeno.superior).toBeCloseTo(0.772, 2);
    expect(intervaloWilson(0, 0)).toEqual({ inferior: 0, superior: 0 });
  });
});

describe('avaliacao local', () => {
  const dataset = lerDataset();

  it('as dobras da validacao cruzada nao repartem um grupo', () => {
    const treino = dataset.filter((item) => item.split === 'treino');
    const dobras = dobrasPorGrupo(treino);
    expect(dobras.flat()).toHaveLength(treino.length);
    const dobraDoGrupo = new Map<string, number>();
    dobras.forEach((dobra, indice) => {
      for (const item of dobra) {
        expect(dobraDoGrupo.get(item.grupo) ?? indice).toBe(indice);
        dobraDoGrupo.set(item.grupo, indice);
      }
    });
  });

  it('o relatorio versionado e exatamente o que o codigo produz', async () => {
    const relatorio = await avaliarLocais({ dataset, limiarPadrao: LIMIAR_PADRAO });
    const semLatencia = {
      ...relatorio,
      modelos: relatorio.modelos.map(({ latenciaMediaMs: _latencia, ...resto }) => resto),
    };
    const versionado = JSON.parse(readFileSync('eval/resultados/ultimo.json', 'utf8'));
    // Passa por JSON para comparar como o arquivo guarda (sem undefined).
    expect(JSON.parse(JSON.stringify(semLatencia))).toEqual(versionado);
  });
});
