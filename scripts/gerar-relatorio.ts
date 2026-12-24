import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { badgesDeMetricas } from '../src/avaliacao/badges';
import { conferirPisos, lerPisos, lerResultadosVersionados } from '../src/avaliacao/pisos';
import { gerarRelatorio } from '../src/avaliacao/relatorio';
import { lerResultados } from '../src/avaliacao/resultados';

/** Regenera eval/RELATORIO.md a partir dos relatorios versionados e imprime os badges do README. */
const resultados = lerResultados();
const pisos = lerPisos();
const conferidos = conferirPisos(pisos, lerResultadosVersionados([...new Set(pisos.pisos.map((p) => p.arquivo))]));
const destino = path.join(process.cwd(), 'eval', 'RELATORIO.md');
writeFileSync(destino, gerarRelatorio(resultados, conferidos));
console.log(`eval/RELATORIO.md: ${conferidos.filter((p) => p.passou).length}/${conferidos.length} pisos respeitados`);
for (const idioma of ['pt', 'en'] as const) {
  console.log(`\nbadges (${idioma}):`);
  for (const badge of badgesDeMetricas(resultados, conferidos, idioma)) console.log(badge.markdown);
}
