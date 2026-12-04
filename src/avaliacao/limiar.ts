export type PontoLimiar = {
  limiar: number;
  /** Fracao dos chamados que seguem sem revisao humana. */
  cobertura: number;
  automatizados: number;
  /** Acuracia de categoria so nos automatizados. null quando nenhum passa. */
  acuracia: number | null;
};

export const GRADE_LIMIAR = Array.from({ length: 19 }, (_, indice) => Math.round((0.05 + indice * 0.05) * 100) / 100);

export function curvaDeLimiar(
  itens: Array<{ confianca: number; acertou: boolean }>,
  grade: number[] = GRADE_LIMIAR,
): PontoLimiar[] {
  return grade.map((limiar) => {
    const acima = itens.filter((item) => item.confianca >= limiar);
    return {
      limiar,
      cobertura: itens.length === 0 ? 0 : acima.length / itens.length,
      automatizados: acima.length,
      acuracia: acima.length === 0 ? null : acima.filter((item) => item.acertou).length / acima.length,
    };
  });
}

/**
 * Menor limiar em que a acuracia dos automatizados chega a meta, com um minimo de itens para a
 * conta nao sair de dois ou tres chamados. Se nenhum ponto chega la, devolve null: o modelo nao
 * sustenta automacao com aquela meta e tudo deveria ir para revisao.
 */
export function escolherLimiar(curva: PontoLimiar[], meta: number, minimoAutomatizados = 10): number | null {
  const ponto = curva.find(
    (item) => item.acuracia !== null && item.acuracia >= meta && item.automatizados >= minimoAutomatizados,
  );
  return ponto ? ponto.limiar : null;
}
