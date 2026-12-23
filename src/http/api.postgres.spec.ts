import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { postar, subir } from '../../test/api';
import { subirPostgresDeTeste } from '../../test/pglite';
import { carregarExemplos } from '../composicao';
import { lerDataset } from '../dataset/ler';
import { IDENTIFICADOR_EMBEDDING_LOCAL } from '../embeddings/local';
import { ServicoEmbedding } from '../embeddings/servico';
import { BancoPostgres } from '../persistencia/postgres';
import { esquemaChamadoResposta, esquemaEventoAuditoria } from './contrato';

/**
 * Dois grupos vizinhos do CPF do teste, com ou sem separador. Procurar um grupo so ("529") acusa vazamento
 * onde nao ha: o UUID e o hash do chamado sao sorteados a cada execucao e de vez em quando contem esses digitos.
 */
const CPF_CRU = /529\D{0,3}982|982\D{0,3}247/;

describe('API HTTP sobre Postgres com pgvector (PGlite)', () => {
  let url: string;
  let parar: () => Promise<void>;

  beforeAll(async () => {
    ({ url, parar } = await subirPostgresDeTeste());
  });

  afterAll(async () => {
    await parar();
  });

  it('sobe sem exemplos, e depois do seed usa os vizinhos do pgvector e guarda tudo entre reinicios', async () => {
    const vazia = await subir({ DATABASE_URL: url });
    try {
      const saude = await (await fetch(`${vazia.base}/saude`)).json();
      expect(saude).toMatchObject({ banco: 'postgres', exemplos: 'vazio', agente: 'heuristico-local' });
    } finally {
      await vazia.fechar();
    }

    // O mesmo que `npm run seed` faz.
    const embeddings = new ServicoEmbedding('local', 'local');
    const banco = await BancoPostgres.conectar(url, IDENTIFICADOR_EMBEDDING_LOCAL);
    const treino = lerDataset().filter((item) => item.split === 'treino');
    await banco.substituirExemplos(await carregarExemplos(treino, embeddings), IDENTIFICADOR_EMBEDDING_LOCAL);
    await banco.fechar();

    let id = '';
    const primeira = await subir({ DATABASE_URL: url, AGENTE_LOCAL: 'hibrido-local' });
    try {
      const saude = await (await fetch(`${primeira.base}/saude`)).json();
      expect(saude).toMatchObject({ banco: 'postgres', exemplos: 'pronto', agente: 'hibrido-local' });

      const resposta = await postar(`${primeira.base}/chamados`, {
        texto: 'meu login nao aceita a senha desde ontem de manha. cpf 529 982 247 25',
        referenciaExterna: 'HD-77',
      });
      expect(resposta.status).toBe(201);
      const chamado = await resposta.json();
      id = chamado.id;
      expect(chamado.categoria).toBe('acesso');
      expect(chamado.textoMascarado).toContain('[CPF_1]');
      expect(chamado.exemplosUsados.length).toBeGreaterThan(0);
      expect(chamado.exemplosUsados.every((exemplo: string) => /^ch-\d{4}$/.test(exemplo))).toBe(true);

      const invalido = await fetch(`${primeira.base}/chamados/nao-e-uuid`);
      expect(invalido.status).toBe(400);
    } finally {
      await primeira.fechar();
    }

    const segunda = await subir({ DATABASE_URL: url });
    try {
      const guardado = await (await fetch(`${segunda.base}/chamados/${id}`)).json();
      expect(guardado.referenciaExterna).toBe('HD-77');
      // O que volta do Postgres obedece ao mesmo contrato publicado em /openapi.json.
      esquemaChamadoResposta.parse(guardado);
      expect(JSON.stringify(guardado)).not.toMatch(CPF_CRU);
      const eventos = await (await fetch(`${segunda.base}/auditoria?chamadoId=${id}`)).json();
      expect(eventos).toHaveLength(1);
      esquemaEventoAuditoria.parse(eventos[0]);
      expect(JSON.stringify(eventos)).not.toMatch(CPF_CRU);

      if (guardado.status === 'revisao') {
        const decisao = { categoria: 'acesso', prioridade: 'media', fila: 'fila_acessos' };
        expect((await postar(`${segunda.base}/revisao/${id}/decisao`, decisao)).status).toBe(201);
        expect((await postar(`${segunda.base}/revisao/${id}/decisao`, decisao)).status).toBe(409);
      } else {
        expect((await postar(`${segunda.base}/revisao/${id}/decisao`, {})).status).toBe(400);
      }
    } finally {
      await segunda.fechar();
    }
  });
});
