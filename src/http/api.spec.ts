import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../app.module';
import { hashTexto } from '../triagem/pipeline';
import { FiltroErros } from './filtro';

const VARIAVEIS = [
  'DATABASE_URL',
  'AI_GATEWAY_API_KEY',
  'LANGFUSE_PUBLIC_KEY',
  'LANGFUSE_SECRET_KEY',
  'API_TOKEN',
  'HASH_SEGREDO',
  'LIMITE_REQUISICOES_POR_MINUTO',
];

async function subir(env: Record<string, string> = {}): Promise<{ base: string; fechar: () => Promise<void> }> {
  for (const chave of VARIAVEIS) delete process.env[chave];
  process.env.FORCAR_HEURISTICA = 'true';
  process.env.USAR_EMBEDDING_GATEWAY = 'false';
  Object.assign(process.env, env);
  const app = await NestFactory.create(AppModule, { logger: false });
  app.useGlobalFilters(new FiltroErros());
  await app.listen(0);
  return { base: await app.getUrl(), fechar: () => app.close() };
}

function postar(url: string, corpo: unknown, cabecalhos: Record<string, string> = {}): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...cabecalhos },
    body: JSON.stringify(corpo),
  });
}

const TEXTO_REVISAO = 'o boleto eu ja quitei. o login que nao passa. preciso disso hoje. cpf 390.533.447-05';
const DECISAO = { categoria: 'acesso', prioridade: 'alta', fila: 'fila_acessos' };

describe('API HTTP', () => {
  let base: string;
  let fechar: () => Promise<void>;

  beforeAll(async () => {
    ({ base, fechar } = await subir());
  });

  afterAll(async () => {
    await fechar();
  });

  it('classifica, lista a revisao e nao devolve o CPF no erro', async () => {
    const saude = await fetch(`${base}/saude`);
    expect(saude.status).toBe(200);
    const corpoSaude = await saude.json();
    expect(corpoSaude.banco).toBe('memoria');
    expect(corpoSaude.exemplos).toBe('pronto');

    const invalido = await fetch(`${base}/chamados`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ texto: 'cpf', extra: '390.533.447-05' }),
    });
    expect(invalido.status).toBe(400);
    expect(await invalido.text()).not.toContain('390');

    const resposta = await fetch(`${base}/chamados`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        texto: 'o boleto eu ja quitei. o login que nao passa. preciso disso hoje. cpf 390.533.447-05',
        referenciaExterna: 'HD-22',
      }),
    });
    expect(resposta.status).toBe(201);
    const chamado = await resposta.json();
    expect(chamado.status).toBe('revisao');
    expect(chamado.filaEfetiva).toBe('fila_revisao');
    expect(chamado.textoMascarado).not.toContain('390');
    expect(chamado.referenciaExterna).toBe('HD-22');

    const fila = await fetch(`${base}/revisao`);
    const lista = await fila.json();
    expect(lista.some((item: { id: string }) => item.id === chamado.id)).toBe(true);

    const decisao = await fetch(`${base}/revisao/${chamado.id}/decisao`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        categoria: 'acesso',
        prioridade: 'alta',
        fila: 'fila_acessos',
        comentario: 'conferido com o cpf 390.533.447-05',
      }),
    });
    expect(decisao.status).toBe(201);
    const decidido = await decisao.json();
    expect(decidido.status).toBe('decidido');
    expect(decidido.decisaoHumana.comentario).not.toContain('390');
    expect(decidido.filaEfetiva).toBe('fila_acessos');

    const auditoria = await fetch(`${base}/auditoria?chamadoId=${chamado.id}`);
    const eventos = await auditoria.json();
    expect(eventos.map((evento: { evento: string }) => evento.evento)).toEqual([
      'encaminhado_revisao',
      'decisao_humana',
    ]);
    expect(JSON.stringify(eventos)).not.toContain('390');
  });

  it('recusa id que nao e UUID com 400 e devolve 404 para id desconhecido', async () => {
    expect((await fetch(`${base}/chamados/abc`)).status).toBe(400);
    expect((await fetch(`${base}/auditoria?chamadoId=1%27%20OR%201=1`)).status).toBe(400);
    expect((await postar(`${base}/revisao/nao-e-uuid/decisao`, DECISAO)).status).toBe(400);

    const ausente = await fetch(`${base}/chamados/7f3c1e0a-52b1-4c7e-9d55-0d3b7c1f9a10`);
    expect(ausente.status).toBe(404);
    expect(await ausente.json()).toEqual({ status: 404, mensagem: 'Chamado nao encontrado.' });
    expect((await fetch(`${base}/rota-que-nao-existe`)).status).toBe(404);
  });

  it('nao aceita uma segunda decisao nem decisao de chamado fora da revisao', async () => {
    const emRevisao = await (await postar(`${base}/chamados`, { texto: TEXTO_REVISAO })).json();
    expect((await postar(`${base}/revisao/${emRevisao.id}/decisao`, DECISAO)).status).toBe(201);
    const repetida = await postar(`${base}/revisao/${emRevisao.id}/decisao`, { ...DECISAO, fila: 'fila_infra' });
    expect(repetida.status).toBe(409);

    const depois = await (await fetch(`${base}/chamados/${emRevisao.id}`)).json();
    expect(depois.filaEfetiva).toBe('fila_acessos');
    const eventos = await (await fetch(`${base}/auditoria?chamadoId=${emRevisao.id}`)).json();
    expect(eventos.filter((evento: { evento: string }) => evento.evento === 'decisao_humana')).toHaveLength(1);

    const direto = await (
      await postar(`${base}/chamados`, { texto: 'nao to conseguindo login, a senha fica invalida no portal.' })
    ).json();
    expect(direto.status).toBe('classificado');
    expect((await postar(`${base}/revisao/${direto.id}/decisao`, DECISAO)).status).toBe(409);
  });

  it('recusa referenciaExterna com dado pessoal ou fora do formato de codigo', async () => {
    const texto = 'a senha do portal nao aceita desde ontem';
    for (const referenciaExterna of ['39053344705', 'joao.silva@exemplo.com', 'chamado do Joao Silva', '']) {
      const resposta = await postar(`${base}/chamados`, { texto, referenciaExterna });
      expect(resposta.status, referenciaExterna).toBe(400);
      const corpo = await resposta.json();
      expect(corpo.campos).toEqual(['referenciaExterna']);
      expect(JSON.stringify(corpo)).not.toMatch(/39053344705|joao/i);
    }
    expect((await postar(`${base}/chamados`, { texto, referenciaExterna: 'HD-2026/00123' })).status).toBe(201);
  });

  it('responde 400 para JSON quebrado e texto curto, sem ecoar o corpo', async () => {
    const quebrado = await fetch(`${base}/chamados`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"texto": "cpf 390.533.447-05',
    });
    expect(quebrado.status).toBe(400);
    expect(await quebrado.text()).not.toContain('390');
    expect((await postar(`${base}/chamados`, { texto: 'oi' })).status).toBe(400);
    expect((await postar(`${base}/chamados`, { texto: 'x'.repeat(4001) })).status).toBe(400);
  });
});

describe('API HTTP com token e limite', () => {
  const TOKEN = 'token-de-teste-com-32-caracteres!';

  it('exige o token em tudo menos em /saude e usa HMAC no hash', async () => {
    const { base, fechar } = await subir({ API_TOKEN: TOKEN, HASH_SEGREDO: 'segredo-de-teste' });
    try {
      expect((await fetch(`${base}/saude`)).status).toBe(200);
      const semToken = await fetch(`${base}/revisao`);
      expect(semToken.status).toBe(401);
      expect(await semToken.json()).toEqual({ status: 401, mensagem: 'token ausente ou invalido' });
      expect((await fetch(`${base}/auditoria`, { headers: { authorization: 'Bearer errado' } })).status).toBe(401);
      expect((await fetch(`${base}/auditoria`, { headers: { authorization: TOKEN } })).status).toBe(401);
      expect((await postar(`${base}/chamados`, { texto: TEXTO_REVISAO })).status).toBe(401);

      const autorizado = { authorization: `Bearer ${TOKEN}` };
      expect((await fetch(`${base}/revisao`, { headers: autorizado })).status).toBe(200);
      const chamado = await (await postar(`${base}/chamados`, { texto: TEXTO_REVISAO }, autorizado)).json();
      expect(chamado.hashOriginal).toBe(hashTexto(TEXTO_REVISAO, 'segredo-de-teste'));
      expect(chamado.hashOriginal).not.toBe(hashTexto(TEXTO_REVISAO));
    } finally {
      await fechar();
    }
  });

  it('devolve 429 depois do limite por minuto', async () => {
    const { base, fechar } = await subir({ LIMITE_REQUISICOES_POR_MINUTO: '3' });
    try {
      const status: number[] = [];
      for (let i = 0; i < 5; i += 1) status.push((await fetch(`${base}/saude`)).status);
      expect(status).toEqual([200, 200, 200, 429, 429]);
    } finally {
      await fechar();
    }
  });
});
