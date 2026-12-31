import { normalizar } from '../dominio/texto';

/** Regras de formato que nao dependem de nome nem de email. Cada funcao devolve so os trechos achados. */
export type Trecho = { inicio: number; fim: number };

/** Caractere de uso privado do Unicode: nao e letra, digito nem pontuacao, e ninguem digita em um chamado. */
export const COBERTURA = '\uE000';

/** Ocupa o lugar do achado, no mesmo tamanho, para as posicoes continuarem valendo. */
export function cobrir(texto: string, { inicio, fim }: Trecho): string {
  return texto.slice(0, inicio) + COBERTURA.repeat(fim - inicio) + texto.slice(fim);
}

/** Palavras que anunciam codigo de sistema: o numero seguinte nao e de pessoa. */
// biome-ignore format: lista compacta
const PALAVRA_DE_CODIGO = new Set([
  'pedido', 'pedidos', 'ped', 'chamado', 'chamados', 'ticket', 'tickets', 'inc', 'req', 'requisicao', 'os',
  'ordem', 'nf', 'nfe', 'nota', 'notas', 'fiscal', 'fatura', 'faturas', 'boleto', 'boletos', 'protocolo',
  'protocolos', 'prot', 'processo', 'lote', 'lotes', 'sku', 'item', 'itens', 'produto', 'produtos', 'serie',
  'codigo', 'codigos', 'cod', 'barras', 'rastreio', 'rastreamento', 'ref', 'referencia', 'id', 'romaneio',
  'romaneios', 'remessa', 'contrato', 'contratos', 'coleta', 'compra', 'orcamento', 'transacao', 'nsu',
  'autorizacao', 'registro', 'patrimonio', 'ean', 'gtin', 'xml', 'versao', 'ip', 'servidor', 'erro', 'log',
  'trace', 'request', 'modelo', 'valor', 'total', 'saldo', 'conta', 'agencia', 'ramal', 'sessao',
]);

/** Palavras que anunciam pessoa: valem mais que um codigo citado antes delas ("pedido do cliente 111..."). */
// biome-ignore format: lista compacta
const PALAVRA_DE_PESSOA = new Set([
  'cpf', 'documento', 'documentos', 'titular', 'titulares', 'cliente', 'clientes', 'usuario', 'usuaria',
  'comprador', 'compradora', 'funcionario', 'funcionaria', 'colaborador', 'colaboradora', 'pessoa', 'pix',
  'nome', 'email', 'telefone', 'celular', 'placa', 'cep', 'rg', 'identidade', 'cnpj', 'mei', 'cartao',
  'credito', 'debito',
]);

const LIGACAO = new Set(['de', 'do', 'da', 'dos', 'das', 'e', 'eh', 'o', 'a', 'n', 'no', 'numero', 'num', 'nro']);

/**
 * O numero vem depois de uma palavra de codigo, com no maximo uma palavra no meio: "pedido 111", "nota fiscal
 * eletronica 111", "pedidos 111, 222". Em "meu pedido nao chegou, 111" o codigo ja ficou longe.
 */
export function aposCodigo(texto: string, inicio: number): boolean {
  const frase = texto.slice(Math.max(0, inicio - 60), inicio).split(/[!?;\n]|\.\s/);
  const palavras = normalizar(frase[frase.length - 1]).match(new RegExp(`[a-z]+|${COBERTURA}`, 'g')) ?? [];
  let outras = 0;
  for (const palavra of palavras.reverse()) {
    if (palavra === COBERTURA || PALAVRA_DE_PESSOA.has(palavra)) return false;
    if (PALAVRA_DE_CODIGO.has(palavra)) return true;
    if (LIGACAO.has(palavra)) continue;
    outras += 1;
    if (outras === 2) return false;
  }
  return false;
}

const IP = /^\d{3}\.\d{3}\.\d{3}\.\d{2}$/;
/** Ano e mes no comeco, como em "20261204001", ou numero de servico, como 0800. */
const DATA_OU_SERVICO = /^(?:(?:19|20)\d{2}(?:0[1-9]|1[0-2])|0[3589]00)/;

/**
 * CPF com digito errado, sem a palavra "cpf" por perto. Quem erra um digito continua identificavel, entao o
 * formato basta, menos quando o texto diz que e codigo, valor, data, IP ou pedaco de um numero maior.
 */
export function pareceCpf(valor: string, texto: string, inicio: number): boolean {
  if (valor.includes('\n')) return false;
  const antes = texto.slice(Math.max(0, inicio - 3), inicio);
  const fim = inicio + valor.length;
  if (/\$\s?$|[\p{L}\d_][-./#_]?$/u.test(antes)) return false;
  if (/^[./-]\d{1,6}(?!\d)/.test(texto.slice(fim, fim + 8))) return false;
  if (/^\d+$/.test(valor) && DATA_OU_SERVICO.test(valor)) return false;
  // "100 200 300 40" e uma grade de medidas.
  if (valor.split(/\s+/).length === 4 && valor.split(/\s+/).every((parte) => parte.endsWith('0'))) return false;
  if (IP.test(valor) && valor.split('.').every((parte) => Number(parte) <= 255)) return false;
  return !aposCodigo(texto, inicio) || codigoJaDado(texto, inicio) || DITO_CPF_DEPOIS.test(texto.slice(fim, fim + 40));
}

/** "pedido 111..., e o meu cpf". So "e o cpf" nao basta: em "pedido 111 e o cpf 222" o primeiro e o pedido. */
const DITO_CPF_DEPOIS =
  /^\s?[,(-]?\s?(?:(?:que )?(?:é|eh)\s(?:o\s)?(?:meu\s|seu\s)?|e\s(?:o\s)?meu\s|(?<=\()(?:meu\s)?)(?:cpf|documento)(?![a-zà-ÿ])(?![^\d\n]{0,12}\d)/i;

/**
 * "pedido 88421 111...": o pedido ja tem numero, de 3 a 9 digitos, entao o de onze e outra coisa. Ano e data nao contam.
 */
function codigoJaDado(texto: string, inicio: number): boolean {
  const frase = texto.slice(Math.max(0, inicio - 60), inicio).split(/[!?;\n]|\.\s/);
  const partes = normalizar(frase[frase.length - 1]).match(/[a-z]+|\d[\d.]*/g) ?? [];
  for (const parte of partes.reverse()) {
    if (PALAVRA_DE_CODIGO.has(parte)) return false;
    const digitos = parte.replace(/\D/g, '');
    if (/^\d{3,9}$/.test(digitos) && !/^(?:19|20)\d{2}(?:\d{4})?$/.test(digitos)) return true;
  }
  return false;
}

const UNIDADE = 'zero|uma?|dois|duas|tr[eê]s|quatro|cinco|seis|meia|sete|oito|nove';
const DEZ_A_DEZENOVE = 'dez|onze|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove';
const DEZENA = `(?:vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa)(?: e (?:${UNIDADE}))?`;
const CENTENA = `(?:cem|cento|duzentos|trezentos|quatrocentos|quinhentos|seiscentos|setecentos|oitocentos|novecentos)(?: e (?:${DEZENA}|${DEZ_A_DEZENOVE}|${UNIDADE}))?`;
/** Um pedaco de CPF ditado: digitos, ou um, dois ou tres digitos por extenso. */
const PARTE_DITADA = new RegExp(
  `(\\d+)|(?:(${CENTENA})|(${DEZENA}|${DEZ_A_DEZENOVE})|(${UNIDADE}))(?![a-zà-ÿ0-9])`,
  'iy',
);
const ENTRE_PARTES = /(?:,|[ \t.\-–—/]{0,3})(?:(?:ponto|tra[cç]o|h[ií]fen|barra|d[ií]gitos?|dv|final)[ \t:]{1,2})?/iy;
const DATA = /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}(?!\d)/;
/** Do rotulo ate o numero cabem poucas palavras: "cpf do cliente:", "cpf dele e". */
const COMECO_DITADO = new RegExp(
  `\\d|(?<![a-zà-ÿ])(?:${CENTENA}|${DEZENA}|${DEZ_A_DEZENOVE}|${UNIDADE})(?![a-zà-ÿ])`,
  'i',
);

/**
 * Depois da palavra "cpf", junta os digitos em qualquer agrupamento, inclusive por extenso ("um um um", "quarenta
 * e dois"). Para em 11 digitos. Aceita de 9 a 12, porque faltar ou sobrar um digito nao protege ninguem.
 */
export function cpfsDitados(texto: string): Trecho[] {
  const achados: Trecho[] = [];
  for (const rotulo of texto.matchAll(/cpf|c\.p\.f\.?/gi)) {
    const base = rotulo.index + rotulo[0].length;
    const janela = texto.slice(base, base + 40).split('\n')[0];
    const comeco = COMECO_DITADO.exec(janela);
    if (!comeco || comeco.index > 20) continue;
    const meio = normalizar(janela.slice(0, comeco.index)).match(/[a-z]+/g) ?? [];
    if (
      meio.some(
        (palavra) =>
          (palavra !== 'erro' && PALAVRA_DE_CODIGO.has(palavra)) || /^(?:tel|fone|zap|telefone|celular)$/.test(palavra),
      )
    )
      continue;
    const inicio = base + comeco.index;
    if (DATA.test(texto.slice(inicio, inicio + 12))) continue;
    const fim = fimDoDitado(texto, inicio);
    if (fim > inicio) achados.push({ inicio, fim });
  }
  return achados;
}

function fimDoDitado(texto: string, inicio: number): number {
  let digitos = 0;
  let posicao = inicio;
  let fim = inicio;
  while (digitos < 11) {
    PARTE_DITADA.lastIndex = posicao;
    const parte = PARTE_DITADA.exec(texto);
    if (!parte) break;
    digitos += parte[1]?.length ?? (parte[2] ? 3 : parte[3] ? 2 : 1);
    if (digitos > 12) break;
    posicao += parte[0].length;
    if (digitos >= 9) fim = posicao;
    ENTRE_PARTES.lastIndex = posicao;
    posicao += ENTRE_PARTES.exec(texto)?.[0].length ?? 0;
  }
  return fim;
}

const PLACA_MERCOSUL = String.raw`[A-Z]{3}[- ]?\d[A-Z]\d{2}`;
const PLACA_ANTIGA = String.raw`(?:[A-Z]{3}[- ]?|[a-zA-Z]{3}-?)\d{4}`;
const PLACA = new RegExp(
  String.raw`(?<![a-zA-ZÀ-ÿ0-9_/.-])(?:(${PLACA_MERCOSUL})|[a-zA-Z]{3}-?\d[a-zA-Z]\d{2}|${PLACA_ANTIGA})(?![a-zA-ZÀ-ÿ0-9_-])`,
  'g',
);
const ROTULO_PLACA = new RegExp(
  `(?:placas?|ve[ií]culos?|carros?|caminh(?:[aã]o|[oõ]es)|motos?|carretas?|van)(?![a-zà-ÿ])[^\\d\\n${COBERTURA}]{0,20}(?:${COBERTURA}+(?:\\s*[,/]\\s*|\\s+e\\s+))*$`,
  'i',
);

/**
 * Placa Mercosul em maiusculas entra sozinha. Em minusculas, e no modelo antigo ("ABC-1234", igual a um codigo),
 * so depois de "placa", "carro", "caminhao" e parecidos.
 */
export function placas(texto: string): Trecho[] {
  const achados: Trecho[] = [];
  let restante = texto;
  for (const match of texto.matchAll(PLACA)) {
    const trecho = { inicio: match.index, fim: match.index + match[0].length };
    if (PALAVRA_DE_CODIGO.has(match[0].slice(0, 3).toLowerCase())) continue;
    const rotulada = ROTULO_PLACA.test(restante.slice(Math.max(0, trecho.inicio - 80), trecho.inicio));
    if (!rotulada && (match[1] === undefined || aposCodigo(texto, trecho.inicio))) continue;
    achados.push(trecho);
    restante = cobrir(restante, trecho);
  }
  return achados;
}

/** Numero da casa junto do CEP: os dois apontam para um endereco so. */
const NUMERO_DA_CASA = String.raw`,\s?\d{1,5}(?=\s*(?:[,.;)]|$))|(?:,?\s{0,2}(?:n[uú]mero|n[º°.]?|nro\.?|casa|apto\.?|apartamento|bloco)\s{0,2}\d{1,5}(?![\d/.-])){0,3}`;
const CEP = new RegExp(
  String.raw`(?<![\d.,/-]|[a-zA-Z]-)(?:(\d{5}-\d{3})|\d{2}\.?\d{3}[ -]?\d{3})(?!\d|[-/.]\d)(?:${NUMERO_DA_CASA})`,
  'gi',
);
const ROTULO_CEP = /(?<![a-zà-ÿ])cep(?![a-zà-ÿ])[^\d\n]{0,12}$/i;

/** "00000-000" entra sozinho, menos depois de palavra de codigo. Nas outras escritas, so depois de "cep". */
export function ceps(texto: string): Trecho[] {
  return [...texto.matchAll(CEP)]
    .filter((match) => {
      if (ROTULO_CEP.test(texto.slice(Math.max(0, match.index - 18), match.index))) return true;
      return match[1] !== undefined && !aposCodigo(texto, match.index);
    })
    .map((match) => ({ inicio: match.index, fim: match.index + match[0].length }));
}

const CHAVE_ALEATORIA = /(?<![0-9a-z-])[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}(?![0-9a-z-])/gi;
const ROTULO_PIX = /(?<![a-zà-ÿ])(?:pix|chave)(?![a-zà-ÿ])[^\d\n]{0,20}$/i;

/** A chave aleatoria e um UUID, igual ao id de um erro ou de um pedido: so entra depois de "pix" ou "chave". */
export function chavesPix(texto: string): Trecho[] {
  return [...texto.matchAll(CHAVE_ALEATORIA)]
    .filter(({ index }) => ROTULO_PIX.test(texto.slice(Math.max(0, index - 26), index)) && !aposCodigo(texto, index))
    .map((match) => ({ inicio: match.index, fim: match.index + match[0].length }));
}
