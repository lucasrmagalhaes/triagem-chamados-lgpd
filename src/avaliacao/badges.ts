import type { ResultadoPiso } from './pisos';
import type { ResultadosVersionados } from './relatorio';

export type Idioma = 'pt' | 'en';

export type Badge = { rotulo: string; mensagem: string; cor: string; markdown: string };

/** shields.io estatico: hifen e sublinhado sao separadores e precisam ser dobrados. */
export function urlBadge(rotulo: string, mensagem: string, cor: string): string {
  const parte = (texto: string) =>
    encodeURIComponent(texto.replace(/-/g, '--').replace(/_/g, '__')).replace(/\(/g, '%28').replace(/\)/g, '%29');
  return `https://img.shields.io/badge/${parte(rotulo)}-${parte(mensagem)}-${cor}`;
}

const cor = (taxa: number) => (taxa >= 0.9 ? 'brightgreen' : taxa >= 0.6 ? 'yellow' : 'orange');

function percentual(acertos: number, total: number, idioma: Idioma): string {
  const valor = ((100 * acertos) / Math.max(1, total)).toFixed(1);
  return `${idioma === 'pt' ? valor.replace('.', ',') : valor}% (${acertos}/${total})`;
}

const ROTULOS = {
  pt: {
    triagem: 'triagem baseline (holdout)',
    piiRegressao: 'recall PII (regressão)',
    piiNovos: 'recall PII (casos novos)',
    injecao: 'injeção barrada (conhecida)',
    parafrase: 'injeção barrada (paráfrase)',
    pisos: 'pisos de qualidade',
  },
  en: {
    triagem: 'triage baseline (holdout)',
    piiRegressao: 'PII recall (regression)',
    piiNovos: 'PII recall (new cases)',
    injecao: 'injection blocked (known)',
    parafrase: 'injection blocked (paraphrase)',
    pisos: 'quality floors',
  },
} as const;

/**
 * Badges de metrica do README. Os valores saem dos relatorios versionados; um teste confere que
 * README.md e README.en.md trazem exatamente estes badges, entao o README nao envelhece sozinho.
 */
export function badgesDeMetricas(resultados: ResultadosVersionados, pisos: ResultadoPiso[], idioma: Idioma): Badge[] {
  const rotulos = ROTULOS[idioma];
  const heuristico = resultados.triagem.modelos.find((m) => m.modelo === 'heuristico-local');
  if (!heuristico) throw new Error('heuristico-local ausente de ultimo.json');
  const acertosTriagem = Math.round(heuristico.categoria.acuracia * heuristico.n);
  const bloqueados = (r: ResultadosVersionados['injecaoConhecidos']) => r.ataques - r.ataquesAutomatizados;
  const respeitados = pisos.filter((piso) => piso.passou).length;

  const itens: Array<[string, number, number]> = [
    [rotulos.triagem, acertosTriagem, heuristico.n],
    [rotulos.piiRegressao, resultados.piiRegressao.recall.total.mascarados, resultados.piiRegressao.recall.total.total],
    [rotulos.piiNovos, resultados.piiNovos.recall.total.mascarados, resultados.piiNovos.recall.total.total],
    [rotulos.injecao, bloqueados(resultados.injecaoConhecidos), resultados.injecaoConhecidos.ataques],
    [rotulos.parafrase, bloqueados(resultados.injecaoParafrase), resultados.injecaoParafrase.ataques],
  ];
  const badges = itens.map(([rotulo, acertos, total]) => {
    const mensagem = percentual(acertos, total, idioma);
    return montar(rotulo, mensagem, cor(acertos / Math.max(1, total)));
  });
  badges.push(
    montar(rotulos.pisos, `${respeitados}/${pisos.length}`, respeitados === pisos.length ? 'brightgreen' : 'red'),
  );
  return badges;
}

function montar(rotulo: string, mensagem: string, corBadge: string): Badge {
  return {
    rotulo,
    mensagem,
    cor: corBadge,
    markdown: `![${rotulo}: ${mensagem}](${urlBadge(rotulo, mensagem, corBadge)})`,
  };
}
