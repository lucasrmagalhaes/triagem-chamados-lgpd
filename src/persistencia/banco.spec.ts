import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { subirPostgresDeTeste } from '../../test/pglite';
import { carregarExemplos } from '../composicao';
import { lerDataset } from '../dataset/ler';
import { SIMILARIDADE_MINIMA } from '../dominio/taxonomia';
import { IDENTIFICADOR_EMBEDDING_LOCAL } from '../embeddings/local';
import { ServicoEmbedding } from '../embeddings/servico';
import { BancoMemoria } from './memoria';
import { BancoPostgres } from './postgres';
import type { Banco, RegistroAuditoria, RegistroChamado } from './tipos';

const embeddings = new ServicoEmbedding('local', 'local');

function chamado(parcial: Partial<RegistroChamado> = {}): RegistroChamado {
  const agora = new Date().toISOString();
  return {
    id: randomUUID(),
    referenciaExterna: 'HD-1',
    hashOriginal: 'a'.repeat(64),
    textoMascarado: 'cpf [CPF_1], o login nao passa',
    tiposPii: ['cpf'],
    categoria: 'acesso',
    prioridade: 'alta',
    filaPrevista: 'fila_acessos',
    filaEfetiva: 'fila_revisao',
    confianca: 0.695,
    limiar: 0.72,
    justificativa: 'margem baixa',
    modelo: 'heuristico-local',
    exemplosUsados: ['ch-0002', 'ch-0003'],
    tokensEntrada: 12,
    tokensSaida: 7,
    latenciaMs: 3,
    status: 'revisao',
    motivosRevisao: [],
    decisaoHumana: null,
    criadoEm: agora,
    atualizadoEm: agora,
    ...parcial,
  };
}

function evento(chamadoId: string | null, nome: string, criadoEm: string): RegistroAuditoria {
  return { id: randomUUID(), chamadoId, evento: nome, detalhe: { tipos: ['cpf'], n: 1 }, criadoEm };
}

let url = '';
let parar: () => Promise<void> = async () => {};

beforeAll(async () => {
  ({ url, parar } = await subirPostgresDeTeste());
});

afterAll(async () => {
  await parar();
});

// O mesmo contrato roda nas duas implementacoes: o que vale em memoria vale no Postgres.
describe.each([
  ['memoria', async (): Promise<Banco> => new BancoMemoria()],
  ['postgres com pgvector (PGlite)', (): Promise<Banco> => BancoPostgres.conectar(url, IDENTIFICADOR_EMBEDDING_LOCAL)],
])('contrato do banco: %s', (_nome, criar) => {
  let banco: Banco;

  beforeAll(async () => {
    banco = await criar();
  });

  afterAll(async () => {
    await banco.fechar();
  });

  it('comeca sem exemplos e a busca devolve vazio', async () => {
    expect(banco.estadoExemplos).toBe('vazio');
    expect(await banco.buscarExemplos(await embeddings.embed('login e senha'), 4)).toEqual([]);
  });

  it('grava os exemplos do treino e devolve os vizinhos mais parecidos primeiro', async () => {
    const treino = lerDataset()
      .filter((item) => item.split === 'treino')
      .slice(0, 60);
    await banco.substituirExemplos(await carregarExemplos(treino, embeddings), IDENTIFICADOR_EMBEDDING_LOCAL);
    expect(banco.estadoExemplos).toBe('pronto');
    expect(banco.identificadorEmbedding).toBe(IDENTIFICADOR_EMBEDDING_LOCAL);

    const alvo = treino[5];
    const [exato] = await carregarExemplos([alvo], embeddings);
    const vizinhos = await banco.buscarExemplos(exato.embedding, 4);
    expect(vizinhos).toHaveLength(4);
    expect(vizinhos[0].id).toBe(alvo.id);
    expect(vizinhos[0].similaridade).toBeCloseTo(1, 4);
    expect(vizinhos[0].textoMascarado).toBe(exato.textoMascarado);
    expect(vizinhos[0].categoria).toBe(alvo.categoria);
    const similaridades = vizinhos.map((item) => item.similaridade);
    expect([...similaridades].sort((a, b) => b - a)).toEqual(similaridades);
    expect(Math.min(...similaridades)).toBeGreaterThanOrEqual(SIMILARIDADE_MINIMA);
    expect(await banco.buscarExemplos(exato.embedding, 2)).toHaveLength(2);
  });

  it('devolve o chamado igual ao que gravou', async () => {
    const registro = chamado();
    await banco.inserirChamado(registro);
    expect(await banco.obterChamado(registro.id)).toEqual(registro);
    expect(await banco.obterChamado(randomUUID())).toBeUndefined();
  });

  it('lista a revisao do mais antigo para o mais novo', async () => {
    const velho = chamado({ criadoEm: '2020-01-01T10:00:00.000Z' });
    const maisVelho = chamado({ criadoEm: '2019-01-01T10:00:00.000Z' });
    const fora = chamado({ criadoEm: '2018-01-01T10:00:00.000Z', status: 'classificado', filaEfetiva: 'fila_acessos' });
    for (const item of [velho, maisVelho, fora]) await banco.inserirChamado(item);
    const fila = await banco.listarChamados('revisao', 2);
    expect(fila.map((item) => item.id)).toEqual([maisVelho.id, velho.id]);
  });

  it('grava a decisao humana uma vez so', async () => {
    const registro = chamado();
    await banco.inserirChamado(registro);
    const decisao = { categoria: 'bug', prioridade: 'media', fila: 'fila_engenharia', comentario: 'ok' } as const;
    expect(await banco.decidirChamado(registro.id, decisao, 'fila_engenharia')).toBe(true);
    expect(await banco.decidirChamado(registro.id, { ...decisao, fila: 'fila_infra' }, 'fila_infra')).toBe(false);
    expect(await banco.decidirChamado(randomUUID(), decisao, 'fila_engenharia')).toBe(false);

    const depois = await banco.obterChamado(registro.id);
    expect(depois?.status).toBe('decidido');
    expect(depois?.filaEfetiva).toBe('fila_engenharia');
    expect(depois?.decisaoHumana).toEqual(decisao);
    expect(depois?.filaPrevista).toBe('fila_acessos');
  });

  it('a auditoria filtra por chamado, aceita evento sem chamado e devolve os mais recentes em ordem', async () => {
    const registro = chamado();
    await banco.inserirChamado(registro);
    const eventos = [
      evento(registro.id, 'primeiro', '2021-01-01T00:00:01.000Z'),
      evento(registro.id, 'segundo', '2021-01-01T00:00:02.000Z'),
      evento(registro.id, 'terceiro', '2021-01-01T00:00:03.000Z'),
    ];
    for (const item of eventos) await banco.registrarAuditoria(item);
    await banco.registrarAuditoria(evento(null, 'bloqueio_pii', '2021-01-01T00:00:04.000Z'));

    expect(await banco.listarAuditoria(registro.id, 10)).toEqual(eventos);
    const recentes = await banco.listarAuditoria(registro.id, 2);
    expect(recentes.map((item) => item.evento)).toEqual(['segundo', 'terceiro']);
    const tudo = await banco.listarAuditoria(undefined, 200);
    expect(tudo.some((item) => item.evento === 'bloqueio_pii' && item.chamadoId === null)).toBe(true);
  });
});

describe('postgres: troca do modelo de embedding', () => {
  it('desliga a busca quando o identificador gravado nao e o esperado, e a migracao pode rodar de novo', async () => {
    const outro = await BancoPostgres.conectar(url, 'openai/text-embedding-3-small@256');
    try {
      expect(outro.estadoExemplos).toBe('incompativel');
      expect(outro.identificadorEmbedding).toBe(IDENTIFICADOR_EMBEDDING_LOCAL);
      expect(await outro.buscarExemplos(await embeddings.embed('login e senha'), 4)).toEqual([]);
    } finally {
      await outro.fechar();
    }
  });
});
