import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { avaliarMascaramento, lerCasosPii } from '../src/avaliacao/pii';
import { TIPOS_PII } from '../src/mascaramento/mascaramento';

const resumo = avaliarMascaramento(lerCasosPii());
const destino = path.join(process.cwd(), 'eval/resultados');
mkdirSync(destino, { recursive: true });
writeFileSync(path.join(destino, 'pii.json'), `${JSON.stringify(resumo, null, 2)}\n`);

for (const tipo of [...TIPOS_PII, 'total' as const]) {
  const item = resumo.recall[tipo];
  console.log(`${tipo.padEnd(9)} recall=${item.recall.toFixed(3)} (${item.mascarados}/${item.total})`);
}
const { preservacao } = resumo;
console.log(`preservar recall=${preservacao.taxa.toFixed(3)} (${preservacao.mantidos}/${preservacao.total})`);
for (const item of resumo.vazamentos) console.log(`vazou   ${item.id} ${item.tipo}: ${JSON.stringify(item.saida)}`);
for (const item of resumo.apagados) console.log(`apagou  ${item.id} "${item.trecho}": ${JSON.stringify(item.saida)}`);
