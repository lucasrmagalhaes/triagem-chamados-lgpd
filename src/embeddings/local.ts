import { normalizar } from '../dominio/texto';

/** Muda quando a receita do vetor muda: vetores de versoes diferentes nao se comparam. */
export const IDENTIFICADOR_EMBEDDING_LOCAL = 'local/hash-256-v2';

// biome-ignore format: lista compacta
const SEM_SINAL = new Set([
  'que', 'pra', 'para', 'por', 'com', 'sem', 'nao', 'naum', 'mais', 'mas', 'meu', 'minha', 'voce', 'ele',
  'ela', 'isso', 'esse', 'essa', 'este', 'esta', 'aqui', 'opa', 'bom', 'dia', 'boa', 'tarde', 'fala',
  'pessoal', 'desculpa', 'texto', 'valeu', 'obrigado', 'obrigada', 'abs', 'blz', 'aff', 'sla', 'mano', 'vei',
  'tbm', 'tambem', 'foi', 'ser', 'tem', 'ter', 'estao', 'muito', 'como', 'quando', 'ate', 'desde', 'ontem',
  'hoje', 'cpf', 'email', 'telefone', 'nome', 'dos', 'das', 'nos', 'nas', 'uma',
]);

/**
 * Vetor lexical sem modelo: cada palavra e cada trigrama de letras cai num balde por hash.
 * Saudacao, giria, palavra funcional e marcador de mascara ("[CPF_1]") ficam de fora, porque
 * aproximavam chamados pelo jeito de escrever e nao pelo assunto. Bigramas tambem sairam.
 * As duas escolhas foram feitas na validacao cruzada do treino, sem olhar o holdout.
 */
export function embeddingLocal(texto: string, dimensoes: number): number[] {
  const vetor = new Array<number>(dimensoes).fill(0);
  const base = normalizar(texto).replace(/\[[a-z]+_\d+\]/g, ' ');
  const tokens = base.split(/[^a-z0-9]+/).filter((token) => token.length >= 3 && !SEM_SINAL.has(token));
  const pecas = [...tokens];
  for (const token of tokens) {
    for (let i = 0; i < token.length - 2; i += 1) pecas.push(`#${token.slice(i, i + 3)}`);
  }

  for (const peca of pecas) {
    const hash = hash32(peca);
    vetor[hash % dimensoes] += 1;
    vetor[(hash >>> 8) % dimensoes] += 0.5;
  }

  let norma = 0;
  for (const valor of vetor) norma += valor * valor;
  norma = Math.sqrt(norma);
  if (norma === 0) return vetor;
  return vetor.map((valor) => valor / norma);
}

export function similaridadeCosseno(a: number[], b: number[]): number {
  const limite = Math.min(a.length, b.length);
  let produto = 0;
  let normaA = 0;
  let normaB = 0;
  for (let i = 0; i < limite; i += 1) {
    produto += a[i] * b[i];
    normaA += a[i] * a[i];
    normaB += b[i] * b[i];
  }
  if (normaA === 0 || normaB === 0) return 0;
  return produto / (Math.sqrt(normaA) * Math.sqrt(normaB));
}

function hash32(valor: string): number {
  let hash = 2166136261;
  for (let i = 0; i < valor.length; i += 1) {
    hash ^= valor.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
