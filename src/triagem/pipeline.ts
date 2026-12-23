import { createHash, createHmac, randomUUID } from 'node:crypto';
import type { AgenteTriagem } from '../agente/tipos';
import { filaPorPolitica } from '../agente/politica';
import { EXEMPLOS_K, FILA_REVISAO, type FilaEfetiva, type FilaModelo } from '../dominio/taxonomia';
import type { Embutidor } from '../embeddings/servico';
import { assertSemPii, mascararTexto, type TipoPii } from '../mascaramento/mascaramento';
import { detectarInjecao, type SinalInjecao } from '../guardrails/injecao';
import type { Banco, MotivoRevisao, RegistroChamado } from '../persistencia/tipos';

export type DecisaoTriagem = {
  hashOriginal: string;
  textoMascarado: string;
  tiposPii: TipoPii[];
  categoria: RegistroChamado['categoria'];
  prioridade: RegistroChamado['prioridade'];
  filaPrevista: FilaModelo;
  /** Fila que o agente respondeu. Quando difere da politica, vale a politica e o chamado vai para revisao. */
  filaDoAgente: FilaModelo;
  filaDivergente: boolean;
  filaEfetiva: FilaEfetiva;
  confianca: number;
  limiar: number;
  revisaoHumana: boolean;
  motivosRevisao: MotivoRevisao[];
  /** Frases do chamado que tentam dar ordens ao classificador. Qualquer sinal manda para revisao. */
  sinaisInjecao: SinalInjecao[];
  justificativa: string;
  modelo: string;
  exemplosUsados: string[];
  tokensEntrada: number;
  tokensSaida: number;
  latenciaMs: number;
};

export class PipelineTriagem {
  constructor(
    private readonly embeddings: Embutidor,
    private readonly banco: Banco,
    private readonly agente: AgenteTriagem,
    private readonly limiar: number,
    private readonly segredoHash?: string,
    private readonly opcoes: { guardrailInjecao?: boolean } = {},
  ) {}

  hash(texto: string): string {
    return hashTexto(texto, this.segredoHash);
  }

  async classificar(texto: string): Promise<DecisaoTriagem> {
    const mascara = mascararTexto(texto);
    assertSemPii(mascara.texto);
    const inicio = Date.now();
    const vetor = await this.embeddings.embed(mascara.texto);
    const exemplos = await this.banco.buscarExemplos(vetor, EXEMPLOS_K);
    for (const exemplo of exemplos) assertSemPii(exemplo.textoMascarado);
    const resultado = await this.agente.classificar({ textoMascarado: mascara.texto, exemplos });
    // A fila e regra de negocio: sai da politica aplicada a categoria e a prioridade que o agente deu.
    // Um modelo confuso, ou um chamado escrito para manipular o modelo, nao escolhe a fila sozinho.
    const filaPrevista = filaPorPolitica(resultado.categoria, mascara.texto, resultado.prioridade);
    const filaDivergente = resultado.fila !== filaPrevista;
    const sinaisInjecao = this.opcoes.guardrailInjecao === false ? [] : detectarInjecao(mascara.texto);
    const motivosRevisao: MotivoRevisao[] = [];
    if (resultado.confianca < this.limiar) motivosRevisao.push('confianca_baixa');
    if (filaDivergente) motivosRevisao.push('fila_divergente');
    if (sinaisInjecao.length > 0) motivosRevisao.push('sinal_de_injecao');
    const revisaoHumana = motivosRevisao.length > 0;
    return {
      hashOriginal: this.hash(texto),
      textoMascarado: mascara.texto,
      tiposPii: mascara.tipos,
      categoria: resultado.categoria,
      prioridade: resultado.prioridade,
      filaPrevista,
      filaDoAgente: resultado.fila,
      filaDivergente,
      filaEfetiva: revisaoHumana ? FILA_REVISAO : filaPrevista,
      confianca: resultado.confianca,
      limiar: this.limiar,
      revisaoHumana,
      motivosRevisao,
      sinaisInjecao,
      justificativa: mascararTexto(resultado.justificativa).texto,
      modelo: resultado.modelo,
      exemplosUsados: resultado.exemplosUsados,
      tokensEntrada: resultado.tokensEntrada,
      tokensSaida: resultado.tokensSaida,
      latenciaMs: Date.now() - inicio,
    };
  }
}

export class NaoEncontrado extends Error {
  readonly status = 404;

  constructor() {
    super('Chamado nao encontrado.');
    this.name = 'NaoEncontrado';
  }
}

export class ConflitoEstado extends Error {
  readonly status = 409;

  constructor(statusAtual: string) {
    super(`O chamado nao esta na fila de revisao. Status atual: ${statusAtual}.`);
    this.name = 'ConflitoEstado';
  }
}

export class TriagemService {
  constructor(
    private readonly pipeline: PipelineTriagem,
    private readonly banco: Banco,
    private readonly info: {
      banco: 'memoria' | 'postgres';
      embedding: string;
      langfuse: boolean;
      limiar: number;
      agente?: string;
    },
  ) {}

  async triar(entrada: { texto: string; referenciaExterna?: string }): Promise<RegistroChamado> {
    const hashOriginal = this.pipeline.hash(entrada.texto);
    let decisao: DecisaoTriagem;
    try {
      decisao = await this.pipeline.classificar(entrada.texto);
    } catch (erro) {
      const tipos = (erro as { tipos?: TipoPii[] }).tipos;
      if (tipos) {
        await this.banco.registrarAuditoria({
          id: randomUUID(),
          chamadoId: null,
          evento: 'bloqueio_pii',
          detalhe: { tipos, hashOriginal },
          criadoEm: new Date().toISOString(),
        });
      }
      throw erro;
    }

    const agora = new Date().toISOString();
    const registro: RegistroChamado = {
      id: randomUUID(),
      referenciaExterna: entrada.referenciaExterna ?? null,
      hashOriginal: decisao.hashOriginal,
      textoMascarado: decisao.textoMascarado,
      tiposPii: decisao.tiposPii,
      categoria: decisao.categoria,
      prioridade: decisao.prioridade,
      filaPrevista: decisao.filaPrevista,
      filaEfetiva: decisao.filaEfetiva,
      confianca: decisao.confianca,
      limiar: decisao.limiar,
      justificativa: decisao.justificativa,
      modelo: decisao.modelo,
      exemplosUsados: decisao.exemplosUsados,
      tokensEntrada: decisao.tokensEntrada,
      tokensSaida: decisao.tokensSaida,
      latenciaMs: decisao.latenciaMs,
      status: decisao.revisaoHumana ? 'revisao' : 'classificado',
      motivosRevisao: decisao.motivosRevisao,
      decisaoHumana: null,
      criadoEm: agora,
      atualizadoEm: agora,
    };
    await this.banco.inserirChamado(registro);
    await this.banco.registrarAuditoria({
      id: randomUUID(),
      chamadoId: registro.id,
      evento: decisao.revisaoHumana ? 'encaminhado_revisao' : 'triagem_concluida',
      detalhe: {
        modelo: registro.modelo,
        categoria: registro.categoria,
        prioridade: registro.prioridade,
        filaPrevista: registro.filaPrevista,
        filaEfetiva: registro.filaEfetiva,
        filaDoAgente: decisao.filaDoAgente,
        filaDivergente: decisao.filaDivergente,
        motivosRevisao: decisao.motivosRevisao,
        sinaisInjecao: decisao.sinaisInjecao,
        confianca: registro.confianca,
        limiar: registro.limiar,
        tiposPii: registro.tiposPii,
        exemplosUsados: registro.exemplosUsados,
        tokensEntrada: registro.tokensEntrada,
        tokensSaida: registro.tokensSaida,
        latenciaMs: registro.latenciaMs,
      },
      criadoEm: agora,
    });
    return registro;
  }

  async obter(id: string): Promise<RegistroChamado> {
    const chamado = await this.banco.obterChamado(id);
    if (!chamado) throw new NaoEncontrado();
    return chamado;
  }

  async listarRevisao(limite: number): Promise<RegistroChamado[]> {
    return this.banco.listarChamados('revisao', limite);
  }

  async decidir(
    id: string,
    entrada: {
      categoria: RegistroChamado['categoria'];
      prioridade: RegistroChamado['prioridade'];
      fila: FilaModelo;
      comentario?: string;
    },
  ): Promise<RegistroChamado> {
    const chamado = await this.obter(id);
    if (chamado.status !== 'revisao') throw new ConflitoEstado(chamado.status);
    const comentario = entrada.comentario ? mascararTexto(entrada.comentario).texto : undefined;
    const decisao = {
      categoria: entrada.categoria,
      prioridade: entrada.prioridade,
      fila: entrada.fila,
      comentario,
    };
    // O banco confere o status de novo: duas decisoes simultaneas nao gravam duas vezes.
    const gravou = await this.banco.decidirChamado(id, decisao, entrada.fila);
    if (!gravou) throw new ConflitoEstado('decidido');
    await this.banco.registrarAuditoria({
      id: randomUUID(),
      chamadoId: id,
      evento: 'decisao_humana',
      detalhe: { ...decisao, filaPrevista: chamado.filaPrevista, modelo: chamado.modelo },
      criadoEm: new Date().toISOString(),
    });
    return this.obter(id);
  }

  listarAuditoria(chamadoId: string | undefined, limite: number) {
    return this.banco.listarAuditoria(chamadoId, limite);
  }

  descrever() {
    return {
      status: 'ok' as const,
      banco: this.info.banco,
      agente: this.info.agente ?? 'desconhecido',
      embedding: this.info.embedding,
      exemplos: this.banco.estadoExemplos,
      identificadorEmbedding: this.banco.identificadorEmbedding,
      langfuse: this.info.langfuse,
      limiar: this.info.limiar,
    };
  }
}

/**
 * Identificador de correlacao com o helpdesk. Com segredo, e um HMAC-SHA256: quem le o banco
 * nao consegue testar CPFs candidatos contra o hash. Sem segredo, cai no SHA-256 puro.
 */
export function hashTexto(texto: string, segredo?: string): string {
  if (segredo) return createHmac('sha256', segredo).update(texto).digest('hex');
  return createHash('sha256').update(texto).digest('hex');
}
