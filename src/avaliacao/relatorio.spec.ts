import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { badgesDeMetricas, urlBadge } from './badges';
import { conferirPisos, lerPisos, lerResultadosVersionados } from './pisos';
import { compararPareado, gerarRelatorio, mcnemarExato, paresDeConfusao } from './relatorio';
import { lerResultados } from './resultados';

const RAIZ = path.resolve(__dirname, '../..');

function conferidos() {
  const pisos = lerPisos();
  return conferirPisos(pisos, lerResultadosVersionados([...new Set(pisos.pisos.map((piso) => piso.arquivo))]));
}

describe('relatorio de avaliacao', () => {
  it('McNemar exato bate com a binomial', () => {
    expect(mcnemarExato(0, 0)).toBe(1);
    expect(mcnemarExato(0, 9)).toBeCloseTo(2 / 512, 10);
    expect(mcnemarExato(5, 5)).toBe(1);
    // b=1, c=6: 2 * (1 + 7) / 128
    expect(mcnemarExato(1, 6)).toBeCloseTo(16 / 128, 10);
  });

  it('comparacao pareada e pares de confusao usam os erros por item', () => {
    const [heuristico, knn] = lerResultados().triagem.modelos;
    const cmp = compararPareado(heuristico, knn);
    expect(cmp.soA + cmp.ambos).toBe(heuristico.erros.length);
    expect(cmp.soB + cmp.ambos).toBe(knn.erros.length);
    const pares = paresDeConfusao(heuristico);
    expect(pares.reduce((soma, par) => soma + par.n, 0)).toBe(heuristico.erros.length);
    expect(pares.every((par) => par.esperado !== par.previsto)).toBe(true);
  });

  it('eval/RELATORIO.md versionado e exatamente o que o codigo gera', () => {
    const versionado = readFileSync(path.join(RAIZ, 'eval', 'RELATORIO.md'), 'utf8');
    expect(versionado).toBe(gerarRelatorio(lerResultados(), conferidos()));
  });

  it('os badges de metrica dos dois READMEs batem com os resultados versionados', () => {
    const resultados = lerResultados();
    for (const [arquivo, idioma] of [
      ['README.md', 'pt'],
      ['README.en.md', 'en'],
    ] as const) {
      const readme = readFileSync(path.join(RAIZ, arquivo), 'utf8');
      for (const badge of badgesDeMetricas(resultados, conferidos(), idioma)) {
        expect(readme, `${arquivo}: ${badge.rotulo}`).toContain(badge.markdown);
      }
    }
  });

  it('url de badge escapa hifen, sublinhado e parenteses', () => {
    expect(urlBadge('a-b_c (d)', '1/2', 'green')).toBe('https://img.shields.io/badge/a--b__c%20%28d%29-1%2F2-green');
  });
});
