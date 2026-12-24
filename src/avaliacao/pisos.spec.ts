import { describe, expect, it } from 'vitest';
import { conferirPisos, esquemaPisos, lerMetrica, lerPisos, lerResultadosVersionados, type Pisos } from './pisos';

const resultado = {
  modelos: [
    { modelo: 'a', categoria: { acuracia: 0.7 } },
    { modelo: 'b', categoria: { acuracia: 0.4 } },
  ],
  marcados: ['x', 'y'],
  taxa: 0.1,
};

const pisos = (lista: Pisos['pisos']): Pisos => ({ descricao: 'teste', pisos: lista });

describe('pisos de qualidade', () => {
  it('le metrica por caminho, com seletor de lista e contagem', () => {
    expect(lerMetrica(resultado, 'modelos[modelo=b].categoria.acuracia')).toBe(0.4);
    expect(lerMetrica(resultado, 'marcados.length')).toBe(2);
    expect(() => lerMetrica(resultado, 'modelos[modelo=z].categoria.acuracia')).toThrow(/modelo=z/);
    expect(() => lerMetrica(resultado, 'inexistente')).toThrow(/ausente/);
    expect(() => lerMetrica(resultado, 'modelos')).toThrow(/numero/);
  });

  it('reprova quando a metrica cai abaixo do minimo ou passa do maximo', () => {
    const conferidos = conferirPisos(
      pisos([
        { id: 'a', descricao: 'a', arquivo: 'r.json', caminho: 'modelos[modelo=a].categoria.acuracia', minimo: 0.7 },
        { id: 'b', descricao: 'b', arquivo: 'r.json', caminho: 'modelos[modelo=b].categoria.acuracia', minimo: 0.5 },
        { id: 'taxa', descricao: 't', arquivo: 'r.json', caminho: 'taxa', maximo: 0.05 },
        { id: 'zero', descricao: 'z', arquivo: 'r.json', caminho: 'marcados.length', maximo: 2 },
      ]),
      { 'r.json': resultado },
    );
    expect(conferidos.map((item) => [item.id, item.passou])).toEqual([
      ['a', true],
      ['b', false],
      ['taxa', false],
      ['zero', true],
    ]);
  });

  it('arquivo ou campo ausente conta como falha, nunca como aprovado', () => {
    const conferidos = conferirPisos(
      pisos([
        { id: 'sem-arquivo', descricao: 'x', arquivo: 'nao.json', caminho: 'taxa', minimo: 0 },
        { id: 'sem-campo', descricao: 'x', arquivo: 'r.json', caminho: 'outra', minimo: 0 },
      ]),
      { 'r.json': resultado },
    );
    expect(conferidos.every((item) => !item.passou && item.erro)).toBe(true);
  });

  it('exige exatamente um limite por piso', () => {
    const base = { id: 'x', descricao: 'x', arquivo: 'r.json', caminho: 'taxa' };
    expect(esquemaPisos.safeParse(pisos([base])).success).toBe(false);
    expect(esquemaPisos.safeParse(pisos([{ ...base, minimo: 0, maximo: 1 }])).success).toBe(false);
  });

  it('os relatorios versionados respeitam todos os pisos declarados', () => {
    const declarados = lerPisos();
    const conferidos = conferirPisos(
      declarados,
      lerResultadosVersionados([...new Set(declarados.pisos.map((piso) => piso.arquivo))]),
    );
    expect(conferidos.filter((item) => !item.passou)).toEqual([]);
    expect(new Set(declarados.pisos.map((piso) => piso.id)).size).toBe(declarados.pisos.length);
  });

  it('um resultado degradado derruba o piso correspondente', () => {
    const declarados = lerPisos();
    const versionados = lerResultadosVersionados(['pii.json']);
    const pii = structuredClone(versionados['pii.json']) as { recall: { total: { recall: number } } };
    pii.recall.total.recall = 0.5;
    const conferidos = conferirPisos(
      { ...declarados, pisos: declarados.pisos.filter((piso) => piso.arquivo === 'pii.json') },
      { 'pii.json': pii },
    );
    expect(conferidos.find((item) => item.id === 'pii.regressao.recall')?.passou).toBe(false);
  });
});
