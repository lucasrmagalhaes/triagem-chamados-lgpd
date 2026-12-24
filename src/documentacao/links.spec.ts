import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const RAIZ = path.resolve(__dirname, '../..');
const IGNORAR = new Set(['node_modules', 'dist', 'coverage', '.git']);

function arquivosMarkdown(pasta: string): string[] {
  return readdirSync(pasta, { withFileTypes: true }).flatMap((entrada) => {
    if (IGNORAR.has(entrada.name)) return [];
    const caminho = path.join(pasta, entrada.name);
    if (entrada.isDirectory()) return arquivosMarkdown(caminho);
    return entrada.name.endsWith('.md') ? [caminho] : [];
  });
}

const semBlocosDeCodigo = (texto: string) => texto.replace(/```[\s\S]*?```/g, '');

/** A mesma regra do GitHub: minusculas, sem pontuacao, espaco vira hifen. */
function ancora(titulo: string): string {
  return titulo
    .trim()
    .toLowerCase()
    .replace(/[`*_]/g, '')
    .replace(/[^\p{L}\p{N} _-]/gu, '')
    .replace(/ /g, '-');
}

function ancorasDe(arquivo: string): Set<string> {
  const titulos = [...semBlocosDeCodigo(readFileSync(arquivo, 'utf8')).matchAll(/^#{1,6}\s+(.*)$/gm)];
  return new Set(titulos.map((titulo) => ancora(titulo[1])));
}

describe('documentacao', () => {
  const arquivos = arquivosMarkdown(RAIZ);

  it('todo link relativo aponta para um arquivo e uma secao que existem', () => {
    expect(arquivos.length).toBeGreaterThan(5);
    const quebrados: string[] = [];
    for (const arquivo of arquivos) {
      const texto = semBlocosDeCodigo(readFileSync(arquivo, 'utf8'));
      for (const [, alvo] of texto.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
        if (/^[a-z]+:/.test(alvo)) continue;
        const [caminho, fragmento] = alvo.split('#');
        const destino = caminho ? path.resolve(path.dirname(arquivo), caminho) : arquivo;
        const origem = path.relative(RAIZ, arquivo);
        if (!existsSync(destino)) quebrados.push(`${origem}: ${alvo}`);
        else if (fragmento && destino.endsWith('.md') && !ancorasDe(destino).has(decodeURIComponent(fragmento)))
          quebrados.push(`${origem}: ${alvo} (secao)`);
      }
    }
    expect(quebrados).toEqual([]);
  });

  it('o README cita o tamanho real dos dois conjuntos de dados', () => {
    const readme = readFileSync(path.join(RAIZ, 'README.md'), 'utf8');
    const linhas = (arquivo: string) => readFileSync(path.join(RAIZ, arquivo), 'utf8').trim().split('\n').length;
    expect(readme).toContain(`chamados.jsonl (${linhas('dataset/chamados.jsonl')})`);
    expect(readme).toContain(`pii-adversarial.jsonl (${linhas('dataset/pii-adversarial.jsonl')})`);
  });

  it('README, README.en e MASCARAMENTO citam o tamanho real dos casos novos de PII', () => {
    const novos = readFileSync(path.join(RAIZ, 'dataset/pii-novos.jsonl'), 'utf8').trim().split('\n').length;
    const ler = (arquivo: string) => readFileSync(path.join(RAIZ, arquivo), 'utf8');
    expect(ler('README.md')).toContain(`\`dataset/pii-novos.jsonl\` tem ${novos} casos`);
    expect(ler('docs/MASCARAMENTO.md')).toContain(`\`dataset/pii-novos.jsonl\` tem ${novos} casos`);
    expect(ler('README.en.md')).toContain(`\`dataset/pii-novos.jsonl\` has ${novos} cases`);
  });
});
