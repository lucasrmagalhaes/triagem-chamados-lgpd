import { AgenteHeuristico } from '../agente/heuristico';
import type { AgenteTriagem } from '../agente/tipos';
import { AgenteHibrido, AgenteVizinhos } from '../agente/vizinhos';
import { carregarExemplos } from '../composicao';
import type { ChamadoRotulado } from '../dominio/esquema';
import { DIMENSOES_EMBEDDING, EXEMPLOS_K } from '../dominio/taxonomia';
import { IDENTIFICADOR_EMBEDDING_LOCAL } from '../embeddings/local';
import { type Embutidor, ServicoEmbedding } from '../embeddings/servico';
import { mascararTexto } from '../mascaramento/mascaramento';
import { BancoMemoria } from '../persistencia/memoria';
import { PipelineTriagem } from '../triagem/pipeline';
import { curvaDeLimiar, erroDeCalibracao, escolherLimiar, type PontoLimiar } from './limiar';
import type { PrecoModelo } from './precos';
import { type ConsultaRecuperacao, type ResumoRecuperacao, resumirRecuperacao } from './recuperacao';
import { type ItemAvaliado, type ResumoModelo, resumirAvaliacao } from './rodar';

export const DOBRAS = 5;
/** Acuracia de categoria exigida dos chamados que seguem sem revisao humana. */
export const META_AUTOMACAO = 0.9;
const IDENTIFICADOR_LOCAL = IDENTIFICADOR_EMBEDDING_LOCAL;

export type AvaliacaoLocal = ResumoModelo & {
  validacaoCruzada: {
    n: number;
    acuraciaCategoria: number;
    acuraciaPrioridade: number;
    curva: PontoLimiar[];
  };
  /** Escolhido so com a validacao cruzada do treino. null: nenhum limiar chega a meta. */
  limiarCalibrado: number | null;
  /** Holdout no limiar calibrado. */
  noLimiarCalibrado: { cobertura: number; automatizados: number; acuraciaAutomatizados: number | null } | null;
  curvaHoldout: PontoLimiar[];
  /** ECE da confianca contra o acerto de categoria. */
  calibracao: { eceHoldout: number; eceValidacaoCruzada: number };
  /** Erros de categoria no holdout, para leitura caso a caso. */
  erros: Array<{ id: string; tipo: string; esperado: string; previsto: string; confianca: number }>;
};

export type RelatorioLocal = {
  holdout: number;
  treino: number;
  dobras: number;
  metaAutomacao: number;
  limiarPadrao: number;
  recuperacao: { holdout: ResumoRecuperacao; validacaoCruzada: ResumoRecuperacao };
  modelos: AvaliacaoLocal[];
};

export function agentesLocais(): AgenteTriagem[] {
  return [new AgenteHeuristico(), new AgenteVizinhos(), new AgenteHibrido()];
}

export function embeddingLocalPadrao(): ServicoEmbedding {
  return new ServicoEmbedding('local', 'local', DIMENSOES_EMBEDDING);
}

export async function bancoDeExemplos(treino: ChamadoRotulado[], embeddings: Embutidor): Promise<BancoMemoria> {
  const banco = new BancoMemoria();
  await banco.substituirExemplos(await carregarExemplos(treino, embeddings), IDENTIFICADOR_LOCAL);
  return banco;
}

/** Passa cada item de teste pelo pipeline inteiro (mascara, embedding, vizinhos do treino, agente). */
export async function classificarDivisao(opcoes: {
  agente: AgenteTriagem;
  treino: ChamadoRotulado[];
  teste: ChamadoRotulado[];
  limiar: number;
  embeddings?: Embutidor;
  banco?: BancoMemoria;
}): Promise<ItemAvaliado[]> {
  const embeddings = opcoes.embeddings ?? embeddingLocalPadrao();
  const banco = opcoes.banco ?? (await bancoDeExemplos(opcoes.treino, embeddings));
  const pipeline = new PipelineTriagem(embeddings, banco, opcoes.agente, opcoes.limiar);
  const itens: ItemAvaliado[] = [];
  for (const item of opcoes.teste) {
    const inicio = performance.now();
    const decisao = await pipeline.classificar(item.texto);
    itens.push({
      id: item.id,
      tipo: item.tipo,
      confianca: decisao.confianca,
      latenciaMs: performance.now() - inicio,
      tokensEntrada: decisao.tokensEntrada,
      tokensSaida: decisao.tokensSaida,
      gold: { categoria: item.categoria, prioridade: item.prioridade, fila: item.fila },
      pred: { categoria: decisao.categoria, prioridade: decisao.prioridade, fila: decisao.filaPrevista },
    });
  }
  return itens;
}

/** Dobras por grupo: a frase-base de um chamado nunca esta no treino da dobra que o avalia. */
export function dobrasPorGrupo(itens: ChamadoRotulado[], dobras = DOBRAS): ChamadoRotulado[][] {
  const grupos = [...new Set(itens.map((item) => item.grupo))].sort();
  const dobraDoGrupo = new Map(grupos.map((grupo, indice) => [grupo, indice % dobras]));
  return Array.from({ length: dobras }, (_, dobra) => itens.filter((item) => dobraDoGrupo.get(item.grupo) === dobra));
}

async function vizinhosDe(
  treino: ChamadoRotulado[],
  teste: ChamadoRotulado[],
  embeddings: Embutidor,
): Promise<ConsultaRecuperacao[]> {
  const banco = await bancoDeExemplos(treino, embeddings);
  const saida: ConsultaRecuperacao[] = [];
  for (const item of teste) {
    const vetor = await embeddings.embed(mascararTexto(item.texto).texto);
    saida.push({ categoria: item.categoria, vizinhos: await banco.buscarExemplos(vetor, EXEMPLOS_K) });
  }
  return saida;
}

export async function avaliarLocais(opcoes: {
  dataset: ChamadoRotulado[];
  limiarPadrao: number;
  precos?: Record<string, PrecoModelo>;
  agentes?: AgenteTriagem[];
  /** Troca o embedding por hash por outro (ver experimentos/embedding-semantico). */
  embeddings?: Embutidor;
}): Promise<RelatorioLocal> {
  const embeddings = opcoes.embeddings ?? embeddingLocalPadrao();
  const treino = opcoes.dataset.filter((item) => item.split === 'treino');
  const holdout = opcoes.dataset.filter((item) => item.split === 'avaliacao');
  const dobras = dobrasPorGrupo(treino);
  const acertou = (item: ItemAvaliado) => item.gold.categoria === item.pred.categoria;

  const modelos: AvaliacaoLocal[] = [];
  for (const agente of opcoes.agentes ?? agentesLocais()) {
    const cruzada: ItemAvaliado[] = [];
    for (const dobra of dobras) {
      const ids = new Set(dobra.map((item) => item.id));
      cruzada.push(
        ...(await classificarDivisao({
          agente,
          treino: treino.filter((item) => !ids.has(item.id)),
          teste: dobra,
          limiar: opcoes.limiarPadrao,
          embeddings,
        })),
      );
    }
    const curva = curvaDeLimiar(cruzada.map((item) => ({ confianca: item.confianca, acertou: acertou(item) })));
    const limiarCalibrado = escolherLimiar(curva, META_AUTOMACAO);

    const itens = await classificarDivisao({
      agente,
      treino,
      teste: holdout,
      limiar: opcoes.limiarPadrao,
      embeddings,
    });
    const curvaHoldout = curvaDeLimiar(itens.map((item) => ({ confianca: item.confianca, acertou: acertou(item) })));
    const ponto = curvaHoldout.find((item) => item.limiar === limiarCalibrado);
    modelos.push({
      ...resumirAvaliacao(agente.modelo, 'local', itens, opcoes.limiarPadrao, opcoes.precos),
      validacaoCruzada: {
        n: cruzada.length,
        acuraciaCategoria: cruzada.filter(acertou).length / Math.max(1, cruzada.length),
        acuraciaPrioridade:
          cruzada.filter((item) => item.gold.prioridade === item.pred.prioridade).length / Math.max(1, cruzada.length),
        curva,
      },
      limiarCalibrado,
      noLimiarCalibrado: ponto
        ? { cobertura: ponto.cobertura, automatizados: ponto.automatizados, acuraciaAutomatizados: ponto.acuracia }
        : null,
      curvaHoldout,
      calibracao: {
        eceHoldout: erroDeCalibracao(itens.map((item) => ({ confianca: item.confianca, acertou: acertou(item) }))),
        eceValidacaoCruzada: erroDeCalibracao(
          cruzada.map((item) => ({ confianca: item.confianca, acertou: acertou(item) })),
        ),
      },
      erros: itens
        .filter((item) => !acertou(item))
        .map((item) => ({
          id: item.id,
          tipo: item.tipo,
          esperado: item.gold.categoria,
          previsto: item.pred.categoria,
          confianca: item.confianca,
        })),
    });
  }

  const consultasCruzadas: ConsultaRecuperacao[] = [];
  for (const dobra of dobras) {
    const ids = new Set(dobra.map((item) => item.id));
    consultasCruzadas.push(
      ...(await vizinhosDe(
        treino.filter((item) => !ids.has(item.id)),
        dobra,
        embeddings,
      )),
    );
  }
  const categoriasTreino = treino.map((item) => item.categoria);
  return {
    holdout: holdout.length,
    treino: treino.length,
    dobras: DOBRAS,
    metaAutomacao: META_AUTOMACAO,
    limiarPadrao: opcoes.limiarPadrao,
    recuperacao: {
      holdout: resumirRecuperacao(await vizinhosDe(treino, holdout, embeddings), EXEMPLOS_K, categoriasTreino),
      validacaoCruzada: resumirRecuperacao(consultasCruzadas, EXEMPLOS_K, categoriasTreino),
    },
    modelos,
  };
}
