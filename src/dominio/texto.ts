export function normalizar(texto: string): string {
  return texto.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim();
}

const REGEX_TERMO = new Map<string, RegExp>();

/** Compila uma vez por termo: o heuristico testa dezenas de termos em cada chamado. */
function regexDoTermo(termo: string): RegExp {
  let regex = REGEX_TERMO.get(termo);
  if (!regex) {
    regex = new RegExp(`(?:^|[^a-z0-9])${termo}(?:$|[^a-z0-9])`);
    REGEX_TERMO.set(termo, regex);
  }
  return regex;
}

export function contemTermo(texto: string, termo: string): boolean {
  if (termo.includes(' ')) return texto.includes(termo);
  return regexDoTermo(termo).test(texto);
}

export function indiceTermo(texto: string, termo: string): number {
  if (termo.includes(' ')) return texto.indexOf(termo);
  return regexDoTermo(termo).exec(texto)?.index ?? -1;
}
