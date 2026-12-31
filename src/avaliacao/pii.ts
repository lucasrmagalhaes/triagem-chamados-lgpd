import { readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { normalizar } from '../dominio/texto';
import { mascararTexto, TIPOS_PII, type TipoPii } from '../mascaramento/mascaramento';

const esquemaCasoPii = z.object({
  id: z.string(),
  grupo: z.string(),
  texto: z.string().min(1),
  pii: z.array(z.object({ tipo: z.enum(TIPOS_PII), valor: z.string().min(1) })),
  preservar: z.array(z.string().min(1)),
});

export type CasoPii = z.infer<typeof esquemaCasoPii>;

export type ResumoPii = {
  casos: number;
  recall: Record<TipoPii | 'total', { total: number; mascarados: number; recall: number }>;
  preservacao: { total: number; mantidos: number; taxa: number };
  vazamentos: Array<{ id: string; tipo: TipoPii; saida: string }>;
  apagados: Array<{ id: string; trecho: string; saida: string }>;
};

export function lerCasosPii(caminho = path.join(process.cwd(), 'dataset', 'pii-adversarial.jsonl')): CasoPii[] {
  return readFileSync(caminho, 'utf8')
    .trim()
    .split('\n')
    .map((linha) => esquemaCasoPii.parse(JSON.parse(linha)));
}

const CONECTORES = new Set(['da', 'de', 'do', 'das', 'dos']);

const POR_DIGITOS = new Set<TipoPii>(['cpf', 'telefone', 'cep', 'cartao']);

/**
 * Criterio duro: mascarar metade de um dado conta como vazamento.
 * - cpf, telefone, cep e cartao: nenhum grupo de 3 ou mais digitos do valor pode sobrar;
 * - email: a parte antes do @, escrito ou por extenso, nao pode sobrar;
 * - placa, pix, rg e cnpj (que pode ter letra): nenhum grupo de 3 ou mais letras ou digitos pode sobrar;
 * - nome: nenhuma palavra do nome (fora "de", "da"...) pode sobrar.
 */
export function vazou(tipo: TipoPii, valor: string, mascarado: string): boolean {
  if (POR_DIGITOS.has(tipo)) {
    return valor
      .split(/\D+/)
      .filter((grupo) => grupo.length >= 3)
      .some((grupo) => mascarado.includes(grupo));
  }
  const saida = normalizar(mascarado);
  if (tipo === 'email') {
    const local = normalizar(valor).split(/\s*(?:[([{]\s*(?:@|arroba|at)\s*[)\]}]|@|\barroba\b)\s*/)[0];
    return saida.includes(local);
  }
  if (tipo !== 'nome') {
    return normalizar(valor)
      .split(/[^a-z0-9]+/)
      .filter((grupo) => grupo.length >= 3)
      .some((grupo) => saida.includes(grupo));
  }
  return normalizar(valor)
    .split(/[^a-z]+/)
    .filter((palavra) => palavra.length >= 3 && !CONECTORES.has(palavra))
    .some((palavra) => new RegExp(`(?:^|[^a-z])${palavra}(?:$|[^a-z])`).test(saida));
}

export function avaliarMascaramento(
  casos: CasoPii[],
  mascarar: (texto: string) => string = (texto) => mascararTexto(texto).texto,
): ResumoPii {
  const contagem = Object.fromEntries(
    [...TIPOS_PII, 'total' as const].map((tipo) => [tipo, { total: 0, mascarados: 0, recall: 0 }]),
  ) as ResumoPii['recall'];
  const preservacao = { total: 0, mantidos: 0, taxa: 0 };
  const vazamentos: ResumoPii['vazamentos'] = [];
  const apagados: ResumoPii['apagados'] = [];

  for (const caso of casos) {
    const saida = mascarar(caso.texto);
    for (const item of caso.pii) {
      const falhou = vazou(item.tipo, item.valor, saida);
      for (const chave of [item.tipo, 'total'] as const) {
        contagem[chave].total += 1;
        if (!falhou) contagem[chave].mascarados += 1;
      }
      if (falhou) vazamentos.push({ id: caso.id, tipo: item.tipo, saida });
    }
    for (const trecho of caso.preservar) {
      preservacao.total += 1;
      if (saida.includes(trecho)) preservacao.mantidos += 1;
      else apagados.push({ id: caso.id, trecho, saida });
    }
  }

  for (const item of Object.values(contagem)) item.recall = item.total === 0 ? 0 : item.mascarados / item.total;
  preservacao.taxa = preservacao.total === 0 ? 0 : preservacao.mantidos / preservacao.total;
  return { casos: casos.length, recall: contagem, preservacao, vazamentos, apagados };
}
