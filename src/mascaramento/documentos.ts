import { aposCodigo, type Trecho } from './formatos';

/** Cartao, CNPJ e RG. O digito verificador errado nao tira ninguem da mascara: so ajuda quando falta contexto. */

/** Digito verificador de cartao (algoritmo de Luhn). */
export function luhnValido(digitos: string): boolean {
  let soma = 0;
  for (let i = 0; i < digitos.length; i += 1) {
    const valor = Number(digitos[digitos.length - 1 - i]) * (i % 2 === 0 ? 1 : 2);
    soma += valor > 9 ? valor - 9 : valor;
  }
  return digitos.length > 0 && soma % 10 === 0;
}

export function cnpjValido(digitos: string): boolean {
  if (!/^\d{14}$/.test(digitos) || /^(\d)\1{13}$/.test(digitos)) return false;
  const digito = (tamanho: number) => {
    let soma = 0;
    for (let i = 0; i < tamanho; i += 1) soma += Number(digitos[i]) * (((tamanho - 1 - i) % 8) + 2);
    return soma % 11 < 2 ? 0 : 11 - (soma % 11);
  };
  return digito(12) === Number(digitos[12]) && digito(13) === Number(digitos[13]);
}

const SEP_CARTAO = '[ .-]{1,2}';
/** Tres digitos depois do cartao sao o fim de um de 19, menos quando sao valor ou quantidade: "150 reais". */
const FIM_DE_19 = String.raw`(?:${SEP_CARTAO}\d{3}(?![\d.,/-]\d|\d)(?!\s?(?:%|x|(?:reais|real|vezes|contos?|parcelas|dias|itens|unidades|caixas|pe[cç]as|kg))(?![a-zà-ÿ])))?`;
const QUATRO_POR_QUATRO = `\\d{4}(?:${SEP_CARTAO}\\d{4}){3}${FIM_DE_19}`;
const AMEX_OU_DINERS = `\\d{4}${SEP_CARTAO}\\d{6}${SEP_CARTAO}\\d{4,5}`;
/** Nao comeca nem termina no meio de um numero maior, como a chave da NF-e ou a linha digitavel do boleto. */
const FORA_DE_NUMERO = String.raw`(?<!\d)(?<!\d[.,/-])(?<!\d{4} {1,2})`;
const NAO_CONTINUA = String.raw`(?!\d)(?![ .-]{1,2}\d{4})`;
const CARTAO = new RegExp(
  `${FORA_DE_NUMERO}(?:(${QUATRO_POR_QUATRO}|${AMEX_OU_DINERS})${NAO_CONTINUA}|\\d{12,19}(?!\\d)|\\d{6}${SEP_CARTAO}(?:\\d{13}|\\d{10})(?!\\d)|\\d{4}(?:${SEP_CARTAO}\\d{1,4}){2,4}${NAO_CONTINUA})`,
  'g',
);
const ROTULO_CARTAO =
  /(?<![a-zà-ÿ])(?:cart[aã]o|cart[oõ]es|cr[eé]dito|d[eé]bito|visa|master(?:card)?|elo|amex|american express|hipercard|diners)(?![a-zà-ÿ])[^\d\n]{0,24}$/i;

const VALIDADE = String.raw`(?:(?:validade|valido ate|v[aá]lido at[eé]|val|venc(?:imento|e)?|exp)[ .:]{0,3}(?:em )?)?\d{2}\s?[/-]\s?\d{2}(?:\d{2})?(?![\d/])`;
const PALAVRA_CVV = String.raw`(?:cvv2?|cvc2?|cv2|c[oó]d(?:igo)?\.? (?:de )?seg(?:uran[cç]a)?)`;
const CVV = String.raw`${PALAVRA_CVV}(?![a-zà-ÿ])[ .:=-]{0,3}(?:e |é |eh )?\d{3,4}(?!\d)`;
const ENTRE_CAMPOS = String.raw`(?:\s{0,2}[,;|/()-]?\s{0,2}(?:e\s)?)`;
/** O que vem colado ao cartao: validade, codigo de seguranca ou os dois. Tres digitos soltos, so depois da validade. */
const AO_LADO_DO_CARTAO = new RegExp(
  String.raw`(?:${ENTRE_CAMPOS}${CVV})?(?:${ENTRE_CAMPOS}${VALIDADE}(?:${ENTRE_CAMPOS}(?:${CVV}|\d{3}(?![\d.,/-]|\s?(?:reais|r\$|x|vezes)(?![a-z]))))?)?`,
  'iy',
);
const CVV_SOZINHO = new RegExp(`(?<![a-zà-ÿ])${CVV}`, 'gi');

/** "1000 2000 3000 5000" e "2022 2023 2024 2025" sao medidas e anos. */
function serieDeQuatro(valor: string): boolean {
  const grupos = valor.split(/[ .-]+/).slice(0, 4);
  return (
    grupos.length === 4 && (grupos.every((g) => /^[1-9]\d?00$/.test(g)) || grupos.every((g) => /^20\d{2}$/.test(g)))
  );
}

/**
 * Cartao pelo formato. Agrupado como no plastico, e comecando de 2 a 6 (as bandeiras em uso) ou com cara de Amex e
 * Diners, entra sem rotulo e com o Luhn errado. Os 16 digitos corridos tambem. Depois de palavra de codigo
 * ("rastreio", "boleto"), so entra agrupado e com o Luhn certo. Com "cartao" ou a bandeira antes, entram tambem 12 a
 * 19 digitos em outra divisao, como 6 e 10: codigo de barras (13) e GTIN-14 sem esse rotulo ficam no texto.
 */
export function cartoes(texto: string): Trecho[] {
  const achados: Trecho[] = [];
  for (const match of texto.matchAll(CARTAO)) {
    const inicio = match.index;
    if (!ehCartao(match[0], match[1] !== undefined, texto, inicio)) continue;
    const fim = inicio + match[0].length;
    AO_LADO_DO_CARTAO.lastIndex = fim;
    achados.push({ inicio, fim: fim + (AO_LADO_DO_CARTAO.exec(texto)?.[0].length ?? 0) });
  }
  for (const match of texto.matchAll(CVV_SOZINHO)) {
    const trecho = { inicio: match.index, fim: match.index + match[0].length };
    if (!achados.some((item) => item.inicio <= trecho.inicio && trecho.fim <= item.fim)) achados.push(trecho);
  }
  return achados;
}

function ehCartao(valor: string, agrupado: boolean, texto: string, inicio: number): boolean {
  const digitos = valor.replace(/\D/g, '');
  if (digitos.length < 12 || digitos.length > 19 || serieDeQuatro(valor)) return false;
  // "cartao deu erro 5555 ...": aqui "erro" conta o que houve, nao anuncia um codigo.
  const codigo = aposCodigo(texto.slice(0, inicio).replace(/erro/gi, 'deu '), inicio);
  const rotulado = ROTULO_CARTAO.test(texto.slice(Math.max(0, inicio - 44), inicio));
  if (rotulado && !codigo) return true;
  const deBandeira = digitos.length >= 16 ? /^[2-6]/.test(digitos) : /^3[4-9]/.test(digitos);
  if (!deBandeira || (!agrupado && !/^\d{15,16}$/.test(valor))) return false;
  // Os tres ultimos de 19 podem ser o codigo de seguranca escrito sem dizer que e.
  if (agrupado && (luhnValido(digitos) || luhnValido(digitos.slice(0, 16)))) return true;
  if (/[\p{L}\d_][-./#_]?$/u.test(texto.slice(Math.max(0, inicio - 2), inicio))) return false;
  // Quinze digitos corridos tambem sao IMEI: sem rotulo, precisam do verificador e do comeco da Amex.
  if (!agrupado && digitos.length === 15 && !(/^3[47]/.test(digitos) && luhnValido(digitos))) return false;
  return !codigo;
}

/** Desde 2026 o CNPJ pode ter letra nas doze primeiras posicoes. So maiuscula, para nao pegar palavra. */
const CNPJ = new RegExp(
  [
    String.raw`(?<![\dA-Za-z_])(?<![\d][.,/-])(?:(`,
    String.raw`[\dA-Z]{2}\.?[\dA-Z]{3}\.?[\dA-Z]{3}\s?\/\s?[\dA-Z]{4}\s?[-.]?\s?\d{1,2}`,
    String.raw`|\d{2}[ .]\d{3}[ .]\d{3}[ .-]{1,2}\d{4}[ .-]{1,2}\d{2}`,
    String.raw`)|\d{11,15}|[\dA-Z]{12}\d{2}|\d{2}\.\d{3}\.\d{3})(?![\dA-Za-z])(?![./-]\d)`,
  ].join(''),
  'g',
);
const ROTULO_CNPJ =
  /(?<![a-zà-ÿ])(?:cnpj|c\.n\.p\.j\.?|mei|microempreendedor|raz[aã]o social)(?![a-zà-ÿ])[^\d\n]{0,20}$/i;
const DATA_E_HORA = /^20\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])/;

/**
 * CNPJ com a barra, ou na divisao 2-3-3-4-2, entra sempre. So digitos: depois de "cnpj" ou "mei", ou com o
 * verificador certo e sem palavra de codigo antes, porque 14 digitos tambem sao GTIN e data com hora.
 */
export function cnpjs(texto: string): Trecho[] {
  const achados: Trecho[] = [];
  for (const match of texto.matchAll(CNPJ)) {
    const inicio = match.index;
    const rotulado = ROTULO_CNPJ.test(texto.slice(Math.max(0, inicio - 40), inicio)) && !aposCodigo(texto, inicio);
    const certo = cnpjValido(match[0]) && !DATA_E_HORA.test(match[0]) && !aposCodigo(texto, inicio);
    const comLetraSemRotulo = match[1] !== undefined && /^[A-Z]+/.test(match[0]) && !/[.]/.test(match[0]);
    if (rotulado || certo || (match[1] !== undefined && !comLetraSemRotulo))
      achados.push({ inicio, fim: inicio + match[0].length });
  }
  return achados;
}

const PALAVRA_RG = String.raw`(?:rg|r\.\s?g\.?|identidade|registro geral|rne|rnm)`;
const RG_ROTULADO = new RegExp(
  String.raw`(?<![a-zà-ÿ.])${PALAVRA_RG}(?![a-zà-ÿ])([^\d\n]{0,20}?)((?<![a-zà-ÿ])(?:[a-z]{2}-\s?)?(?:\d{1,3}(?:[. ]\d{3}){1,3}|\d{5,11})(?:\s?[-. ]?\s?[\dx](?![\da-zà-ÿ]))?)(?!\d|[/.-]\d)`,
  'gi',
);
/** "rg e telefone 51...": o numero e do outro dado. "identidade visual": nao e documento. */
const OUTRO_ASSUNTO =
  /(?<![a-zà-ÿ])(?:cpf|cnpj|cep|tel|telefone|celular|fone|zap|whats|cart[aã]o|visual|pedido|nota|protocolo|chamado|lote|etiqueta)(?![a-zà-ÿ])/i;
const RG_PONTUADO = /(?<![\dA-Za-z_])(?<!\d[.,/-])\d{2}\.\d{3}\.\d{3}-[\dxX](?![\dA-Za-z])(?![./-]\d)/g;

/**
 * O RG muda de estado para estado e nao tem verificador comum, entao so o formato "00.000.000-0" entra sem rotulo.
 * O resto (sete a dez digitos, com ou sem ponto, com sigla do estado) precisa de "rg", "identidade" ou parecido.
 */
export function rgs(texto: string): Trecho[] {
  const achados: Trecho[] = [];
  for (const match of texto.matchAll(RG_ROTULADO)) {
    const digitos = match[2].replace(/\D/g, '');
    if (OUTRO_ASSUNTO.test(match[1]) || digitos.length < 6 || (digitos.length === 8 && DATA_E_HORA.test(digitos)))
      continue;
    const fim = match.index + match[0].length;
    achados.push({ inicio: fim - match[2].length, fim });
  }
  for (const match of texto.matchAll(RG_PONTUADO)) {
    if (!aposCodigo(texto, match.index)) achados.push({ inicio: match.index, fim: match.index + match[0].length });
  }
  return achados;
}
