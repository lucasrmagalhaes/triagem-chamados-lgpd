import type { Categoria, Prioridade } from '../dominio/taxonomia';
import { CATEGORIAS, MODELO_HIBRIDO, MODELO_VIZINHOS, PRIORIDADES } from '../dominio/taxonomia';
import { diagnosticar } from './heuristico';
import { filaPorPolitica } from './politica';
import type { AgenteTriagem, ExemploSimilar, ResultadoModelo } from './tipos';

export type VotoVizinhos = {
  /** Fracao do peso de similaridade por categoria. Soma 1 quando ha vizinho, 0 em tudo quando nao ha. */
  categorias: Record<Categoria, number>;
  prioridades: Record<Prioridade, number>;
  total: number;
};

/** Cada vizinho vota na propria categoria e prioridade com peso igual a similaridade. */
export function votar(exemplos: ExemploSimilar[]): VotoVizinhos {
  const categorias = Object.fromEntries(CATEGORIAS.map((item) => [item, 0])) as Record<Categoria, number>;
  const prioridades = Object.fromEntries(PRIORIDADES.map((item) => [item, 0])) as Record<Prioridade, number>;
  let total = 0;
  for (const exemplo of exemplos) {
    const peso = Math.max(0, exemplo.similaridade);
    categorias[exemplo.categoria] += peso;
    prioridades[exemplo.prioridade] += peso;
    total += peso;
  }
  if (total > 0) {
    for (const item of CATEGORIAS) categorias[item] /= total;
    for (const item of PRIORIDADES) prioridades[item] /= total;
  }
  return { categorias, prioridades, total };
}

/**
 * k-NN puro sobre os exemplos que o pipeline ja recuperou. Nao le o texto do chamado para
 * decidir a categoria: mede quanto a busca vetorial sozinha sustenta a triagem.
 */
export class AgenteVizinhos implements AgenteTriagem {
  readonly modelo = MODELO_VIZINHOS;

  async classificar(entrada: { textoMascarado: string; exemplos: ExemploSimilar[] }): Promise<ResultadoModelo> {
    const voto = votar(entrada.exemplos);
    const categoria = voto.total === 0 ? 'duvida' : maior(voto.categorias, CATEGORIAS);
    const prioridade = voto.total === 0 ? 'media' : maior(voto.prioridades, PRIORIDADES);
    const confianca = voto.total === 0 ? 0.3 : arredondar(voto.categorias[categoria]);
    return {
      categoria,
      prioridade,
      fila: filaPorPolitica(categoria, entrada.textoMascarado, prioridade),
      confianca,
      justificativa:
        voto.total === 0
          ? 'Nenhum exemplo parecido acima da similaridade minima.'
          : `${entrada.exemplos.length} vizinhos, ${(confianca * 100).toFixed(0)}% do peso em ${categoria}.`,
      modelo: this.modelo,
      tokensEntrada: 0,
      tokensSaida: 0,
      exemplosUsados: entrada.exemplos.map((exemplo) => exemplo.id),
    };
  }
}

/**
 * Soma, com peso igual, a fracao de sinais lexicais e a fracao de votos dos vizinhos por categoria.
 * A confianca e a margem entre a primeira e a segunda categoria: so fica alta quando as duas
 * fontes concordam. Na prioridade, um sinal explicito ("urgente", "sem pressa") ganha do voto.
 */
export class AgenteHibrido implements AgenteTriagem {
  readonly modelo = MODELO_HIBRIDO;

  async classificar(entrada: { textoMascarado: string; exemplos: ExemploSimilar[] }): Promise<ResultadoModelo> {
    const lexical = diagnosticar(entrada.textoMascarado);
    const voto = votar(entrada.exemplos);
    const totalPontos = CATEGORIAS.reduce((soma, item) => soma + lexical.pontos[item], 0);
    const placar = Object.fromEntries(
      CATEGORIAS.map((item) => [
        item,
        0.5 * (totalPontos === 0 ? 0 : lexical.pontos[item] / totalPontos) + 0.5 * voto.categorias[item],
      ]),
    ) as Record<Categoria, number>;
    const semSinal = totalPontos === 0 && voto.total === 0;
    const categoria = semSinal ? 'duvida' : maior(placar, CATEGORIAS);
    const segundo = Math.max(...CATEGORIAS.filter((item) => item !== categoria).map((item) => placar[item]));
    const confianca = semSinal ? 0.3 : arredondar(placar[categoria] - segundo);
    const prioridade =
      lexical.prioridade !== 'media' || voto.total === 0 ? lexical.prioridade : maior(voto.prioridades, PRIORIDADES);
    return {
      categoria,
      prioridade,
      fila: filaPorPolitica(categoria, entrada.textoMascarado, prioridade),
      confianca,
      justificativa: `Sinais lexicais e ${entrada.exemplos.length} vizinhos somam ${placar[categoria].toFixed(2)} em ${categoria}, margem ${confianca.toFixed(2)}.`,
      modelo: this.modelo,
      tokensEntrada: 0,
      tokensSaida: 0,
      exemplosUsados: entrada.exemplos.map((exemplo) => exemplo.id),
    };
  }
}

/** Empate fica com o primeiro rotulo na ordem da taxonomia, para o resultado ser reprodutivel. */
function maior<T extends string>(placar: Record<T, number>, ordem: readonly T[]): T {
  let melhor = ordem[0];
  for (const item of ordem) if (placar[item] > placar[melhor]) melhor = item;
  return melhor;
}

function arredondar(valor: number): number {
  return Math.round(Math.min(1, Math.max(0, valor)) * 1000) / 1000;
}
