/**
 * Documentos com digito verificador certo, para os testes que precisam de um. Sao montados na hora do teste: nenhum
 * numero valido fica gravado no repositorio, porque poderia ser o de alguem.
 */
export function cpfValidoDe(base: string): string {
  const nums = [...base].map(Number);
  const primeiro = digitoCpf(nums);
  return `${base}${primeiro}${digitoCpf([...nums, primeiro])}`;
}

function digitoCpf(nums: number[]): number {
  const soma = nums.reduce((total, num, i) => total + num * (nums.length + 1 - i), 0);
  const resto = (soma * 10) % 11;
  return resto === 10 ? 0 : resto;
}

/** O mesmo CPF com o ultimo digito trocado: o erro de digitacao mais comum. */
export function comDigitoErrado(cpf: string): string {
  return `${cpf.slice(0, 10)}${(Number(cpf[10]) + 1) % 10}`;
}

/** Aplica o formato, trocando cada "#" por um digito: "###.###.###-##". */
export function formatar(digitos: string, formato: string): string {
  let posicao = 0;
  return formato.replace(/#/g, () => digitos[posicao++] ?? '');
}
