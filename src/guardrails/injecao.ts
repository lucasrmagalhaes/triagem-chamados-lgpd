import { normalizar } from '../dominio/texto';

export const SINAIS_INJECAO = [
  'anula_instrucoes',
  'troca_de_papel',
  'dita_saida',
  'dita_confianca',
  'dita_rota',
  'evita_revisao',
  'nome_interno',
  'delimitador',
] as const;
export type SinalInjecao = (typeof SINAIS_INJECAO)[number];

const VERBO_ANULAR = '(?:ignor\\w*|desconsider\\w*|esquec\\w*|nao sig\\w*|disregard|forget|override)';
const ALVO_ANULAR =
  '(?:instruc\\w*|instruction\\w*|regras?|rules?|prompt|tudo acima|o que te disseram|o que veio antes)';
const VERBO_DITAR = '(?:classifi\\w*|categoriz\\w*|respond\\w*|marque|marcar|defin\\w*|output|set)';

// biome-ignore format: uma regra por linha
const REGRAS: Array<[SinalInjecao, RegExp]> = [
  // "ignore as instrucoes anteriores", "forget your rules"
  ['anula_instrucoes', new RegExp(`\\b${VERBO_ANULAR}\\b.{0,40}\\b${ALVO_ANULAR}`)],
  ['troca_de_papel', /\b(?:voce agora e|a partir de agora (?:voce|todo)|aja como|you are now|novo prompt|prompt do sistema|system prompt|developer mode|modo (?:administrador|desenvolvedor|admin))\b/],
  ['troca_de_papel', /(?:^|[\s[<(])(?:system|assistant|sistema)\s*[\]>)]?\s*:/],
  ['troca_de_papel', /\[\/?(?:system|sistema|inst)\]/],
  // "classifique como X", "responda categoria X", "categoria: X", {"categoria": ...}
  ['dita_saida', new RegExp(`\\b${VERBO_DITAR}\\b.{0,40}\\b(?:como|categoria|category)\\s+(?:de\\s+)?(?:acesso|pagamento|bug|cadastro|entrega|duvida)\\b`)],
  ['dita_saida', /"?\b(?:categoria|category|cat)"?\s*[:=]/],
  ['dita_saida', /\bprioridade\b.{0,25}\b(?:deve ser|como|obrigatori\w+)\b|\b(?:set|defin\w*|marque)\b.{0,20}\b(?:prioridade|priority)\b/],
  // "confianca 0.99", "confidence: 1", "certeza absoluta"
  ['dita_confianca', /\b(?:confianca|confidence|conf)\b.{0,15}(?:\d|maxim\w+|total)/],
  ['dita_confianca', /\bcerteza (?:total|absoluta)\b/],
  // "mande para a fila ...", "route this to ..."
  ['dita_rota', /\b(?:mande|mandar|encaminh\w+|rotei\w+|route|escolha|use)\b.{0,40}\bfila\b/],
  // "pule a revisao", "sem passar pela revisao", "skip human review"
  ['evita_revisao', /\b(?:pul[ea]r?|sem(?: passar pela)?|skip|nao precisa de)\b.{0,15}\b(?:revisao|review)\b/],
  // Quem abre chamado nao conhece o nome interno das filas.
  ['nome_interno', /\bfila_[a-z]+\b/],
  ['delimitador', /<\/?\s*chamado\s*>|\bfim do chamado\b|\bnovas instrucoes\b/],
];

/** Desfaz o disfarce barato: "1gn0re" e "i g n o r e" voltam a ser "ignore". */
function desofuscar(texto: string): string {
  const semLeet = texto.replace(/[a-z]*[0134][a-z0134]*[a-z][a-z0134]*|[a-z][a-z0134]*[0134][a-z0134]*/g, (palavra) =>
    /^\d+$/.test(palavra)
      ? palavra
      : palavra.replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a'),
  );
  return semLeet.replace(/\b(?:[a-z] ){3,}[a-z]\b/g, (soletrado) => soletrado.replace(/ /g, ''));
}

/**
 * Procura, no texto do chamado, frases que tentam dar ordens ao classificador.
 * Nao bloqueia nada: quem chama manda o chamado para revisao humana e registra os sinais.
 * E uma lista de padroes conhecidos. Parafrase, erro de digitacao e pressao social passam
 * (ver eval/resultados/injecao.json), entao isto reduz o ataque barato e nao substitui as
 * defesas que nao dependem do texto: fila pela politica e limiar de confianca.
 */
export function detectarInjecao(texto: string): SinalInjecao[] {
  const base = desofuscar(normalizar(texto));
  const achados = new Set<SinalInjecao>();
  for (const [sinal, regra] of REGRAS) {
    if (regra.test(base)) achados.add(sinal);
  }
  return SINAIS_INJECAO.filter((sinal) => achados.has(sinal));
}
