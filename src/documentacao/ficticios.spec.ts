import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cpfValidoDe } from '../../test/documentos';
import { cpfValido } from '../mascaramento/mascaramento';

const RAIZ = process.cwd();
const FORA = new Set(['node_modules', 'dist', 'coverage', '.git', 'package-lock.json']);

function arquivosVersionaveis(pasta: string): string[] {
  return readdirSync(pasta, { withFileTypes: true }).flatMap((item) => {
    if (FORA.has(item.name)) return [];
    const caminho = path.join(pasta, item.name);
    if (item.isDirectory()) return arquivosVersionaveis(caminho);
    return /\.(?:ts|mts|md|json|jsonl|sql|sh|yml|tf)$/.test(item.name) ? [caminho] : [];
  });
}

const SEPARADOR = String.raw`(?:\s?[-–./]\s?|\s)?`;
const CPF = new RegExp(String.raw`(?<!\d)\d{3}${SEPARADOR}\d{3}${SEPARADOR}\d{3}${SEPARADOR}\d{2}(?!\d)`, 'g');
const CNPJ = /(?<!\d)\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}(?!\d)/g;
const CARTAO = /(?<![\d.-])\d{4}([ -]?)\d{4}\1\d{4}\1\d{4}(?![\d-])/g;
const EMAIL = /[\w%+-]@([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi;
const DOMINIO_RESERVADO = /(?:^|\.)example(?:\.(?:com|org|net))?(?=$|\.|[a-z]+@|com)/i;

function cnpjValido(digitos: string): boolean {
  const pesos = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const digito = (tamanho: number) => {
    const soma = [...digitos.slice(0, tamanho)].reduce(
      (total, num, i) => total + Number(num) * pesos[pesos.length - tamanho + i],
      0,
    );
    return soma % 11 < 2 ? 0 : 11 - (soma % 11);
  };
  return digito(12) === Number(digitos[12]) && digito(13) === Number(digitos[13]);
}

function luhnValido(digitos: string): boolean {
  const soma = [...digitos].reverse().reduce((total, num, i) => {
    const valor = Number(num) * (i % 2 === 0 ? 1 : 2);
    return total + (valor > 9 ? valor - 9 : valor);
  }, 0);
  return soma % 10 === 0;
}

describe('dado ficticio', () => {
  it('nenhum arquivo traz CPF, CNPJ ou cartao com digito verificador certo, nem email fora dos dominios de exemplo', () => {
    const arquivos = arquivosVersionaveis(RAIZ);
    expect(arquivos.length).toBeGreaterThan(80);
    const achados: string[] = [];
    // So o arquivo e o tipo: a mensagem de erro nao repete o numero.
    const conferir = (
      arquivo: string,
      texto: string,
      tipo: string,
      regex: RegExp,
      real: (valor: string) => boolean,
    ) => {
      for (const match of texto.matchAll(regex))
        if (real(match[0].replace(/\D/g, ''))) achados.push(`${path.relative(RAIZ, arquivo)}: ${tipo}`);
    };
    for (const arquivo of arquivos) {
      const texto = readFileSync(arquivo, 'utf8');
      conferir(arquivo, texto, 'cpf', CPF, cpfValido);
      conferir(arquivo, texto, 'cnpj', CNPJ, cnpjValido);
      if (!arquivo.includes(`eval${path.sep}resultados`)) conferir(arquivo, texto, 'cartao', CARTAO, luhnValido);
      for (const [, dominio] of texto.matchAll(EMAIL))
        if (!DOMINIO_RESERVADO.test(dominio)) achados.push(`${path.relative(RAIZ, arquivo)}: email`);
    }
    expect(achados).toEqual([]);
  });

  it('a conferencia acima reconhece numeros validos', () => {
    const cpf = cpfValidoDe('000000123');
    expect(cpfValido(cpf)).toBe(true);
    expect(cpf.match(CPF)).toEqual([cpf]);
    // Para cada base existe um verificador certo e so um.
    const finais = Array.from({ length: 100 }, (_, i) => String(i).padStart(2, '0'));
    expect(finais.filter((final) => cnpjValido(`999999999999${final}`))).toHaveLength(1);
    expect(finais.slice(0, 10).filter((final) => luhnValido(`${'4'.repeat(15)}${Number(final)}`))).toHaveLength(1);
  });
});
