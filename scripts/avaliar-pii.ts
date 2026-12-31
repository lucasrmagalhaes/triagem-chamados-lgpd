import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { avaliarMascaramento, lerCasosPii, type ResumoPii } from '../src/avaliacao/pii';
import { TIPOS_PII } from '../src/mascaramento/mascaramento';

/**
 * Tres conjuntos, tres arquivos:
 * - pii.json: o conjunto de regressao (130 casos), escrito por quem corrigiu o detector;
 * - pii-novos.json: casos escritos depois, sem ajustar o detector a eles. E o numero mais honesto dos dois.
 * - pii-documentos.json: cartao, RG, CNPJ e CPF perto de pedido, escritos antes das regras e medidos uma vez depois.
 */
const destino = path.join(process.cwd(), 'eval/resultados');
mkdirSync(destino, { recursive: true });

const conjuntos = [
  { nome: 'regressao', dataset: 'pii-adversarial.jsonl', saida: 'pii.json' },
  { nome: 'novos', dataset: 'pii-novos.jsonl', saida: 'pii-novos.json' },
  { nome: 'documentos', dataset: 'pii-documentos.jsonl', saida: 'pii-documentos.json' },
];

for (const conjunto of conjuntos) {
  const resumo = avaliarMascaramento(lerCasosPii(path.join(process.cwd(), 'dataset', conjunto.dataset)));
  writeFileSync(path.join(destino, conjunto.saida), `${JSON.stringify(resumo, null, 2)}\n`);
  imprimir(conjunto.nome, resumo);
}

function imprimir(nome: string, resumo: ResumoPii): void {
  console.log(`# ${nome}: ${resumo.casos} casos`);
  for (const tipo of [...TIPOS_PII, 'total' as const]) {
    const item = resumo.recall[tipo];
    if (item.total === 0) continue;
    console.log(`${tipo.padEnd(9)} recall=${item.recall.toFixed(3)} (${item.mascarados}/${item.total})`);
  }
  const { preservacao } = resumo;
  console.log(`preservar recall=${preservacao.taxa.toFixed(3)} (${preservacao.mantidos}/${preservacao.total})`);
  for (const item of resumo.vazamentos) console.log(`vazou   ${item.id} ${item.tipo}: ${JSON.stringify(item.saida)}`);
  for (const item of resumo.apagados) console.log(`apagou  ${item.id} "${item.trecho}": ${JSON.stringify(item.saida)}`);
}
