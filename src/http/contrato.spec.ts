import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { postar, subir } from '../../test/api';
import { esquemaChamadoResposta, esquemaErro, esquemaEventoAuditoria, esquemaSaude } from './contrato';

const TEXTO_REVISAO = 'o boleto eu ja quitei. o login que nao passa. preciso disso hoje. cpf 390.533.447-05';

describe('contrato da API', () => {
  let base: string;
  let fechar: () => Promise<void>;

  beforeAll(async () => {
    ({ base, fechar } = await subir());
  });

  afterAll(async () => {
    await fechar();
  });

  it('publica um OpenAPI 3.1 que cobre todas as rotas, sem exigir token', async () => {
    const { base: comToken, fechar: fecharComToken } = await subir({ API_TOKEN: 'token-de-teste-com-32-caracteres!' });
    try {
      const resposta = await fetch(`${comToken}/openapi.json`);
      expect(resposta.status).toBe(200);
      const documento = await resposta.json();
      expect(documento.openapi).toBe('3.1.0');
      expect(documento.info.version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(
        Object.entries(documento.paths as Record<string, Record<string, unknown>>)
          .flatMap(([caminho, metodos]) => Object.keys(metodos).map((metodo) => `${metodo.toUpperCase()} ${caminho}`))
          .sort(),
      ).toEqual([
        'GET /auditoria',
        'GET /chamados/{id}',
        'GET /revisao',
        'GET /saude',
        'POST /chamados',
        'POST /revisao/{id}/decisao',
      ]);
      expect(documento.paths['/saude'].get.security).toEqual([]);
      expect(documento.components.schemas.CriarChamado.required).toEqual(['texto']);
      expect(documento.components.schemas.CriarChamado.properties.texto).toMatchObject({
        minLength: 5,
        maxLength: 4000,
      });
      expect(documento.components.schemas.Chamado.additionalProperties).toBe(false);
      // Toda referencia do documento aponta para um esquema que existe.
      const referencias = [...JSON.stringify(documento).matchAll(/#\/components\/schemas\/(\w+)/g)].map((m) => m[1]);
      expect(referencias.length).toBeGreaterThan(0);
      for (const nome of referencias) expect(documento.components.schemas[nome], nome).toBeDefined();
    } finally {
      await fecharComToken();
    }
  });

  it('as respostas reais obedecem aos esquemas publicados', async () => {
    esquemaSaude.parse(await (await fetch(`${base}/saude`)).json());

    const criado = await (await postar(`${base}/chamados`, { texto: TEXTO_REVISAO, referenciaExterna: 'HD-9' })).json();
    expect(esquemaChamadoResposta.parse(criado).status).toBe('revisao');
    const direto = await (
      await postar(`${base}/chamados`, { texto: 'nao consigo login, a senha fica invalida' })
    ).json();
    expect(esquemaChamadoResposta.parse(direto).referenciaExterna).toBeNull();

    z.array(esquemaChamadoResposta).parse(await (await fetch(`${base}/revisao`)).json());
    const decidido = await (
      await postar(`${base}/revisao/${criado.id}/decisao`, {
        categoria: 'acesso',
        prioridade: 'alta',
        fila: 'fila_acessos',
        comentario: 'conferido',
      })
    ).json();
    expect(esquemaChamadoResposta.parse(decidido).decisaoHumana?.comentario).toBe('conferido');
    esquemaChamadoResposta.parse(await (await fetch(`${base}/chamados/${criado.id}`)).json());

    const eventos = z.array(esquemaEventoAuditoria).parse(await (await fetch(`${base}/auditoria`)).json());
    expect(eventos.length).toBeGreaterThanOrEqual(3);

    for (const resposta of [
      await postar(`${base}/chamados`, { texto: 'oi' }),
      await fetch(`${base}/chamados/abc`),
      await fetch(`${base}/chamados/7f3c1e0a-52b1-4c7e-9d55-0d3b7c1f9a10`),
      await postar(`${base}/revisao/${criado.id}/decisao`, {
        categoria: 'acesso',
        prioridade: 'alta',
        fila: 'fila_acessos',
      }),
      await fetch(`${base}/rota-que-nao-existe`),
    ]) {
      const corpo = esquemaErro.parse(await resposta.json());
      expect(corpo.status).toBe(resposta.status);
    }
  });
});
