import { conferirPisos, lerPisos, lerResultadosVersionados } from '../src/avaliacao/pisos';

/** Falha (exit 1) se alguma metrica versionada em eval/resultados violar eval/pisos.json. */
const pisos = lerPisos();
const resultados = lerResultadosVersionados([...new Set(pisos.pisos.map((piso) => piso.arquivo))]);
const conferidos = conferirPisos(pisos, resultados);

for (const item of conferidos) {
  const limite = item.minimo !== undefined ? `>= ${item.minimo}` : `<= ${item.maximo}`;
  const valor = item.valor === null ? (item.erro ?? '-') : item.valor.toFixed(3);
  console.log(`${item.passou ? 'ok   ' : 'FALHA'} ${item.id.padEnd(40)} ${valor.padStart(7)} ${limite}`);
}
const falhas = conferidos.filter((item) => !item.passou);
if (falhas.length > 0) {
  console.error(`${falhas.length} de ${conferidos.length} pisos violados.`);
  process.exit(1);
}
console.log(`${conferidos.length} pisos respeitados.`);
