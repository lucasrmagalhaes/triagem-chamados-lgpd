import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from '@huggingface/transformers';
import { dobrasPorGrupo } from '../../src/avaliacao/local';
import { lerDataset } from '../../src/dataset/ler';
import { embeddingLocal } from '../../src/embeddings/local';
import { assertSemPii, mascararTexto } from '../../src/mascaramento/mascaramento';

/**
 * Pergunta: indexar por frase, em vez de pelo chamado inteiro, melhora a busca de vizinhos?
 * Roda so na validacao cruzada do treino (5 dobras por grupo). O holdout nao entra.
 * A similaridade entre dois chamados e a maior similaridade entre uma frase de um e uma do outro.
 */
const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
process.chdir(raiz);
const K = 4;
const treino = lerDataset().filter((item) => item.split === 'treino');
const extrator = await pipeline('feature-extraction', 'Xenova/multilingual-e5-small', { dtype: 'fp32' });

const cache = new Map<string, Float32Array>();
async function e5(texto: string): Promise<Float32Array> {
  assertSemPii(texto);
  let vetor = cache.get(texto);
  if (!vetor) {
    const saida = await extrator(`query: ${texto}`, { pooling: 'mean', normalize: true });
    vetor = Float32Array.from(saida.data as Float32Array);
    cache.set(texto, vetor);
  }
  return vetor;
}
const lexical = async (texto: string) => Float32Array.from(embeddingLocal(texto, 256));

function produto(a: Float32Array, b: Float32Array): number {
  let soma = 0;
  for (let i = 0; i < a.length; i += 1) soma += a[i] * b[i];
  return soma;
}

/** Frases com pelo menos 12 letras fora dos marcadores; sem nenhuma, o chamado inteiro. */
function frases(texto: string): string[] {
  const partes = texto
    .split(/(?<=[.!?\n])\s+/)
    .map((parte) => parte.trim())
    .filter((parte) => parte.replace(/\[[A-Z]+_\d+\]/g, '').replace(/[^a-zA-ZÀ-ÿ]/g, '').length >= 12);
  return partes.length > 0 ? partes : [texto];
}

const resultados = [];
for (const [embedding, embutir] of [
  ['local/hash-256-v2', lexical],
  ['multilingual-e5-small', e5],
] as const) {
  for (const unidade of ['chamado', 'frase'] as const) {
    let precisao = 0;
    let acerto = 0;
    let primeiro = 0;
    let n = 0;
    for (const dobra of dobrasPorGrupo(treino)) {
      const ids = new Set(dobra.map((item) => item.id));
      const base = treino.filter((item) => !ids.has(item.id));
      const representar = async (texto: string) => {
        const mascarado = mascararTexto(texto).texto;
        return Promise.all((unidade === 'chamado' ? [mascarado] : frases(mascarado)).map(embutir));
      };
      const vetoresBase = await Promise.all(base.map((item) => representar(item.texto)));
      for (const consulta of dobra) {
        const vetoresConsulta = await representar(consulta.texto);
        const vizinhos = vetoresBase
          .map((vetores, indice) => {
            let melhor = -1;
            for (const a of vetoresConsulta) for (const b of vetores) melhor = Math.max(melhor, produto(a, b));
            return { similaridade: melhor, categoria: base[indice].categoria };
          })
          .sort((a, b) => b.similaridade - a.similaridade)
          .slice(0, K);
        const iguais = vizinhos.filter((vizinho) => vizinho.categoria === consulta.categoria).length;
        precisao += iguais / K;
        if (iguais > 0) acerto += 1;
        if (vizinhos[0].categoria === consulta.categoria) primeiro += 1;
        n += 1;
      }
    }
    const linha = {
      embedding,
      unidade,
      consultas: n,
      precisaoEmK: precisao / n,
      acertoEmK: acerto / n,
      acertoNoPrimeiro: primeiro / n,
    };
    resultados.push(linha);
    console.log(
      `${embedding.padEnd(22)} ${unidade.padEnd(8)} precisao@${K}=${linha.precisaoEmK.toFixed(3)} acerto=${linha.acertoEmK.toFixed(3)} primeiro=${linha.acertoNoPrimeiro.toFixed(3)}`,
    );
  }
}
const destino = path.join(raiz, 'eval/resultados');
mkdirSync(destino, { recursive: true });
writeFileSync(
  path.join(destino, 'recuperacao-por-frase.json'),
  `${JSON.stringify({ conjunto: 'validacao cruzada do treino, 5 dobras por grupo', k: K, precisaoAoAcaso: 1 / 6, resultados }, null, 2)}\n`,
);
