import { z } from 'zod';
import { esquemaCriarChamado, esquemaDecisao } from '../dominio/esquema';
import { CATEGORIAS, FILA_REVISAO, FILAS_MODELO, PRIORIDADES } from '../dominio/taxonomia';
import { TIPOS_PII } from '../mascaramento/mascaramento';
import { MOTIVOS_REVISAO } from '../persistencia/tipos';

/**
 * Contrato das respostas. Os mesmos esquemas geram o /openapi.json e validam, nos testes,
 * o que a API devolve de verdade: o documento nao tem como envelhecer sem um teste quebrar.
 */
const dataIso = z.iso.datetime();

export const esquemaChamadoResposta = z.strictObject({
  id: z.uuid(),
  referenciaExterna: z.string().nullable(),
  hashOriginal: z.string().regex(/^[0-9a-f]{64}$/),
  textoMascarado: z.string(),
  tiposPii: z.array(z.enum(TIPOS_PII)),
  categoria: z.enum(CATEGORIAS),
  prioridade: z.enum(PRIORIDADES),
  filaPrevista: z.enum(FILAS_MODELO),
  filaEfetiva: z.enum([...FILAS_MODELO, FILA_REVISAO]),
  confianca: z.number().min(0).max(1),
  limiar: z.number().min(0).max(1),
  justificativa: z.string(),
  modelo: z.string(),
  exemplosUsados: z.array(z.string()),
  tokensEntrada: z.number().int().min(0),
  tokensSaida: z.number().int().min(0),
  latenciaMs: z.number().min(0),
  status: z.enum(['classificado', 'revisao', 'decidido']),
  motivosRevisao: z.array(z.enum(MOTIVOS_REVISAO)),
  decisaoHumana: z
    .strictObject({
      categoria: z.enum(CATEGORIAS),
      prioridade: z.enum(PRIORIDADES),
      fila: z.enum(FILAS_MODELO),
      comentario: z.string().optional(),
    })
    .nullable(),
  criadoEm: dataIso,
  atualizadoEm: dataIso,
});

export const esquemaEventoAuditoria = z.strictObject({
  id: z.uuid(),
  chamadoId: z.uuid().nullable(),
  evento: z.string(),
  detalhe: z.record(z.string(), z.unknown()),
  criadoEm: dataIso,
});

export const esquemaSaude = z.strictObject({
  status: z.literal('ok'),
  banco: z.enum(['memoria', 'postgres']),
  agente: z.string(),
  embedding: z.string(),
  exemplos: z.enum(['pronto', 'vazio', 'incompativel']),
  identificadorEmbedding: z.string(),
  langfuse: z.boolean(),
  limiar: z.number().min(0).max(1),
});

export const esquemaErro = z.strictObject({
  status: z.number().int(),
  mensagem: z.string(),
  campos: z.array(z.string()).optional(),
});

const json = (esquema: unknown) => ({ content: { 'application/json': { schema: esquema } } });
const ref = (nome: string) => ({ $ref: `#/components/schemas/${nome}` });
const erro = (descricao: string) => ({ description: descricao, ...json(ref('Erro')) });
const parametroId = { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } };
const parametroLimite = {
  name: 'limite',
  in: 'query',
  required: false,
  schema: { type: 'integer', minimum: 1, maximum: 200, default: 50 },
};

const ERROS_COMUNS = {
  '401': erro('Token ausente ou invalido (quando API_TOKEN esta definido).'),
  '429': erro('Limite de requisicoes por minuto excedido.'),
};

export function documentoOpenApi(versao: string): Record<string, unknown> {
  const esquema = (zod: z.ZodType, io: 'input' | 'output' = 'output') => {
    const { $schema: _descartado, ...resto } = z.toJSONSchema(zod, { io, unrepresentable: 'any' });
    return resto;
  };
  return {
    openapi: '3.1.0',
    info: {
      title: 'Triagem de chamados com LGPD',
      version: versao,
      description:
        'Classifica chamados de suporte e mascara CPF, email, telefone, nome, CEP, placa, chave Pix aleatória, cartão, RG e CNPJ antes de qualquer embedding ou chamada de modelo. Nenhuma resposta traz o texto original.',
    },
    security: [{ token: [] }],
    paths: {
      '/saude': {
        get: {
          summary: 'Estado do servico. Unica rota de negocio sem token.',
          security: [],
          responses: { '200': { description: 'Servico no ar.', ...json(ref('Saude')) }, '429': ERROS_COMUNS['429'] },
        },
      },
      '/chamados': {
        post: {
          summary: 'Mascara, classifica e grava um chamado.',
          requestBody: { required: true, ...json(ref('CriarChamado')) },
          responses: {
            '201': { description: 'Triagem do chamado, com o texto mascarado.', ...json(ref('Chamado')) },
            '400': erro('Corpo invalido. A resposta lista os campos e nunca repete o conteudo recebido.'),
            '422': erro('O guardrail achou dado pessoal depois do mascaramento; nada foi enviado ao modelo.'),
            ...ERROS_COMUNS,
          },
        },
      },
      '/chamados/{id}': {
        get: {
          summary: 'Triagem de um chamado.',
          parameters: [parametroId],
          responses: {
            '200': { description: 'Chamado.', ...json(ref('Chamado')) },
            '400': erro('Id fora do formato UUID.'),
            '404': erro('Chamado nao encontrado.'),
            ...ERROS_COMUNS,
          },
        },
      },
      '/revisao': {
        get: {
          summary: 'Fila de revisao humana, mais antigos primeiro.',
          parameters: [parametroLimite],
          responses: {
            '200': { description: 'Chamados em revisao.', ...json({ type: 'array', items: ref('Chamado') }) },
            ...ERROS_COMUNS,
          },
        },
      },
      '/revisao/{id}/decisao': {
        post: {
          summary: 'Grava a decisao humana. Vale uma vez, so para chamado em revisao.',
          parameters: [parametroId],
          requestBody: { required: true, ...json(ref('Decisao')) },
          responses: {
            '201': { description: 'Chamado decidido. O comentario e gravado mascarado.', ...json(ref('Chamado')) },
            '400': erro('Corpo ou id invalido.'),
            '404': erro('Chamado nao encontrado.'),
            '409': erro('Chamado ja decidido ou fora da revisao.'),
            ...ERROS_COMUNS,
          },
        },
      },
      '/auditoria': {
        get: {
          summary: 'Eventos de auditoria mais recentes, em ordem cronologica. So metadados e hash.',
          parameters: [
            { name: 'chamadoId', in: 'query', required: false, schema: { type: 'string', format: 'uuid' } },
            parametroLimite,
          ],
          responses: {
            '200': { description: 'Eventos.', ...json({ type: 'array', items: ref('EventoAuditoria') }) },
            '400': erro('chamadoId fora do formato UUID.'),
            ...ERROS_COMUNS,
          },
        },
      },
    },
    components: {
      securitySchemes: {
        token: {
          type: 'http',
          scheme: 'bearer',
          description: 'Valor de API_TOKEN. Sem a variavel, a API fica aberta.',
        },
      },
      schemas: {
        CriarChamado: esquema(esquemaCriarChamado, 'input'),
        Decisao: esquema(esquemaDecisao, 'input'),
        Chamado: esquema(esquemaChamadoResposta),
        EventoAuditoria: esquema(esquemaEventoAuditoria),
        Saude: esquema(esquemaSaude),
        Erro: esquema(esquemaErro),
      },
    },
  };
}
