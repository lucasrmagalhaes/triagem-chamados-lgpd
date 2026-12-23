import type { ExemploSimilar } from '../agente/tipos';

export type ResumoRecuperacao = {
  k: number;
  consultas: number;
  /** Media da fracao dos k vizinhos com a mesma categoria do chamado. Consulta sem vizinho conta 0. */
  precisaoEmK: number;
  /** Fracao de consultas com pelo menos um vizinho da mesma categoria. */
  acertoEmK: number;
  /** Media de 1/posicao do primeiro vizinho da mesma categoria (0 quando nao ha). */
  mrr: number;
  /** Fracao de consultas em que o primeiro vizinho tem a mesma categoria. */
  acertoNoPrimeiro: number;
  /** Precisao esperada de quem sorteia vizinhos do treino. */
  precisaoAoAcaso: number;
  semVizinho: number;
};

export type ConsultaRecuperacao = { categoria: string; vizinhos: Pick<ExemploSimilar, 'categoria'>[] };

export function resumirRecuperacao(
  consultas: ConsultaRecuperacao[],
  k: number,
  categoriasDoTreino: string[],
): ResumoRecuperacao {
  let precisao = 0;
  let acerto = 0;
  let mrr = 0;
  let primeiro = 0;
  let semVizinho = 0;
  for (const consulta of consultas) {
    const vizinhos = consulta.vizinhos.slice(0, k);
    if (vizinhos.length === 0) semVizinho += 1;
    const iguais = vizinhos.filter((vizinho) => vizinho.categoria === consulta.categoria).length;
    precisao += iguais / k;
    const posicao = vizinhos.findIndex((vizinho) => vizinho.categoria === consulta.categoria);
    if (posicao >= 0) {
      acerto += 1;
      mrr += 1 / (posicao + 1);
    }
    if (posicao === 0) primeiro += 1;
  }
  const n = consultas.length;
  let acaso = 0;
  for (const consulta of consultas) {
    acaso += categoriasDoTreino.filter((categoria) => categoria === consulta.categoria).length;
  }
  return {
    k,
    consultas: n,
    precisaoEmK: n === 0 ? 0 : precisao / n,
    acertoEmK: n === 0 ? 0 : acerto / n,
    mrr: n === 0 ? 0 : mrr / n,
    acertoNoPrimeiro: n === 0 ? 0 : primeiro / n,
    precisaoAoAcaso: n === 0 || categoriasDoTreino.length === 0 ? 0 : acaso / n / categoriasDoTreino.length,
    semVizinho,
  };
}
