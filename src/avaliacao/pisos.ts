import { readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

/**
 * Pisos de qualidade declarados em eval/pisos.json. O CI roda as avaliacoes e falha se alguma
 * metrica dos relatorios versionados ficar abaixo do minimo (ou acima do maximo, para taxas de erro).
 *
 * O caminho de cada metrica e uma lista de segmentos separados por ponto. Um segmento
 * `lista[campo=valor]` escolhe o item da lista com aquele campo; `length` conta uma lista.
 */
const esquemaPiso = z
  .strictObject({
    id: z.string().min(1),
    descricao: z.string().min(1),
    arquivo: z.string().regex(/^[a-z0-9-]+\.json$/),
    caminho: z.string().min(1),
    minimo: z.number().optional(),
    maximo: z.number().optional(),
  })
  .refine((piso) => (piso.minimo === undefined) !== (piso.maximo === undefined), {
    message: 'cada piso declara exatamente um entre minimo e maximo',
  });

export const esquemaPisos = z.strictObject({
  descricao: z.string(),
  pisos: z.array(esquemaPiso).min(1),
});

export type Piso = z.infer<typeof esquemaPiso>;
export type Pisos = z.infer<typeof esquemaPisos>;

export type ResultadoPiso = Piso & { valor: number | null; passou: boolean; erro?: string };

export function lerPisos(caminho = path.join(process.cwd(), 'eval', 'pisos.json')): Pisos {
  return esquemaPisos.parse(JSON.parse(readFileSync(caminho, 'utf8')));
}

export function lerMetrica(objeto: unknown, caminho: string): number {
  let atual: unknown = objeto;
  for (const segmento of caminho.split('.')) {
    const seletor = /^([^[\]]+)\[([^=\]]+)=([^\]]+)\]$/.exec(segmento);
    if (seletor) {
      const [, campo, chave, valor] = seletor;
      const lista = (atual as Record<string, unknown> | undefined)?.[campo];
      if (!Array.isArray(lista)) throw new Error(`${campo} nao e uma lista`);
      atual = lista.find((item) => String((item as Record<string, unknown>)[chave]) === valor);
      if (atual === undefined) throw new Error(`nenhum item de ${campo} com ${chave}=${valor}`);
    } else if (segmento === 'length' && Array.isArray(atual)) {
      atual = atual.length;
    } else {
      if (atual === null || typeof atual !== 'object' || !(segmento in atual)) {
        throw new Error(`campo ausente: ${segmento}`);
      }
      atual = (atual as Record<string, unknown>)[segmento];
    }
  }
  if (typeof atual !== 'number' || Number.isNaN(atual)) throw new Error(`${caminho} nao e um numero`);
  return atual;
}

/** Tolerancia de arredondamento: um piso igual ao valor medido passa. */
const EPSILON = 1e-9;

export function conferirPisos(pisos: Pisos, resultados: Record<string, unknown>): ResultadoPiso[] {
  return pisos.pisos.map((piso) => {
    const arquivo = resultados[piso.arquivo];
    if (arquivo === undefined) return { ...piso, valor: null, passou: false, erro: `arquivo ausente: ${piso.arquivo}` };
    try {
      const valor = lerMetrica(arquivo, piso.caminho);
      const passou = piso.minimo !== undefined ? valor >= piso.minimo - EPSILON : valor <= (piso.maximo ?? 0) + EPSILON;
      return { ...piso, valor, passou };
    } catch (erro) {
      return { ...piso, valor: null, passou: false, erro: erro instanceof Error ? erro.message : String(erro) };
    }
  });
}

export function lerResultadosVersionados(
  arquivos: string[],
  pasta = path.join(process.cwd(), 'eval', 'resultados'),
): Record<string, unknown> {
  const saida: Record<string, unknown> = {};
  for (const arquivo of arquivos) {
    try {
      saida[arquivo] = JSON.parse(readFileSync(path.join(pasta, arquivo), 'utf8'));
    } catch {
      // Ausente: conferirPisos reporta o piso como falha, com o nome do arquivo.
    }
  }
  return saida;
}
