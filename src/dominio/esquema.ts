import { z } from 'zod';
import { detectarPii } from '../mascaramento/mascaramento';
import { CATEGORIAS, FILAS_MODELO, PRIORIDADES, SPLITS, TIPOS_AMOSTRA } from './taxonomia';

export const esquemaTriagem = z.object({
  categoria: z.enum(CATEGORIAS),
  prioridade: z.enum(PRIORIDADES),
  fila: z.enum(FILAS_MODELO),
  confianca: z.number().min(0).max(1),
  justificativa: z.string().min(1).max(400),
});

export type SaidaModelo = z.infer<typeof esquemaTriagem>;

export const esquemaCriarChamado = z.object({
  texto: z.string().trim().min(5).max(4000),
  // Identificador do chamado no helpdesk. Fica cru no banco e na resposta, entao so aceita
  // formato de codigo e recusa o que o detector reconhece como dado pessoal.
  referenciaExterna: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._:#/-]{0,79}$/, 'use apenas letras, numeros e . _ : # / -')
    .refine((valor) => detectarPii(valor).length === 0, 'a referencia parece conter dado pessoal')
    .optional(),
});

export const esquemaId = z.uuid();

export const esquemaDecisao = z.object({
  categoria: z.enum(CATEGORIAS),
  prioridade: z.enum(PRIORIDADES),
  fila: z.enum(FILAS_MODELO),
  comentario: z.string().trim().max(500).optional(),
});

export const esquemaRotulo = z.object({
  id: z.string(),
  texto: z.string().min(1),
  categoria: z.enum(CATEGORIAS),
  prioridade: z.enum(PRIORIDADES),
  fila: z.enum(FILAS_MODELO),
  ambiguo: z.boolean(),
  tipo: z.enum(TIPOS_AMOSTRA),
  /** Identificador da frase-base. Itens do mesmo grupo nunca ficam em splits diferentes. */
  grupo: z.string().min(1),
  split: z.enum(SPLITS),
});

export type ChamadoRotulado = z.infer<typeof esquemaRotulo>;
