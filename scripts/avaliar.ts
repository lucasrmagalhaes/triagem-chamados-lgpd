import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { classificarComSdk } from '../src/agente/sdk';
import type { AgenteTriagem } from '../src/agente/tipos';
import { avaliarLocais, bancoDeExemplos, classificarDivisao, embeddingLocalPadrao } from '../src/avaliacao/local';
import { PRECOS_CATALOGO_2026_11_20, precosAoVivo } from '../src/avaliacao/precos';
import { type ResumoModelo, resumirAvaliacao } from '../src/avaliacao/rodar';
import { carregarArquivoEnv, carregarConfig } from '../src/config';
import { lerDataset } from '../src/dataset/ler';
import { LIMIAR_PADRAO } from '../src/dominio/taxonomia';

/**
 * Parte local: deterministica, sem rede e sem chave. O resultado vai para eval/resultados/ultimo.json,
 * que e versionado, e o CI falha se o arquivo divergir do que o codigo produz.
 * Parte paga: so com AI_GATEWAY_API_KEY e AVALIACAO_REAL=true, grava em eval/resultados/gateway.json.
 */
async function main(): Promise<void> {
  carregarArquivoEnv();
  const config = carregarConfig();
  const dataset = lerDataset();
  const destino = path.join(process.cwd(), 'eval/resultados');
  mkdirSync(destino, { recursive: true });

  const inicio = performance.now();
  const relatorio = await avaliarLocais({ dataset, limiarPadrao: LIMIAR_PADRAO });
  const duracao = performance.now() - inicio;
  // Latencia muda a cada execucao: fica no console e fora do arquivo versionado.
  const versionado = {
    ...relatorio,
    modelos: relatorio.modelos.map(({ latenciaMediaMs: _latencia, ...resto }) => resto),
  };
  writeFileSync(path.join(destino, 'ultimo.json'), `${JSON.stringify(versionado, null, 2)}\n`);

  const r = relatorio.recuperacao;
  console.log(
    `treino=${relatorio.treino} holdout=${relatorio.holdout} dobras=${relatorio.dobras} (${duracao.toFixed(0)} ms)`,
  );
  console.log(
    `recuperacao k=${r.holdout.k} holdout: precisao=${r.holdout.precisaoEmK.toFixed(3)} acerto=${r.holdout.acertoEmK.toFixed(3)} mrr=${r.holdout.mrr.toFixed(3)} acaso=${r.holdout.precisaoAoAcaso.toFixed(3)}`,
  );
  for (const item of relatorio.modelos) {
    const calibrado = item.noLimiarCalibrado;
    console.log(
      [
        item.modelo.padEnd(16),
        `cv=${item.validacaoCruzada.acuraciaCategoria.toFixed(3)}`,
        `cat=${item.categoria.acuracia.toFixed(3)}`,
        `f1cat=${item.categoria.f1Macro.toFixed(3)}`,
        `pri=${item.prioridade.acuracia.toFixed(3)}`,
        `fila=${item.fila.acuracia.toFixed(3)}`,
        `limiar=${item.limiarCalibrado ?? 'nenhum'}`,
        calibrado
          ? `cobertura=${calibrado.cobertura.toFixed(3)} acuracia_auto=${calibrado.acuraciaAutomatizados?.toFixed(3) ?? '-'}`
          : 'cobertura=0',
        `lat=${item.latenciaMediaMs.toFixed(2)}ms`,
      ].join(' '),
    );
  }

  if (!(config.avaliacaoReal && config.chaveGateway)) return;

  let precos = PRECOS_CATALOGO_2026_11_20;
  try {
    precos = { ...PRECOS_CATALOGO_2026_11_20, ...(await precosAoVivo(config.modelosAvaliacao)) };
  } catch (erro) {
    console.error(`catalogo ao vivo indisponivel, usando a tabela de 20/11/2026. ${mensagem(erro)}`);
  }
  const treino = dataset.filter((item) => item.split === 'treino');
  const holdout = dataset.filter((item) => item.split === 'avaliacao');
  const embeddings = embeddingLocalPadrao();
  const banco = await bancoDeExemplos(treino, embeddings);
  const pagos: ResumoModelo[] = [];
  const falhas: Array<{ modelo: string; mensagem: string }> = [];
  for (const modelo of config.modelosAvaliacao) {
    const agente: AgenteTriagem = {
      modelo,
      classificar: (entrada) =>
        classificarComSdk({
          model: modelo,
          modeloId: modelo,
          textoMascarado: entrada.textoMascarado,
          exemplos: entrada.exemplos,
          buscarMais: async (consulta) => banco.buscarExemplos(await embeddings.embed(consulta), 4),
          telemetria: config.langfuse,
          registrarConteudo: config.registrarConteudo,
        }),
    };
    try {
      const itens = await classificarDivisao({
        agente,
        treino,
        teste: holdout,
        limiar: config.limiar,
        embeddings,
        banco,
      });
      pagos.push(resumirAvaliacao(modelo, 'gateway', itens, config.limiar, precos));
    } catch (erro) {
      falhas.push({ modelo, mensagem: mensagem(erro) });
    }
  }
  writeFileSync(
    path.join(destino, 'gateway.json'),
    `${JSON.stringify({ geradoEm: new Date().toISOString(), limiar: config.limiar, modelos: pagos, falhas }, null, 2)}\n`,
  );
  for (const item of pagos) {
    console.log(
      `${item.modelo} cat=${item.categoria.acuracia.toFixed(3)} f1cat=${item.categoria.f1Macro.toFixed(3)} revisao=${item.taxaRevisao.toFixed(3)} custo=${item.custoEstimadoUsd ?? 0}`,
    );
  }
  if (falhas.length > 0) console.error(JSON.stringify(falhas, null, 2));
}

function mensagem(erro: unknown): string {
  return erro instanceof Error ? erro.message : 'erro desconhecido';
}

main().catch((erro: unknown) => {
  console.error(erro);
  process.exit(1);
});
