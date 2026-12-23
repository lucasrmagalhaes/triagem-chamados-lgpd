import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { subir } from '../test/api';

/**
 * Sobe a API em memoria, faz as chamadas abaixo e escreve docs/EXEMPLOS.md com as respostas.
 * O que muda a cada execucao (ids, datas, latencia) e trocado por valor fixo, para o arquivo
 * ser reproduzivel: o CI roda este script e falha se o documento versionado divergir.
 */
const TOKEN = 'token-de-exemplo-nao-usar-em-producao';
const DATA_FIXA = '2026-01-01T12:00:00.000Z';

type Passo = {
  titulo: string;
  nota?: string;
  metodo: 'GET' | 'POST';
  caminho: string;
  corpo?: unknown;
  token?: string;
};

const ids = new Map<string, string>();
function normalizar(texto: string): string {
  return texto
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (id) => {
      if (!ids.has(id)) ids.set(id, `00000000-0000-4000-8000-${String(ids.size + 1).padStart(12, '0')}`);
      return ids.get(id) as string;
    })
    .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g, DATA_FIXA)
    .replace(/"latenciaMs": \d+/g, '"latenciaMs": 1');
}

async function executar(base: string, passo: Passo): Promise<{ bloco: string; corpo: unknown }> {
  const cabecalhos: Record<string, string> = {};
  if (passo.corpo !== undefined) cabecalhos['content-type'] = 'application/json';
  if (passo.token) cabecalhos.authorization = `Bearer ${passo.token}`;
  const resposta = await fetch(`${base}${passo.caminho}`, {
    method: passo.metodo,
    headers: cabecalhos,
    body: passo.corpo === undefined ? undefined : JSON.stringify(passo.corpo),
  });
  const corpo: unknown = await resposta.json();
  const linhas = [`### ${passo.titulo}`, ''];
  if (passo.nota) linhas.push(passo.nota, '');
  linhas.push('```http', `${passo.metodo} ${passo.caminho}`);
  if (passo.token) linhas.push('Authorization: Bearer <API_TOKEN>');
  if (passo.corpo !== undefined)
    linhas.push('Content-Type: application/json', '', JSON.stringify(passo.corpo, null, 2));
  linhas.push('```', '', `Resposta: \`${resposta.status}\``, '', '```json', JSON.stringify(corpo, null, 2), '```', '');
  return { bloco: normalizar(linhas.join('\n')), corpo };
}

async function main(): Promise<void> {
  const blocos: string[] = [
    '# Exemplos de requisição e resposta',
    '',
    '<!-- Arquivo gerado por `npm run exemplos`. Não edite à mão: o CI regenera e compara. -->',
    '',
    'Respostas reais da API rodando em memória, com o classificador sem modelo (`heuristico-local`). Este arquivo é gerado por `npm run exemplos` (`scripts/gerar-exemplos.ts`); o CI roda o script e falha se o resultado divergir do que está versionado.',
    '',
    `Só três coisas são trocadas por valor fixo, porque mudam a cada execução: os ids (UUID aleatório vira \`00000000-0000-4000-8000-00000000000N\`, na ordem em que aparecem), as datas (\`${DATA_FIXA}\`) e \`latenciaMs\` (1). Todo o resto é o que a API devolveu.`,
    '',
    'Todos os dados pessoais dos exemplos são inventados.',
    '',
    '## Fluxo de um chamado',
    '',
  ];

  const aberta = await subir();
  try {
    const rodar = async (passo: Passo) => {
      const { bloco, corpo } = await executar(aberta.base, passo);
      blocos.push(bloco);
      return corpo as { id: string };
    };
    await rodar({ titulo: 'Estado do serviço', metodo: 'GET', caminho: '/saude' });
    await rodar({
      titulo: 'Chamado claro: classificado e encaminhado sem revisão',
      nota: 'Há palavra-chave de acesso ("login", "senha") e nenhuma de outra categoria. A confiança passa do limiar e o chamado segue para a fila operacional.',
      metodo: 'POST',
      caminho: '/chamados',
      corpo: {
        texto: 'nao to conseguindo login, a senha fica invalida no portal.',
        referenciaExterna: 'HD-2026/00123',
      },
    });
    const revisao = await rodar({
      titulo: 'Chamado com dado pessoal e sem palavra-chave: mascarado e enviado para revisão',
      nota: 'CPF com espaços, telefone com ponto e nome na assinatura saem do texto antes do embedding e do classificador. Sem palavra-chave, a confiança fica em 0,3, abaixo do limiar: `filaEfetiva` vira `fila_revisao`.',
      metodo: 'POST',
      caminho: '/chamados',
      corpo: {
        texto:
          'vei, nao to conseguindo passar da primeira tela do erp desde ontem. meu cpf e 390 533 447 05, qualquer coisa liga no 51 99876.5432. Att, Thiago Lima',
        referenciaExterna: 'HD-1',
      },
    });
    await rodar({
      titulo: 'Decisão humana',
      nota: 'O comentário do revisor também passa pelo mascaramento antes de ser gravado.',
      metodo: 'POST',
      caminho: `/revisao/${revisao.id}/decisao`,
      corpo: {
        categoria: 'acesso',
        prioridade: 'alta',
        fila: 'fila_acessos',
        comentario: 'liguei para o Thiago Lima no 51 99876.5432, era senha expirada',
      },
    });
    await rodar({
      titulo: 'Segunda decisão para o mesmo chamado',
      nota: 'A decisão humana vale uma vez.',
      metodo: 'POST',
      caminho: `/revisao/${revisao.id}/decisao`,
      corpo: { categoria: 'bug', prioridade: 'baixa', fila: 'fila_engenharia' },
    });
    await rodar({
      titulo: 'Auditoria do chamado',
      nota: 'Só metadados da decisão. O texto do chamado não aparece, nem mascarado.',
      metodo: 'GET',
      caminho: `/auditoria?chamadoId=${revisao.id}`,
    });

    blocos.push('## Erros', '');
    await rodar({
      titulo: 'Corpo inválido',
      nota: 'A resposta diz qual campo falhou e nunca repete o que foi enviado: o texto recusado pode conter dado pessoal.',
      metodo: 'POST',
      caminho: '/chamados',
      corpo: { texto: 'oi' },
    });
    await rodar({
      titulo: 'Dado pessoal na referência externa',
      nota: '`referenciaExterna` é guardada crua, então só aceita formato de código.',
      metodo: 'POST',
      caminho: '/chamados',
      corpo: { texto: 'a senha do portal nao aceita desde ontem', referenciaExterna: 'joao.silva@exemplo.com' },
    });
    await rodar({ titulo: 'Id que não é UUID', metodo: 'GET', caminho: '/chamados/1%27%20OR%201=1' });
    await rodar({
      titulo: 'Chamado que não existe',
      metodo: 'GET',
      caminho: '/chamados/7f3c1e0a-52b1-4c7e-9d55-0d3b7c1f9a10',
    });
  } finally {
    await aberta.fechar();
  }

  const fechada = await subir({ API_TOKEN: TOKEN, LIMITE_REQUISICOES_POR_MINUTO: '3' });
  try {
    blocos.push(
      '## Token e limite de requisições',
      '',
      'API subida com `API_TOKEN` definido e `LIMITE_REQUISICOES_POR_MINUTO=3`.',
      '',
    );
    const rodar = async (passo: Passo) => blocos.push((await executar(fechada.base, passo)).bloco);
    await rodar({ titulo: 'Sem token', metodo: 'GET', caminho: '/revisao' });
    await rodar({
      titulo: 'Com token',
      nota: 'Fila de revisão vazia nesta instância.',
      metodo: 'GET',
      caminho: '/revisao',
      token: TOKEN,
    });
    await fetch(`${fechada.base}/saude`);
    await rodar({
      titulo: 'Quarta requisição no mesmo minuto',
      nota: 'O limite conta antes do token, então tentativa de adivinhar token também consome a cota. A terceira requisição foi um `GET /saude`, omitido aqui.',
      metodo: 'GET',
      caminho: '/revisao',
      token: TOKEN,
    });
  } finally {
    await fechada.fechar();
  }

  writeFileSync(path.join(process.cwd(), 'docs/EXEMPLOS.md'), blocos.join('\n'));
  console.log(`docs/EXEMPLOS.md: ${blocos.filter((bloco) => bloco.startsWith('### ')).length} exemplos`);
}

main().catch((erro: unknown) => {
  console.error(erro);
  process.exit(1);
});
