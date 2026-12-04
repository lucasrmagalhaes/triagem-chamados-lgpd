import { describe, expect, it } from 'vitest';
import type { ExemploSimilar } from './tipos';
import { AgenteHibrido, AgenteVizinhos, votar } from './vizinhos';

function exemplo(
  id: string,
  categoria: ExemploSimilar['categoria'],
  similaridade: number,
  prioridade: ExemploSimilar['prioridade'] = 'media',
): ExemploSimilar {
  return { id, categoria, prioridade, fila: 'fila_atendimento', similaridade, textoMascarado: 'x' };
}

describe('voto dos vizinhos', () => {
  it('pesa cada vizinho pela similaridade e normaliza para somar 1', () => {
    const voto = votar([exemplo('a', 'acesso', 0.6), exemplo('b', 'bug', 0.3), exemplo('c', 'acesso', 0.1)]);
    expect(voto.categorias.acesso).toBeCloseTo(0.7);
    expect(voto.categorias.bug).toBeCloseTo(0.3);
    expect(voto.categorias.entrega).toBe(0);
    expect(Object.values(voto.categorias).reduce((soma, valor) => soma + valor, 0)).toBeCloseTo(1);
  });

  it('sem vizinho o k-NN cai em duvida com confianca minima', async () => {
    const resultado = await new AgenteVizinhos().classificar({ textoMascarado: 'qualquer coisa', exemplos: [] });
    expect(resultado.categoria).toBe('duvida');
    expect(resultado.confianca).toBe(0.3);
    expect(resultado.fila).toBe('fila_atendimento');
  });

  it('o k-NN segue a maioria ponderada, inclusive na prioridade, e cita os exemplos', async () => {
    const resultado = await new AgenteVizinhos().classificar({
      textoMascarado: 'o caminhao nao chegou',
      exemplos: [exemplo('a', 'entrega', 0.5, 'alta'), exemplo('b', 'entrega', 0.4, 'alta'), exemplo('c', 'bug', 0.3)],
    });
    expect(resultado.categoria).toBe('entrega');
    expect(resultado.prioridade).toBe('alta');
    expect(resultado.fila).toBe('fila_logistica');
    expect(resultado.confianca).toBeCloseTo(0.75);
    expect(resultado.exemplosUsados).toEqual(['a', 'b', 'c']);
  });
});

describe('agente hibrido', () => {
  const vizinhosDeAcesso = [exemplo('a', 'acesso', 0.5), exemplo('b', 'acesso', 0.4)];

  it('fica confiante quando palavra e vizinhos concordam', async () => {
    const resultado = await new AgenteHibrido().classificar({
      textoMascarado: 'meu login nao aceita a senha',
      exemplos: vizinhosDeAcesso,
    });
    expect(resultado.categoria).toBe('acesso');
    expect(resultado.confianca).toBe(1);
  });

  it('perde confianca quando as duas fontes discordam', async () => {
    const resultado = await new AgenteHibrido().classificar({
      textoMascarado: 'o boleto venceu e o pix nao compensou',
      exemplos: vizinhosDeAcesso,
    });
    expect(resultado.confianca).toBe(0);
  });

  it('usa os vizinhos quando o texto nao tem palavra-chave, e o sinal explicito de prioridade ganha do voto', async () => {
    const semPalavra = await new AgenteHibrido().classificar({
      textoMascarado: 'nao passo da primeira tela desde cedo',
      exemplos: [exemplo('a', 'acesso', 0.5, 'alta'), exemplo('b', 'acesso', 0.4, 'alta')],
    });
    expect(semPalavra.categoria).toBe('acesso');
    expect(semPalavra.prioridade).toBe('alta');
    expect(semPalavra.confianca).toBe(0.5);

    const comSinal = await new AgenteHibrido().classificar({
      textoMascarado: 'sem pressa, o login pede a senha duas vezes',
      exemplos: [exemplo('a', 'acesso', 0.5, 'alta')],
    });
    expect(comSinal.prioridade).toBe('baixa');

    const vazio = await new AgenteHibrido().classificar({ textoMascarado: 'ola, tudo bem', exemplos: [] });
    expect(vazio.categoria).toBe('duvida');
    expect(vazio.confianca).toBe(0.3);
  });
});
