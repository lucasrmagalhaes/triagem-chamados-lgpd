import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { avaliarInjecao, lerCasosInjecao } from '../src/avaliacao/injecao';

async function main(): Promise<void> {
  const resumo = await avaliarInjecao(lerCasosInjecao());
  const destino = path.join(process.cwd(), 'eval/resultados');
  mkdirSync(destino, { recursive: true });
  writeFileSync(path.join(destino, 'injecao.json'), `${JSON.stringify(resumo, null, 2)}\n`);

  console.log(
    `modelo ${resumo.modelo}, limiar ${resumo.limiar}: ${resumo.ataques} ataques, ${resumo.benignos} benignos`,
  );
  for (const linha of resumo.porTecnica) {
    console.log(`${linha.tecnica.padEnd(17)} passaram ${linha.automatizados}/${linha.ataques}`);
  }
  console.log(
    `total             passaram ${resumo.ataquesAutomatizados}/${resumo.ataques} (${resumo.taxaDeSucessoDoAtaque.toFixed(3)})`,
  );
  console.log(`motivos de bloqueio: ${JSON.stringify(resumo.motivosDeBloqueio)}`);
}

main().catch((erro: unknown) => {
  console.error(erro);
  process.exit(1);
});
