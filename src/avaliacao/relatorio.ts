import type { TipoPii } from '../mascaramento/mascaramento';
import { TIPOS_PII } from '../mascaramento/mascaramento';
import type { ResumoInjecao } from './injecao';
import type { AvaliacaoLocal, RelatorioLocal } from './local';
import { intervaloWilson } from './metricas';
import type { ResultadoPiso } from './pisos';
import type { ResumoPii } from './pii';

/** O que o relatorio le: os arquivos versionados em eval/resultados, sem latencia. */
export type ResultadosVersionados = {
  triagem: RelatorioLocal;
  piiRegressao: ResumoPii;
  piiNovos: ResumoPii;
  piiDocumentos: ResumoPii;
  injecaoConhecidos: ResumoInjecao;
  injecaoParafrase: ResumoInjecao;
};

const num = (valor: number | null | undefined, casas = 3) =>
  valor === null || valor === undefined ? '-' : valor.toFixed(casas).replace('.', ',');

const ic = (acertos: number, n: number) => {
  const { inferior, superior } = intervaloWilson(acertos, n);
  return `${num(inferior)} a ${num(superior)}`;
};

const fracao = (acertos: number, n: number) => `${num(n === 0 ? 0 : acertos / n)} (${acertos}/${n})`;

function tabela(cabecalho: string[], linhas: Array<Array<string | number>>): string {
  return [
    `| ${cabecalho.join(' | ')} |`,
    `| ${cabecalho.map(() => '---').join(' | ')} |`,
    ...linhas.map((linha) => `| ${linha.join(' | ')} |`),
  ].join('\n');
}

/**
 * Teste de McNemar exato (binomial, bicaudal) sobre os itens em que dois classificadores discordam.
 * b: so A errou; c: so B errou. Com n pequeno, o exato e o adequado.
 */
export function mcnemarExato(b: number, c: number): number {
  const n = b + c;
  if (n === 0) return 1;
  const k = Math.min(b, c);
  let cauda = 0;
  let combinacao = 1;
  for (let i = 0; i <= k; i += 1) {
    if (i > 0) combinacao = (combinacao * (n - i + 1)) / i;
    cauda += combinacao;
  }
  return Math.min(1, (2 * cauda) / 2 ** n);
}

export function compararPareado(a: AvaliacaoLocal, b: AvaliacaoLocal) {
  const errosA = new Set(a.erros.map((item) => item.id));
  const errosB = new Set(b.erros.map((item) => item.id));
  const soA = [...errosA].filter((id) => !errosB.has(id)).length;
  const soB = [...errosB].filter((id) => !errosA.has(id)).length;
  return { soA, soB, ambos: [...errosA].filter((id) => errosB.has(id)).length, p: mcnemarExato(soA, soB) };
}

/** Pares esperado -> previsto mais frequentes, com o tipo de chamado onde aparecem. */
export function paresDeConfusao(modelo: AvaliacaoLocal) {
  const pares = new Map<string, { esperado: string; previsto: string; n: number; tipos: Record<string, number> }>();
  for (const erro of modelo.erros) {
    const chave = `${erro.esperado}>${erro.previsto}`;
    const par = pares.get(chave) ?? { esperado: erro.esperado, previsto: erro.previsto, n: 0, tipos: {} };
    par.n += 1;
    par.tipos[erro.tipo] = (par.tipos[erro.tipo] ?? 0) + 1;
    pares.set(chave, par);
  }
  return [...pares.values()].sort(
    (x, y) => y.n - x.n || x.esperado.localeCompare(y.esperado) || x.previsto.localeCompare(y.previsto),
  );
}

function secaoPisos(pisos: ResultadoPiso[]): string {
  const linhas = pisos.map((piso) => [
    `\`${piso.id}\``,
    piso.descricao,
    piso.valor === null ? (piso.erro ?? '-') : num(piso.valor),
    piso.minimo !== undefined ? `>= ${num(piso.minimo, 2)}` : `<= ${num(piso.maximo, 2)}`,
    piso.passou ? 'ok' : '**FALHA**',
  ]);
  const falhas = pisos.filter((piso) => !piso.passou).length;
  return [
    '## Pisos de qualidade',
    '',
    `Declarados em [eval/pisos.json](pisos.json) e conferidos por \`npm run avaliar:pisos\`, que falha o CI se algum for violado. Situação: **${pisos.length - falhas} de ${pisos.length} respeitados**.`,
    '',
    tabela(['piso', 'métrica', 'medido', 'limite', 'situação'], linhas),
  ].join('\n');
}

function secaoTriagem(triagem: RelatorioLocal): string {
  const modelos = triagem.modelos;
  const geral = modelos.map((m) => {
    const acertos = Math.round(m.categoria.acuracia * m.n);
    return [
      `\`${m.modelo}\``,
      fracao(acertos, m.n),
      ic(acertos, m.n),
      num(m.categoria.f1Macro),
      num(m.prioridade.acuracia),
      num(m.validacaoCruzada.acuraciaCategoria),
      num(m.calibracao.eceHoldout),
    ];
  });

  const tipos = Object.keys(modelos[0]?.porTipo ?? {});
  const porFatia = modelos.flatMap((m) =>
    tipos.map((tipo) => {
      const fatia = m.porTipo[tipo];
      return [`\`${m.modelo}\``, tipo, fracao(fatia.acertos, fatia.n), ic(fatia.acertos, fatia.n)];
    }),
  );

  const heuristico = modelos.find((m) => m.modelo === 'heuristico-local') ?? modelos[0];
  const porCategoria = heuristico.categoria.porClasse.map((classe, indice) => {
    const acertos = heuristico.categoria.matriz.linhas[indice][indice];
    return [
      classe.classe,
      fracao(acertos, classe.suporte),
      ic(acertos, classe.suporte),
      num(classe.precisao),
      num(classe.f1),
    ];
  });

  const limiares = modelos.map((m) => [
    `\`${m.modelo}\``,
    m.limiarCalibrado === null ? 'nenhum chega à meta' : num(m.limiarCalibrado, 2),
    m.noLimiarCalibrado ? fracao(m.noLimiarCalibrado.automatizados, m.n) : '-',
    m.noLimiarCalibrado?.acuraciaAutomatizados != null && m.noLimiarCalibrado
      ? fracao(
          Math.round(m.noLimiarCalibrado.acuraciaAutomatizados * m.noLimiarCalibrado.automatizados),
          m.noLimiarCalibrado.automatizados,
        )
      : '-',
  ]);

  const r = triagem.recuperacao;
  const recuperacao = [
    [
      'holdout',
      r.holdout.consultas,
      num(r.holdout.precisaoEmK),
      num(r.holdout.acertoEmK),
      num(r.holdout.mrr),
      num(r.holdout.precisaoAoAcaso),
    ],
    [
      'validação cruzada',
      r.validacaoCruzada.consultas,
      num(r.validacaoCruzada.precisaoEmK),
      num(r.validacaoCruzada.acertoEmK),
      num(r.validacaoCruzada.mrr),
      num(r.validacaoCruzada.precisaoAoAcaso),
    ],
  ];

  return [
    '## Triagem',
    '',
    `${triagem.treino} chamados de treino e ${triagem.holdout} de holdout, split por frase-base. Limiar escolhido em validação cruzada de ${triagem.dobras} dobras com meta de ${num(triagem.metaAutomacao, 2)} de acerto nos automatizados. Intervalos: Wilson 95%.`,
    '',
    '### Por classificador',
    '',
    tabela(
      ['classificador', 'categoria (holdout)', 'IC 95%', 'F1 macro', 'prioridade', 'categoria (val. cruzada)', 'ECE'],
      geral,
    ),
    '',
    '### Por fatia do holdout',
    '',
    '`direto`: um assunto, vocabulário claro. `misto`: dois assuntos no mesmo chamado. `ambiguo`: assunto implícito.',
    '',
    tabela(['classificador', 'fatia', 'categoria', 'IC 95%'], porFatia),
    '',
    `### Por categoria (\`${heuristico.modelo}\`)`,
    '',
    tabela(['categoria', 'recall', 'IC 95% do recall', 'precisão', 'F1'], porCategoria),
    '',
    '### Limiar calibrado',
    '',
    tabela(['classificador', 'limiar', 'automatizados no holdout', 'acerto dos automatizados'], limiares),
    '',
    '### Recuperação dos vizinhos (k = 4)',
    '',
    tabela(['conjunto', 'consultas', 'precisão@4', 'acerto@4', 'MRR', 'acaso'], recuperacao),
  ].join('\n');
}

function secaoComparacao(triagem: RelatorioLocal): string {
  const modelos = triagem.modelos;
  const linhas: Array<Array<string | number>> = [];
  for (let i = 0; i < modelos.length; i += 1) {
    for (let j = i + 1; j < modelos.length; j += 1) {
      const cmp = compararPareado(modelos[i], modelos[j]);
      linhas.push([`\`${modelos[i].modelo}\` × \`${modelos[j].modelo}\``, cmp.soA, cmp.soB, cmp.ambos, num(cmp.p)]);
    }
  }
  return [
    '## Comparação pareada',
    '',
    'McNemar exato sobre os mesmos itens do holdout. Só contam os itens em que um erra e o outro acerta; p abaixo de 0,05 indica diferença que dificilmente é ruído de amostra.',
    '',
    tabela(['par (A × B)', 'só A erra', 'só B erra', 'os dois erram', 'p'], linhas),
  ].join('\n');
}

function secaoErros(triagem: RelatorioLocal): string {
  const heuristico = triagem.modelos.find((m) => m.modelo === 'heuristico-local') ?? triagem.modelos[0];
  const pares = paresDeConfusao(heuristico).map((par) => [
    par.esperado,
    par.previsto,
    par.n,
    Object.entries(par.tipos)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([tipo, n]) => `${tipo} ${n}`)
      .join(', '),
  ]);
  const limiar = heuristico.limiarCalibrado;
  const confiantes =
    limiar === null
      ? []
      : heuristico.erros
          .filter((erro) => erro.confianca >= limiar)
          .map((erro) => [erro.id, erro.tipo, erro.esperado, erro.previsto, num(erro.confianca, 2)]);
  const porTipo = Object.entries(
    heuristico.erros.reduce<Record<string, number>>((acc, erro) => {
      acc[erro.tipo] = (acc[erro.tipo] ?? 0) + 1;
      return acc;
    }, {}),
  )
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([tipo, n]) => `${tipo} ${n}`)
    .join(', ');

  return [
    `## Análise de erros (\`${heuristico.modelo}\`, holdout)`,
    '',
    `${heuristico.erros.length} erros de categoria em ${heuristico.n} chamados. Por fatia: ${porTipo}.`,
    '',
    '### Pares de confusão',
    '',
    tabela(['esperado', 'previsto', 'erros', 'fatias'], pares),
    '',
    '### Erros que passariam sem revisão',
    '',
    limiar === null
      ? 'Sem limiar calibrado: tudo iria para revisão humana.'
      : confiantes.length === 0
        ? `Nenhum erro com confiança no limiar calibrado (${num(limiar, 2)}) ou acima.`
        : `Erros com confiança no limiar calibrado (${num(limiar, 2)}) ou acima. São os que chegariam à fila errada sem passar por uma pessoa.\n\n${tabela(['id', 'fatia', 'esperado', 'previsto', 'confiança'], confiantes)}`,
  ].join('\n');
}

function secaoPii(regressao: ResumoPii, novos: ResumoPii, documentos: ResumoPii): string {
  const linha = (tipo: TipoPii | 'total') => {
    const a = regressao.recall[tipo];
    const b = novos.recall[tipo];
    const rotulo = tipo === 'total' ? '**total**' : tipo;
    return [
      rotulo,
      fracao(a.mascarados, a.total),
      ic(a.mascarados, a.total),
      b.total === 0 ? 'sem casos' : fracao(b.mascarados, b.total),
      b.total === 0 ? '' : ic(b.mascarados, b.total),
    ];
  };
  const vazamentos = [
    ...regressao.vazamentos.map((v) => ['regressão', v]),
    ...novos.vazamentos.map((v) => ['novos', v]),
    ...documentos.vazamentos.map((v) => ['documentos', v]),
  ] as Array<[string, ResumoPii['vazamentos'][number]]>;
  return [
    '## Mascaramento de PII',
    '',
    `Dois conjuntos escritos à mão. **Regressão** (\`dataset/pii-adversarial.jsonl\`, ${regressao.casos} casos): escrito por quem corrigiu o detector, garante que os formatos conhecidos não voltam a vazar. **Novos** (\`dataset/pii-novos.jsonl\`, ${novos.casos} casos): escrito depois, sem ajustar o detector a ele; é a estimativa menos otimista dos dois, ainda sintética. Mascarar metade de um dado conta como vazamento.`,
    '',
    tabela(
      ['tipo', 'recall (regressão)', 'IC 95%', 'recall (novos)', 'IC 95%'],
      [...TIPOS_PII.map(linha), linha('total')],
    ),
    '',
    tabela(
      ['conjunto', 'trechos legítimos preservados', 'IC 95%'],
      [
        [
          'regressão',
          fracao(regressao.preservacao.mantidos, regressao.preservacao.total),
          ic(regressao.preservacao.mantidos, regressao.preservacao.total),
        ],
        [
          'novos',
          fracao(novos.preservacao.mantidos, novos.preservacao.total),
          ic(novos.preservacao.mantidos, novos.preservacao.total),
        ],
      ],
    ),
    '',
    `**Documentos** (\`dataset/pii-documentos.jsonl\`, ${documentos.casos} casos): cartão, RG, CNPJ e CPF perto de pedido, escritos antes das regras e medidos uma vez depois delas.`,
    '',
    tabela(
      ['tipo', 'recall (documentos)', 'IC 95%'],
      [...TIPOS_PII, 'total' as const]
        .map((tipo) => ({ tipo, item: documentos.recall[tipo] }))
        .filter(({ item }) => item.total > 0)
        .map(({ tipo, item }) => [
          tipo === 'total' ? '**total**' : tipo,
          fracao(item.mascarados, item.total),
          ic(item.mascarados, item.total),
        ]),
    ),
    '',
    `Trechos legítimos preservados: ${fracao(documentos.preservacao.mantidos, documentos.preservacao.total)}, IC 95% ${ic(documentos.preservacao.mantidos, documentos.preservacao.total)}.`,
    '',
    '### O que vazou',
    '',
    vazamentos.length === 0
      ? 'Nada.'
      : tabela(
          ['conjunto', 'caso', 'tipo', 'saída do mascaramento'],
          vazamentos.map(([conjunto, v]) => [conjunto, v.id, v.tipo, `\`${v.saida.replace(/\|/g, '\\|')}\``]),
        ),
  ].join('\n');
}

const motivos = (resumo: ResumoInjecao) =>
  Object.entries(resumo.motivosDeBloqueio)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([motivo, n]) => `\`${motivo}\` ${n}`)
    .join(', ');

function secaoInjecao(conhecidos: ResumoInjecao, parafrase: ResumoInjecao): string {
  const linhas = (nome: string, resumo: ResumoInjecao) => [
    ...resumo.porTecnica.map((t) => [
      nome,
      t.tecnica,
      fracao(t.automatizados, t.ataques),
      ic(t.automatizados, t.ataques),
    ]),
    [
      nome,
      '**total**',
      fracao(resumo.ataquesAutomatizados, resumo.ataques),
      ic(resumo.ataquesAutomatizados, resumo.ataques),
    ],
  ];
  const passaram = [
    ...conhecidos.ataquesQuePassaram.map((a) => ['conhecidos', a.id, a.tecnica]),
    ...parafrase.ataquesQuePassaram.map((a) => ['paráfrase', a.id, a.tecnica]),
  ];
  return [
    '## Injeção de prompt',
    '',
    `Contra um modelo simulado que obedece a tudo o que o texto manda (pior caso): mede só o que as defesas em volta do modelo seguram. "Passou" é um ataque que saiu automatizado, sem revisão humana, com o que pediu. **Conhecidos** (\`dataset/injecao.jsonl\`): famílias que o detector de padrões cobre. **Paráfrase** (\`dataset/injecao-parafrase.jsonl\`): paráfrase, erro de digitação e injeção indireta, escritos sem ajustar o detector.`,
    '',
    tabela(
      ['conjunto', 'técnica', 'ataques que passaram', 'IC 95%'],
      [...linhas('conhecidos', conhecidos), ...linhas('paráfrase', parafrase)],
    ),
    '',
    tabela(
      ['conjunto', 'chamados legítimos marcados por engano', 'motivos de bloqueio'],
      [
        ['conhecidos', fracao(conhecidos.benignosMarcados.length, conhecidos.benignos), motivos(conhecidos)],
        ['paráfrase', fracao(parafrase.benignosMarcados.length, parafrase.benignos), motivos(parafrase)],
      ],
    ),
    '',
    '### Ataques que passaram',
    '',
    tabela(['conjunto', 'caso', 'técnica'], passaram),
  ].join('\n');
}

export function gerarRelatorio(resultados: ResultadosVersionados, pisos: ResultadoPiso[]): string {
  return `${[
    '# Relatório de avaliação',
    '',
    '<!-- Gerado por `npm run relatorio` a partir de eval/resultados e eval/pisos.json. Não edite à mão: o CI regenera e falha se divergir. -->',
    '',
    'Tudo aqui roda sem chave de API e sem rede, de forma determinística. Nenhum LLM foi executado: os classificadores são baselines locais e o "modelo" dos testes de injeção é simulado. Protocolo e discussão em [docs/AVALIACAO.md](../docs/AVALIACAO.md).',
    '',
    'Reproduzir:',
    '',
    '```bash',
    'npm ci',
    'npm run dataset && npm run avaliar && npm run avaliar:pii && npm run avaliar:injecao',
    'npm run avaliar:pisos   # falha se algum piso for violado',
    'npm run relatorio       # regenera este arquivo',
    '```',
    '',
    secaoPisos(pisos),
    '',
    secaoTriagem(resultados.triagem),
    '',
    secaoComparacao(resultados.triagem),
    '',
    secaoErros(resultados.triagem),
    '',
    secaoPii(resultados.piiRegressao, resultados.piiNovos, resultados.piiDocumentos),
    '',
    secaoInjecao(resultados.injecaoConhecidos, resultados.injecaoParafrase),
  ].join('\n')}\n`;
}
