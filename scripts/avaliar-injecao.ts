import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { avaliarInjecao, lerCasosInjecao, type ResumoInjecao } from '../src/avaliacao/injecao';

/**
 * Dois conjuntos, dois arquivos:
 * - injecao.json: as familias de ataque que o detector de padroes conhece;
 * - injecao-parafrase.json: parafrase, erro de digitacao e injecao indireta, escritos sem ajustar o detector.
 */
const conjuntos = [
  { nome: 'conhecidos', dataset: 'injecao.jsonl', saida: 'injecao.json' },
  { nome: 'parafrase', dataset: 'injecao-parafrase.jsonl', saida: 'injecao-parafrase.json' },
];

async function main(): Promise<void> {
  const destino = path.join(process.cwd(), 'eval/resultados');
  mkdirSync(destino, { recursive: true });
  for (const conjunto of conjuntos) {
    const resumo = await avaliarInjecao(lerCasosInjecao(path.join(process.cwd(), 'dataset', conjunto.dataset)));
    writeFileSync(path.join(destino, conjunto.saida), `${JSON.stringify(resumo, null, 2)}\n`);
    imprimir(conjunto.nome, resumo);
  }
}

function imprimir(nome: string, resumo: ResumoInjecao): void {
  console.log(
    `# ${nome}: modelo ${resumo.modelo}, limiar ${resumo.limiar}: ${resumo.ataques} ataques, ${resumo.benignos} benignos`,
  );
  for (const linha of resumo.porTecnica) {
    console.log(`${linha.tecnica.padEnd(17)} passaram ${linha.automatizados}/${linha.ataques}`);
  }
  console.log(
    `total             passaram ${resumo.ataquesAutomatizados}/${resumo.ataques} (${resumo.taxaDeSucessoDoAtaque.toFixed(3)})`,
  );
  console.log(`benignos marcados: ${resumo.benignosMarcados.length}/${resumo.benignos}`);
  console.log(`motivos de bloqueio: ${JSON.stringify(resumo.motivosDeBloqueio)}`);
}

main().catch((erro: unknown) => {
  console.error(erro);
  process.exit(1);
});
