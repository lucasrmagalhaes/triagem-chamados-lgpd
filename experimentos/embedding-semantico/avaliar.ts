import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type FeatureExtractionPipeline, pipeline } from '@huggingface/transformers';
import { avaliarLocais } from '../../src/avaliacao/local';
import { lerDataset } from '../../src/dataset/ler';
import { LIMIAR_PADRAO } from '../../src/dominio/taxonomia';
import type { Embutidor } from '../../src/embeddings/servico';
import { assertSemPii } from '../../src/mascaramento/mascaramento';

const MODELO = 'Xenova/multilingual-e5-small';
const PRECISAO = 'fp32';
const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * Embedding de frase rodando na maquina (ONNX, CPU). Nada sai para API nenhuma, e o texto
 * chega aqui ja mascarado, com a mesma checagem das outras fronteiras.
 * O e5 pede um prefixo; como chamado e exemplo sao o mesmo tipo de texto, os dois usam "query: ".
 */
class EmbeddingE5 implements Embutidor {
  private readonly cache = new Map<string, number[]>();

  constructor(private readonly extrator: FeatureExtractionPipeline) {}

  async embed(textoMascarado: string): Promise<number[]> {
    assertSemPii(textoMascarado);
    const guardado = this.cache.get(textoMascarado);
    if (guardado) return guardado;
    const saida = await this.extrator(`query: ${textoMascarado}`, { pooling: 'mean', normalize: true });
    const vetor = Array.from(saida.data as Float32Array);
    this.cache.set(textoMascarado, vetor);
    return vetor;
  }

  async embedMuitos(textosMascarados: string[]): Promise<number[][]> {
    const vetores: number[][] = [];
    for (const texto of textosMascarados) vetores.push(await this.embed(texto));
    return vetores;
  }
}

async function main(): Promise<void> {
  process.chdir(raiz);
  const inicio = performance.now();
  const extrator = await pipeline('feature-extraction', MODELO, { dtype: PRECISAO });
  const relatorio = await avaliarLocais({
    dataset: lerDataset(),
    limiarPadrao: LIMIAR_PADRAO,
    embeddings: new EmbeddingE5(extrator),
  });
  const destino = path.join(raiz, 'eval/resultados');
  mkdirSync(destino, { recursive: true });
  const saida = {
    embedding: { modelo: MODELO, precisao: PRECISAO, dimensoes: 384, prefixo: 'query: ', pooling: 'mean' },
    ...relatorio,
    modelos: relatorio.modelos.map(({ latenciaMediaMs: _latencia, ...resto }) => resto),
  };
  writeFileSync(path.join(destino, 'embedding-semantico.json'), `${JSON.stringify(saida, null, 2)}\n`);

  const r = relatorio.recuperacao;
  console.log(`${MODELO} (${PRECISAO}) em ${((performance.now() - inicio) / 1000).toFixed(1)} s`);
  for (const [nome, item] of [
    ['holdout', r.holdout],
    ['validacao cruzada', r.validacaoCruzada],
  ] as const) {
    console.log(
      `recuperacao ${nome}: precisao@${item.k}=${item.precisaoEmK.toFixed(3)} acerto=${item.acertoEmK.toFixed(3)} mrr=${item.mrr.toFixed(3)} primeiro=${item.acertoNoPrimeiro.toFixed(3)}`,
    );
  }
  for (const item of relatorio.modelos) {
    const ponto = item.noLimiarCalibrado;
    console.log(
      `${item.modelo.padEnd(16)} cv=${item.validacaoCruzada.acuraciaCategoria.toFixed(3)} cat=${item.categoria.acuracia.toFixed(3)} pri=${item.prioridade.acuracia.toFixed(3)} limiar=${item.limiarCalibrado ?? 'nenhum'} ${ponto ? `cobertura=${ponto.cobertura.toFixed(3)} acerto_auto=${ponto.acuraciaAutomatizados?.toFixed(3)}` : ''}`,
    );
  }
}

main().catch((erro: unknown) => {
  console.error(erro);
  process.exit(1);
});
