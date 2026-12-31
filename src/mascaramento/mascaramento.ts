import { normalizar } from '../dominio/texto';
import { cartoes, cnpjs, rgs } from './documentos';
import {
  aposCodigo,
  ceps,
  chavesPix,
  COBERTURA,
  cobrir,
  cpfsDitados,
  pareceCpf,
  placas,
  type Trecho,
} from './formatos';

export const TIPOS_PII = ['cpf', 'email', 'telefone', 'nome', 'cep', 'placa', 'pix', 'cartao', 'rg', 'cnpj'] as const;
export type TipoPii = (typeof TIPOS_PII)[number];

export type OcorrenciaPii = {
  inicio: number;
  fim: number;
  tipo: TipoPii;
  valor: string;
};

export type ResultadoMascara = {
  texto: string;
  tipos: TipoPii[];
  quantidade: number;
};

const ROTULO: Record<TipoPii, string> = {
  cpf: 'CPF',
  email: 'EMAIL',
  telefone: 'TELEFONE',
  nome: 'NOME',
  cep: 'CEP',
  placa: 'PLACA',
  pix: 'PIX',
  cartao: 'CARTAO',
  rg: 'RG',
  cnpj: 'CNPJ',
};

const PRIORIDADE_TIPO: Record<TipoPii, number> = {
  pix: 10,
  cartao: 9,
  cnpj: 8,
  email: 7,
  cpf: 6,
  rg: 5,
  cep: 4,
  telefone: 3,
  placa: 2,
  nome: 1,
};

// biome-ignore format: lista compacta, uma entrada por linha tiraria a leitura
const DDDS = new Set([
  '11', '12', '13', '14', '15', '16', '17', '18', '19', '21', '22', '24', '27', '28',
  '31', '32', '33', '34', '35', '37', '38', '41', '42', '43', '44', '45', '46', '47',
  '48', '49', '51', '53', '54', '55', '61', '62', '63', '64', '65', '66', '67', '68',
  '69', '71', '73', '74', '75', '77', '79', '81', '82', '83', '84', '85', '86', '87',
  '88', '89', '91', '92', '93', '94', '95', '96', '97', '98', '99',
]);

// biome-ignore format: lista compacta, uma entrada por linha tiraria a leitura
const PRIMEIROS = [
  'ana', 'maria', 'joao', 'jose', 'pedro', 'paulo', 'carlos', 'marcos', 'lucas', 'gabriel', 'rafael',
  'felipe', 'bruno', 'diego', 'andre', 'rodrigo', 'fernando', 'ricardo', 'eduardo', 'gustavo', 'camila',
  'juliana', 'fernanda', 'patricia', 'amanda', 'bruna', 'larissa', 'beatriz', 'leticia', 'aline', 'renata',
  'vanessa', 'tatiane', 'simone', 'adriana', 'claudia', 'mariana', 'carolina', 'bianca', 'daniela', 'zuleica',
  'antonio', 'francisco', 'luiz', 'luis', 'marcelo', 'manoel', 'manuel', 'raimundo', 'sebastiao', 'daniel',
  'marcio', 'geraldo', 'roberto', 'edson', 'sergio', 'fabio', 'leandro', 'tiago', 'thiago', 'vitor', 'victor',
  'matheus', 'mateus', 'guilherme', 'leonardo', 'henrique', 'igor', 'vinicius', 'alexandre', 'anderson',
  'wagner', 'wesley', 'william', 'julio', 'renato', 'mauricio', 'cristiano', 'douglas', 'jorge', 'joaquim',
  'miguel', 'arthur', 'artur', 'davi', 'bernardo', 'heitor', 'samuel', 'otavio', 'francisca', 'antonia',
  'marcia', 'sandra', 'luciana', 'cristiane', 'cristina', 'elaine', 'eliane', 'rosana', 'lucia', 'sonia',
  'regina', 'raquel', 'natalia', 'priscila', 'sabrina', 'viviane', 'michele', 'debora', 'monica', 'andrea',
  'andreia', 'paula', 'carla', 'isabela', 'isabella', 'julia', 'sofia', 'alice', 'laura', 'helena',
  'valentina', 'luana', 'gabriela', 'rafaela', 'thais', 'jaqueline', 'aparecida', 'tereza', 'teresa',
  'fatima', 'silvia', 'denise', 'karina', 'luiza', 'luisa', 'jessica',
];

// biome-ignore format: lista compacta, uma entrada por linha tiraria a leitura
const SOBRENOMES = [
  'silva', 'santos', 'oliveira', 'souza', 'ferreira', 'rodrigues', 'almeida', 'pereira', 'barbosa', 'gomes',
  'ribeiro', 'carvalho', 'araujo', 'martins', 'teixeira', 'moreira', 'pires', 'lopes', 'mendes', 'nunes',
  'cardoso', 'rezende', 'resende', 'vieira', 'monteiro', 'moura', 'cavalcanti', 'cavalcante', 'batista',
  'freitas', 'fernandes', 'soares', 'correia', 'correa', 'medeiros', 'azevedo', 'miranda', 'andrade',
  'tavares', 'macedo', 'bezerra', 'siqueira', 'figueiredo', 'vasconcelos', 'xavier', 'borges', 'nogueira',
  'marques', 'machado', 'barros', 'farias',
];

/** Sobrenomes que tambem sao palavra comum. So contam colados em outro nome ("fernanda costa"). */
// biome-ignore format: lista compacta, uma entrada por linha tiraria a leitura
const SOBRENOMES_AMBIGUOS = new Set([
  'costa', 'lima', 'rocha', 'cruz', 'campos', 'leite', 'pinto', 'reis', 'ramos', 'neves', 'dias', 'coelho',
  'pinheiro', 'franco', 'castro', 'moraes', 'morais', 'matos', 'viana', 'nascimento', 'melo', 'sales',
]);

const NOMES_NORM = new Set([...PRIMEIROS, ...SOBRENOMES]);

/** Palavras que nunca comecam nem continuam um nome, mesmo depois de "sou o" ou com inicial maiuscula. */
// biome-ignore format: lista compacta, uma entrada por linha tiraria a leitura
const PARADA_NOME = new Set([
  'no', 'na', 'do', 'da', 'de', 'dos', 'das', 'que', 'pra', 'pro', 'com', 'um', 'uma', 'meu', 'minha',
  'sistema', 'porque', 'pq', 'nao', 'o', 'a', 'os', 'as', 'em', 'por', 'para', 'se', 'ja', 'eu', 'vc',
  'voce', 'ta', 'to', 'e', 'ou', 'mas', 'isso', 'essa', 'esse', 'esta', 'este', 'obrigado', 'obrigada',
  'financeiro', 'suporte', 'pedido', 'boleto', 'pix', 'senha', 'login', 'entrega', 'cadastro', 'filial',
  'urgente', 'hoje', 'erro', 'tela', 'portal', 'modulo', 'relatorio', 'fatura', 'pagamento', 'acesso',
  'duvida', 'bug', 'rastreio', 'coleta', 'vpn', 'email', 'telefone', 'cpf', 'celular', 'numero', 'chamado',
  'time', 'gente', 'pessoal', 'problema', 'ajuda', 'favor', 'dia', 'dias',
  // papeis e palavras que seguem "sou o", "aqui e a"
  'responsavel', 'gerente', 'dono', 'dona', 'supervisor', 'supervisora', 'vendedor', 'vendedora', 'novo',
  'nova', 'unico', 'unica', 'mesmo', 'mesma', 'estagiario', 'estagiaria', 'caixa', 'operador', 'operadora',
  'coordenador', 'coordenadora', 'diretor', 'diretora', 'encarregado', 'encarregada', 'tecnico', 'tecnica',
  'analista', 'atendente', 'motorista', 'cliente', 'usuario', 'usuaria', 'titular', 'comprador', 'compradora',
  'fornecedor', 'preciso', 'estou', 'quero', 'queria', 'tenho', 'gostaria', 'aqui', 'la', 'ontem', 'agora',
  'ainda', 'quem', 'quando', 'onde', 'como', 'sem', 'ate', 'desde', 'so', 'tambem', 'muito', 'mais',
  // palavras que aparecem com inicial maiuscula sem ser nome de pessoa
  'bom', 'boa', 'tarde', 'noite', 'ola', 'oi', 'prezados', 'prezado', 'prezada', 'caros', 'nota', 'fiscal',
  'loja', 'matriz', 'centro', 'banco', 'mercado', 'livre', 'brasil', 'correios', 'sul', 'norte', 'leste',
  'oeste', 'rio', 'grande', 'minas', 'gerais', 'belo', 'horizonte', 'porto', 'alegre', 'curitiba', 'recife',
  'salvador', 'fortaleza', 'brasilia', 'goiania', 'manaus', 'belem', 'florianopolis', 'campinas', 'janeiro',
  'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro',
  'dezembro', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado', 'domingo', 'feira', 'windows',
  'excel', 'google', 'microsoft', 'whatsapp', 'erp', 'att', 'atenciosamente', 'abs', 'grato', 'grata',
  'setor', 'departamento', 'equipe', 'empresa', 'fabrica', 'deposito', 'estoque', 'servidor', 'internet',
]);

const CONECTORES_NOME = new Set(['da', 'de', 'do', 'das', 'dos']);
const SANTOS = new Set(['sao', 'santa', 'santo']);

/** Lugares cujo nome contem nome de pessoa. O trecho inteiro fica de fora da deteccao de nome. */
const TOPONIMOS =
  /\b(?:porto de santos|baixada santista|paulo afonso|jo[aã]o pessoa|pedro leopoldo|lucas do rio verde|ribeir[aã]o pires|juiz de fora|ana rech|s[aã]o (?:jos[eé]|jo[aã]o|pedro|paulo|lu[ií]s|carlos|bernardo|gabriel|leopoldo|miguel|francisco|sebasti[aã]o|mateus|vicente|caetano)(?: d[oae]s? [a-zà-ÿ]+)?)\b/giu;

/** Depois destes, qualquer palavra que nao seja de parada e tratada como nome, mesmo em minuscula. */
const GATILHO_FORTE =
  /(?:^|[^a-z])(?:meu nome e|me chamo|me chama|aqui e o|aqui e a|sou o|sou a|quem fala e o|quem fala e a|quem fala e)$/;

/** Assinatura e rotulo: so valem quando a palavra seguinte tem inicial maiuscula ou esta na lista de nomes. */
const GATILHO_FRACO =
  /(?:^|[^a-z])(?:att|atte|atenciosamente|abs|abraco|abracos|grato|grata|obrigado|obrigada|assinado|ass|nome|cliente|usuario|usuaria|colaborador|colaboradora|funcionario|funcionaria|titular|sr|sra|senhor|senhora|dona|seu|dr|dra|com o|com a)\s?[.,:;-]?$/;

/** Ultima palavra de cada gatilho acima. Evita normalizar o contexto de toda palavra do texto. */
// biome-ignore format: lista compacta
const ULTIMA_DO_GATILHO = new Set([
  'e', 'chamo', 'chama', 'o', 'a', 'att', 'atte', 'atenciosamente', 'abs', 'abraco', 'abracos', 'grato',
  'grata', 'obrigado', 'obrigada', 'assinado', 'ass', 'nome', 'cliente', 'usuario', 'usuaria', 'colaborador',
  'colaboradora', 'funcionario', 'funcionaria', 'titular', 'sr', 'sra', 'senhor', 'senhora', 'dona', 'seu',
  'dr', 'dra',
]);

const ROTULO_CPF = /(?:cpf|c\.p\.f\.?|documento)[^\d\n]{0,12}$/i;
const ROTULO_TELEFONE =
  /(?<![a-zà-ÿ])(?:tels?|telefones?|fones?|fixos?|whats|whatsapp|zap|cel|celular|celulares|contatos?)\b[^\d\n]{0,10}$/i;
/** "whatsapp do motorista: 3000-0001". Mais longe do rotulo, so vale se o numero nao for de pedido ou nota. */
const ROTULO_TELEFONE_LONGE = new RegExp(ROTULO_TELEFONE.source.replace('{0,10}', '{0,20}'), 'i');
/** Prefixo de codigo colado ao numero: "PED-11900000007", "/pedidos/11900000007". So vale para digitos corridos. */
const PREFIXO_DE_CODIGO =
  /(?:^|[^a-zà-ÿ])(?:pedidos?|ped|chamados?|tickets?|inc|req|os|nfe?|notas?|faturas?|boletos?|protocolos?|prot|lotes?|sku|itens|item|serie|série|codigo|código|cod|cód|rastreio|ref|id)[./-]$/i;

export function cpfValido(digitos: string): boolean {
  if (!/^\d{11}$/.test(digitos)) return false;
  if (/^(\d)\1{10}$/.test(digitos)) return false;
  const nums = digitos.split('').map(Number);
  const digito = (tamanho: number) => {
    let soma = 0;
    for (let i = 0; i < tamanho; i += 1) soma += nums[i] * (tamanho + 1 - i);
    const resto = (soma * 10) % 11;
    return resto === 10 ? 0 : resto;
  };
  return digito(9) === nums[9] && digito(10) === nums[10];
}

/**
 * Repete a busca com o que ja foi achado coberto, ate nao sobrar nada. Em "Ana Lima, 3000-0001" o numero so
 * conta como telefone depois que o nome vira marcador. Com uma passada so, ele apareceria no guardrail, que
 * recusaria o chamado.
 *
 * Dados do mesmo tipo em sequencia ("51900000002-51900000001-...") saem todos na mesma passada, porque emails e
 * telefones cobrem o que acharam antes de seguir. Se cada um pedisse uma passada, o tempo cresceria com o
 * quadrado da quantidade.
 */
export function detectarPii(texto: string): OcorrenciaPii[] {
  const achados: OcorrenciaPii[] = [];
  let restante = texto;
  for (;;) {
    const numeros = resolverSobreposicao([
      ...cpfs(restante),
      ...telefones(restante),
      ...comTipo(restante, cartoes(restante), 'cartao'),
      ...comTipo(restante, cnpjs(restante), 'cnpj'),
      ...comTipo(restante, rgs(restante), 'rg'),
    ]);
    const enderecos = emails(restante).map((email) => separarDoNumero(email, numeros));
    const novos = resolverSobreposicao([
      ...enderecos,
      ...numeros,
      ...comTipo(restante, chavesPix(restante), 'pix'),
      ...comTipo(restante, ceps(restante), 'cep'),
      ...comTipo(restante, placas(restante), 'placa'),
      ...nomes(restante).map((nome) => recortarNome(nome, enderecos)),
    ]);
    if (novos.length === 0) return achados.sort((a, b) => a.inicio - b.inicio);
    achados.push(...novos);
    for (const item of novos) restante = cobrir(restante, item);
  }
}

function comTipo(texto: string, trechos: Trecho[], tipo: TipoPii): OcorrenciaPii[] {
  return trechos.map((trecho) => ({ ...trecho, tipo, valor: texto.slice(trecho.inicio, trecho.fim) }));
}

const PARTE_LOCAL = 'a-zA-Z0-9À-ÖØ-öø-ÿ._%+-';
// O olhar para tras faz a busca comecar so no inicio de cada trecho. Sem ele, um texto longo sem espaco e
// relido a partir de cada letra.
// O grupo se repete por causa de dois emails sem separador: "ana@example.comjoao@example.com" sai inteiro.
const EMAIL = new RegExp(
  String.raw`(?<![${PARTE_LOCAL}])[${PARTE_LOCAL}]+(?: ?(?:@|\(@\)|\[@\]) ?[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})+`,
  'g',
);
/** Sem o ".com" no fim, a parte antes do arroba ja identifica. Com espaco em volta seria mencao: "valeu @loja". */
const EMAIL_SEM_PONTO = new RegExp(`(?<![${PARTE_LOCAL}])[${PARTE_LOCAL}]+@[a-zA-Z][a-zA-Z0-9-]+`, 'g');
const PONTO = String.raw`\s*(?:\.|\b(?:ponto|dot)\b|[([]\s*(?:ponto|dot)\s*[)\]])\s*`;
const PROVEDOR = '(?:gmail|hotmail|outlook|yahoo|icloud|uol|bol|terra)(?![a-zA-Z0-9-])';
/** "joana ponto prado arroba ..." e "joanaarrobaexample.com": o que vem antes do arroba sai inteiro. */
const LOCAL_POR_EXTENSO = String.raw`(?:[${PARTE_LOCAL}]+\s+(?:ponto|underline|underscore|tra[cç]o|h[ií]fen)\s+){0,4}[${PARTE_LOCAL}]+`;
const EMAIL_POR_EXTENSO = new RegExp(
  String.raw`(?<![${PARTE_LOCAL}])${LOCAL_POR_EXTENSO}(?:(?:\s+arroba\s+|\s*[([{]\s*(?:arroba|at)\s*[)\]}]\s*)(?:[a-zA-Z0-9-]+(?:${PONTO}[a-zA-Z]{2,})+|${PROVEDOR})|\s+at\s+[a-zA-Z0-9-]+\s+dot\s+[a-zA-Z]{2,}|(?<=[${PARTE_LOCAL}])arroba[a-zA-Z0-9-]+\.[a-zA-Z]{2,})+`,
  'gi',
);

function emails(texto: string): OcorrenciaPii[] {
  const achados: OcorrenciaPii[] = [];
  let restante = texto;
  for (;;) {
    const novos = juntarEncostados(restante, [
      ...coletarCobrindo(restante, EMAIL, 'email'),
      ...coletarCobrindo(restante, EMAIL_SEM_PONTO, 'email'),
      ...coletarCobrindo(restante, EMAIL_POR_EXTENSO, 'email'),
    ]);
    if (novos.length === 0) return achados;
    achados.push(...novos);
    for (const item of novos) restante = cobrir(restante, item);
  }
}

/**
 * Em "444 444 444 07-joao@example.com" a parte local do email comeca no meio do CPF. Como o email tem prioridade,
 * ele levaria so o "09" e o resto do CPF ficaria no texto. O numero fica inteiro e o email comeca depois dele.
 */
function separarDoNumero(email: OcorrenciaPii, numeros: OcorrenciaPii[]): OcorrenciaPii {
  const numero = numeros.find((item) => item.inicio < email.inicio && email.inicio < item.fim && item.fim < email.fim);
  if (!numero) return email;
  const resto = email.valor.slice(numero.fim - email.inicio);
  const valor = resto.replace(/^[._%+-]+(?=[^\s@])/, '');
  return { ...email, inicio: email.fim - valor.length, valor };
}

/**
 * Em "ana@example.com.Thiago Lima" o dominio vai ate "Thiago". O email fica com essa parte, e "Lima" continua
 * sendo nome. Do lado esquerdo, so o que ja e nome conhecido fica: em "Contato joao@example.com" nao ha nome.
 */
function recortarNome(nome: OcorrenciaPii, emails: OcorrenciaPii[]): OcorrenciaPii {
  const antes = emails.find((email) => email.inicio <= nome.inicio && nome.inicio < email.fim && email.fim < nome.fim);
  if (antes) {
    const valor = nome.valor.slice(antes.fim - nome.inicio).trimStart();
    return recortarNome({ ...nome, inicio: nome.fim - valor.length, valor }, emails);
  }
  const depois = emails.find((email) => nome.inicio < email.inicio && email.inicio < nome.fim);
  if (!depois) return nome;
  const valor = nome.valor.slice(0, depois.inicio - nome.inicio).trimEnd();
  const conhecido = valor.split(/\s+/).every((palavra) => {
    const norm = normalizarPalavra(palavra);
    return NOMES_NORM.has(norm) || SOBRENOMES_AMBIGUOS.has(norm);
  });
  return conhecido ? { ...nome, fim: nome.inicio + valor.length, valor } : nome;
}

/**
 * Emails que se encostam ou se cruzam viram um so. Em "ana@example.com-jose arroba example ponto com" as duas
 * escritas disputam o "com-jose", e escolher uma deixaria parte da outra no texto.
 */
function juntarEncostados(texto: string, emails: OcorrenciaPii[]): OcorrenciaPii[] {
  const juntos: OcorrenciaPii[] = [];
  for (const email of [...emails].sort((a, b) => a.inicio - b.inicio)) {
    const ultimo = juntos[juntos.length - 1];
    if (ultimo && email.inicio <= ultimo.fim) {
      ultimo.fim = Math.max(ultimo.fim, email.fim);
      ultimo.valor = texto.slice(ultimo.inicio, ultimo.fim);
    } else {
      juntos.push({ ...email });
    }
  }
  return juntos;
}

/** Cobre cada achado antes de procurar o proximo, que pode comecar colado nele. */
function coletarCobrindo(texto: string, regex: RegExp, tipo: TipoPii): OcorrenciaPii[] {
  const achados: OcorrenciaPii[] = [];
  let restante = texto;
  for (let match = casar(regex, restante, 0); match; match = casar(regex, restante, regex.lastIndex)) {
    const item = { inicio: match.index, fim: regex.lastIndex, tipo, valor: match[0] };
    achados.push(item);
    restante = cobrir(restante, item);
  }
  return achados;
}

export function mascararTexto(texto: string): ResultadoMascara {
  const ocorrencias = detectarPii(texto);
  const mapa = new Map<string, string>();
  const contagem: Partial<Record<TipoPii, number>> = {};
  const emOrdem = [...ocorrencias].sort((a, b) => a.inicio - b.inicio || a.fim - b.fim);
  for (const item of emOrdem) {
    const chave = `${item.tipo}:${normalizarValor(item)}`;
    if (mapa.has(chave)) continue;
    contagem[item.tipo] = (contagem[item.tipo] ?? 0) + 1;
    mapa.set(chave, `[${ROTULO[item.tipo]}_${contagem[item.tipo]}]`);
  }

  let saida = texto;
  for (const item of [...ocorrencias].sort((a, b) => b.inicio - a.inicio)) {
    const token = mapa.get(`${item.tipo}:${normalizarValor(item)}`);
    if (!token) continue;
    saida = saida.slice(0, item.inicio) + token + saida.slice(item.fim);
  }

  const tipos = TIPOS_PII.filter((tipo) => ocorrencias.some((item) => item.tipo === tipo));
  return { texto: saida, tipos, quantidade: ocorrencias.length };
}

export class BloqueioPii extends Error {
  readonly status = 422;

  constructor(readonly tipos: TipoPii[]) {
    super('O texto ainda contem dados pessoais depois do mascaramento. A chamada ao modelo foi bloqueada.');
    this.name = 'BloqueioPii';
  }
}

export function assertSemPii(texto: string): void {
  const restantes = detectarPii(texto);
  if (restantes.length === 0) return;
  const tipos = TIPOS_PII.filter((tipo) => restantes.some((item) => item.tipo === tipo));
  throw new BloqueioPii(tipos);
}

function coletar(texto: string, regex: RegExp, tipo: TipoPii, destino: OcorrenciaPii[]): void {
  for (const match of texto.matchAll(regex)) {
    const valor = match[0];
    const inicio = match.index ?? 0;
    destino.push({ inicio, fim: inicio + valor.length, tipo, valor });
  }
}

const SEPARADOR_CPF = String.raw`(?:\s{0,2}(?:[-–—./]|ponto|tra[cç]o|h[ií]fen|barra|d[ií]gito|dv)\s{0,2}|\s{1,3})?`;
const CPF_SOLTO = new RegExp(
  String.raw`(?<![\d.])\d{3}${SEPARADOR_CPF}\d{3}${SEPARADOR_CPF}\d{3}${SEPARADOR_CPF}\d{2}(?!\d)`,
  'gi',
);

/**
 * CPF com pontuacao canonica entra sempre. Nas outras escritas (so digitos, espacos, barra)
 * entra se o digito verificador fecha ou se a palavra "cpf" vem logo antes. Com o digito errado e sem
 * rotulo, entra se nada em volta disser que e codigo: "protocolo 11111111111" continua no texto.
 */
function cpfs(texto: string): OcorrenciaPii[] {
  const achados: OcorrenciaPii[] = comTipo(texto, cpfsDitados(texto), 'cpf');
  coletar(texto, /(?<!\d)\d{3}\.\d{3}\.\d{3}-\d{2}(?!\d)/g, 'cpf', achados);
  for (const match of texto.matchAll(CPF_SOLTO)) {
    const valor = match[0];
    const inicio = match.index ?? 0;
    const rotulado = ROTULO_CPF.test(texto.slice(Math.max(0, inicio - 24), inicio));
    // Onze digitos corridos com DDD e nove na frente sao um celular, ou um codigo que a regra do telefone recusou.
    const celular = /^\d+$/.test(valor) && temDddValido(valor);
    if (rotulado || cpfValido(valor.replace(/\D/g, '')) || (!celular && pareceCpf(valor, texto, inicio))) {
      achados.push({ inicio, fim: inicio + valor.length, tipo: 'cpf', valor });
    }
  }
  return achados;
}

/**
 * Telefone com DDD valido: celular (9 digitos) ou fixo (8 digitos comecando de 2 a 5), com ou sem +55.
 * Escrito so com digitos, entra apenas o celular: dez digitos corridos costumam ser codigo de pedido.
 * Sem DDD, entra o celular com separador ("90000-0001") e o numero de 8 digitos depois de um rotulo.
 * Logo depois de "telefone", "zap" e parecidos, os digitos corridos entram com ou sem DDD.
 * Com outro codigo de pais, o "+" na frente basta.
 *
 * Pontuacao em volta so tira o numero do jogo quando esta colada a um digito do outro lado:
 * "1.234,56", "10/12/2026" e "2026/51900000002" ficam no texto, e "tel.51900000002" ou
 * "wa.me/5551900000002" sao mascarados. A excecao e a lista ("A/B", "A,B"): ali o que esta do
 * outro lado do separador e outro telefone, e todos entram, mesmo quando so o primeiro tem DDD.
 */
const ASSINANTE = String.raw`(?:9[ .-]?\d{4}|[2-5]\d{3})`;
const COM_DDD = String.raw`(?:\+?55[ .-]?)?\(?0?\d{2}\)?[ .-]?${ASSINANTE}[ .-]?\d{4}`;
const SEM_DDD = String.raw`${ASSINANTE}[ .-]\d{4}`;
const SEPARADOR_DE_LISTA = ' ?[/,;] ?';
const NAO_COLADO_A_DIGITO = String.raw`(?<!\d)(?<!\d[.,/-])`;
/** Separa o DDD e a primeira metade do numero que COM_DDD achou. */
const PARTES_COM_DDD = /^(?:\+?55[ .-]?)?\(?0?(\d{2})\)?[ .-]?(9[ .-]?\d{4}|[2-5]\d{3})[ .-]?\d{4}$/;
/** Ramal depois da barra: "(51) 3000-0001/4445". So vale com o DDD entre parenteses: "11 3000-0004/2026" e nota. */
const RAMAL = /^\/\d{1,4}(?!\d|[./-]\d)/;
const LISTA_COM_DDD = new RegExp(String.raw`^${SEPARADOR_DE_LISTA}${COM_DDD}(?!\d)`);
/** Marcador ja aplicado, ou o que esta busca ja cobriu, e um separador: o numero seguinte continua a lista. */
const DEPOIS_DE_MARCADOR = new RegExp(
  String.raw`(?:${COBERTURA}|\[(?:${Object.values(ROTULO).join('|')})_\d+\])${SEPARADOR_DE_LISTA}$`,
);

// As buscas com "y" sao testadas so na posicao em que um numero comeca.
const INICIO_DE_NUMERO = /(?<!\d)[\d(+]/g;
const ANTES_DO_TELEFONE = `(?:${NAO_COLADO_A_DIGITO}|(?<=${COM_DDD}${SEPARADOR_DE_LISTA}))`;
const TELEFONE_COM_DDD = new RegExp(String.raw`${ANTES_DO_TELEFONE}${COM_DDD}(?!\d)`, 'y');
const TELEFONE_SEM_DDD = new RegExp(String.raw`${NAO_COLADO_A_DIGITO}${SEM_DDD}(?!\d|\/\d)`, 'y');
const SO_DIGITOS = new RegExp(String.raw`${NAO_COLADO_A_DIGITO}(?:0?\d{2})?${ASSINANTE}\d{4}(?!\d|[/-]\d)`, 'y');
const DATA_CORRIDA = /^20\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/;
const INTERNACIONAL = /(?<!\d)\+(?!55)\d{1,3}[ .-]?\(?\d{1,4}\)?(?:[ .-]?\d{2,4}){2,4}(?!\d)/y;
const INICIO_DE_LISTA = new RegExp(String.raw`${ANTES_DO_TELEFONE}(?=[\d(+])`, 'y');
const ITEM_DE_LISTA = new RegExp(String.raw`(?:${COM_DDD}|${SEM_DDD})(?!\d)`, 'y');

function casar(regex: RegExp, texto: string, posicao: number): RegExpExecArray | null {
  regex.lastIndex = posicao;
  return regex.exec(texto);
}

/** Le o texto uma vez, da esquerda para a direita, e cobre cada telefone antes de olhar o proximo. */
function telefones(texto: string): OcorrenciaPii[] {
  const achados: OcorrenciaPii[] = [];
  let restante = texto;
  let posicao = 0;
  for (;;) {
    const numero = casar(INICIO_DE_NUMERO, restante, posicao);
    if (!numero) return achados;
    posicao = numero.index + 1;
    for (const trecho of telefonesNaPosicao(restante, numero.index)) {
      achados.push({ ...trecho, tipo: 'telefone', valor: texto.slice(trecho.inicio, trecho.fim) });
      restante = cobrir(restante, trecho);
      posicao = trecho.fim;
    }
  }
}

function telefonesNaPosicao(texto: string, inicio: number): Trecho[] {
  const lista = listaComBarra(texto, inicio);
  if (lista.length > 0) return lista;
  const comDdd = casar(TELEFONE_COM_DDD, texto, inicio)?.[0];
  if (comDdd !== undefined && aceitaComDdd(comDdd, texto, inicio)) return [{ inicio, fim: inicio + comDdd.length }];
  const semDdd = casar(TELEFONE_SEM_DDD, texto, inicio)?.[0];
  if (semDdd !== undefined && aceitaSemDdd(semDdd, texto, inicio)) return [{ inicio, fim: inicio + semDdd.length }];
  const corrido = casar(SO_DIGITOS, texto, inicio)?.[0];
  if (corrido !== undefined && aceitaCorrido(corrido, texto, inicio)) return [{ inicio, fim: inicio + corrido.length }];
  const deFora = casar(INTERNACIONAL, texto, inicio)?.[0];
  if (deFora !== undefined && deFora.replace(/\D/g, '').length >= 10) return [{ inicio, fim: inicio + deFora.length }];
  return [];
}

function aceitaComDdd(valor: string, texto: string, inicio: number): boolean {
  if (!temDddValido(valor)) return false;
  if (/^\d+$/.test(valor) && PREFIXO_DE_CODIGO.test(texto.slice(Math.max(0, inicio - 24), inicio))) return false;
  const fim = inicio + valor.length;
  const depois = texto.slice(fim, fim + 30);
  return !/^\/\d/.test(depois) || LISTA_COM_DDD.test(depois) || (valor.includes('(') && RAMAL.test(depois));
}

/** "zap 900000002", "tel 5130000001". Em "fone do pedido 30000001" o numero e do pedido. */
function aceitaCorrido(valor: string, texto: string, inicio: number): boolean {
  if (!/^\d+$/.test(valor) || DATA_CORRIDA.test(valor)) return false;
  return rotuladoDeLonge(texto, inicio);
}

function rotuladoDeLonge(texto: string, inicio: number): boolean {
  return ROTULO_TELEFONE_LONGE.test(texto.slice(Math.max(0, inicio - 32), inicio)) && !aposCodigo(texto, inicio);
}

/** Escrito so com digitos, conta apenas o celular. DDD que nao existe, entre parenteses, e telefone digitado errado. */
function temDddValido(valor: string): boolean {
  const partes = PARTES_COM_DDD.exec(valor);
  if (!partes) return false;
  if (!DDDS.has(partes[1])) return valor.includes('(');
  return !/^\d+$/.test(valor) || partes[2].length === 5;
}

/**
 * O celular com separador entra solto. O fixo, e o numero colado a pontuacao, so depois de um rotulo
 * ("tel.3000-0001", "cel.90000-0001") ou de outro dado ja coberto, na mesma lista.
 */
function aceitaSemDdd(valor: string, texto: string, inicio: number): boolean {
  if (ehCelular(valor) && !/[.,/-]/.test(texto[inicio - 1] ?? '')) return true;
  const antes = texto.slice(Math.max(0, inicio - 24), inicio);
  if (ROTULO_TELEFONE.test(antes) || DEPOIS_DE_MARCADOR.test(antes)) return true;
  return rotuladoDeLonge(texto, inicio);
}

function ehCelular(valorSemDdd: string): boolean {
  return valorSemDdd.replace(/\D/g, '').length === 9;
}

/**
 * Lista com barra, em que cada numero tem um digito do outro lado da barra: "cel 90000-0002/90000-0001",
 * "(51) 3000-0001/3000-0002/3000-0003". Precisa de dois numeros em formato de telefone e de um sinal de que
 * sao telefones: DDD valido, rotulo antes ou celular com separador. "3000-0001/2026" nao e lista.
 */
function listaComBarra(texto: string, inicio: number): Trecho[] {
  if (!casar(INICIO_DE_LISTA, texto, inicio)) return [];
  const itens: Trecho[] = [];
  let sinal = aceitaSemDdd('', texto, inicio);
  let posicao = inicio;
  for (;;) {
    const valor = casar(ITEM_DE_LISTA, texto, posicao)?.[0];
    if (valor === undefined) break;
    const comDdd = PARTES_COM_DDD.test(valor);
    if (comDdd && !temDddValido(valor)) break;
    const fim = posicao + valor.length;
    if (/^[.-]\d/.test(texto.slice(fim, fim + 2))) break;
    sinal ||= comDdd || aceitaSemDdd(valor, texto, inicio);
    itens.push({ inicio: posicao, fim });
    if (texto[fim] !== '/') break;
    posicao = fim + 1;
  }
  return sinal && itens.length > 1 ? itens : [];
}

const CACHE_PALAVRAS = new Map<string, string>();

function normalizarPalavra(palavra: string): string {
  const guardada = CACHE_PALAVRAS.get(palavra);
  if (guardada !== undefined) return guardada;
  if (CACHE_PALAVRAS.size > 20_000) CACHE_PALAVRAS.clear();
  const norm = normalizar(palavra);
  CACHE_PALAVRAS.set(palavra, norm);
  return norm;
}

type Palavra = {
  inicio: number;
  fim: number;
  norm: string;
  /** Inicial maiuscula e o resto minusculo: "Thiago", nao "THIAGO" nem "thiago". */
  titulo: boolean;
  conhecido: boolean;
  parada: boolean;
  protegido: boolean;
  /** So espacos entre esta palavra e a anterior, na mesma linha. */
  colada: boolean;
};

function lerPalavras(texto: string): Palavra[] {
  const protegidos = [...texto.matchAll(TOPONIMOS)].map((match) => {
    const inicio = match.index ?? 0;
    return { inicio, fim: inicio + match[0].length };
  });
  const palavras: Palavra[] = [];
  for (const match of texto.matchAll(/[A-Za-zÀ-ÖØ-öø-ÿ]+/g)) {
    const inicio = match.index ?? 0;
    const fim = inicio + match[0].length;
    const norm = normalizarPalavra(match[0]);
    const anterior = palavras[palavras.length - 1];
    const colada = anterior !== undefined && /^[ \t]+$/.test(texto.slice(anterior.fim, inicio));
    // Marcador ja aplicado ("[NOME_1]") nao e palavra do texto.
    const marcador = texto[inicio - 1] === '[' || /^_\d+\]/.test(texto.slice(fim, fim + 5));
    palavras.push({
      inicio,
      fim,
      norm,
      titulo: /^[A-ZÀ-ÖØ-Ý][a-zà-öø-ÿ]+$/.test(match[0]),
      conhecido: NOMES_NORM.has(norm),
      parada: marcador || PARADA_NOME.has(norm),
      protegido:
        marcador ||
        protegidos.some((trecho) => inicio < trecho.fim && trecho.inicio < fim) ||
        (colada && SANTOS.has(anterior.norm)),
      colada,
    });
  }
  return palavras;
}

/**
 * Nome de pessoa sem modelo de NER: lista de nomes comuns, frases de apresentacao, assinatura,
 * rotulo ("cliente", "sr.") e sequencia de palavras com inicial maiuscula. Cada regra acha um
 * ponto de partida e o nome cresce para os lados enquanto as palavras vizinhas parecerem nome.
 */
function nomes(texto: string): OcorrenciaPii[] {
  const palavras = lerPalavras(texto);
  const achados: OcorrenciaPii[] = [];
  const pareceNome = (palavra: Palavra | undefined): boolean =>
    palavra !== undefined &&
    !palavra.protegido &&
    !palavra.parada &&
    (palavra.conhecido || palavra.titulo || SOBRENOMES_AMBIGUOS.has(palavra.norm));

  for (let i = 0; i < palavras.length; i += 1) {
    const atual = palavras[i];
    if (atual.protegido || atual.parada) continue;
    const anterior = palavras[i - 1];
    // So normaliza o trecho anterior quando a palavra de tras pode fechar um gatilho: este laco roda
    // em cada fronteira do pipeline, para cada palavra do chamado.
    const antes =
      anterior && ULTIMA_DO_GATILHO.has(anterior.norm)
        ? normalizar(texto.slice(Math.max(0, atual.inicio - 40), atual.inicio))
        : '';
    const forte = antes !== '' && GATILHO_FORTE.test(antes);
    const fraco = antes !== '' && (atual.titulo || atual.conhecido) && GATILHO_FRACO.test(antes);
    const proxima = palavras[i + 1];
    const dupla = atual.titulo && proxima?.colada === true && proxima.titulo && pareceNome(proxima);
    // "a Kelly do rh": artigo, palavra com inicial maiuscula no meio da frase, "do" ou "da".
    const comArtigo =
      atual.titulo &&
      atual.colada &&
      (anterior?.norm === 'o' || anterior?.norm === 'a') &&
      proxima?.colada === true &&
      (proxima.norm === 'do' || proxima.norm === 'da');
    if (!(atual.conhecido || forte || fraco || dupla || comArtigo)) continue;

    let primeiro = i;
    let ultimo = i;
    if (atual.conhecido && atual.colada && anterior?.titulo && pareceNome(anterior)) primeiro = i - 1;

    let livres = forte ? 1 : 0;
    for (let extras = 0; extras < 4; extras += 1) {
      const seguinte = palavras[ultimo + 1];
      if (!seguinte?.colada) break;
      const depois = palavras[ultimo + 2];
      if (CONECTORES_NOME.has(seguinte.norm) && depois?.colada === true && pareceNome(depois)) {
        ultimo += 2;
      } else if (pareceNome(seguinte)) {
        ultimo += 1;
      } else if (livres > 0 && !seguinte.parada && !seguinte.protegido) {
        // Depois de "me chamo", aceita um sobrenome em minuscula que nao esta em lista nenhuma.
        livres -= 1;
        ultimo += 1;
      } else {
        break;
      }
    }

    const inicio = palavras[primeiro].inicio;
    const fim = palavras[ultimo].fim;
    achados.push({ inicio, fim, tipo: 'nome', valor: texto.slice(inicio, fim) });
    i = ultimo;
  }
  return achados;
}

function normalizarValor(item: OcorrenciaPii): string {
  if (item.tipo === 'email') return item.valor.toLowerCase();
  // CPF ditado ("um um um 111...") nao tem todos os digitos em algarismo: ai vale o texto.
  if (item.tipo === 'telefone' || (item.tipo === 'cpf' && !/\p{L}{3}/u.test(item.valor)))
    return item.valor.replace(/\D/g, '');
  // Validade e codigo de seguranca ficam fora da comparacao: o mesmo cartao recebe o mesmo marcador.
  if (item.tipo === 'cartao') return item.valor.replace(/\D/g, '').slice(0, 16);
  if (item.tipo === 'placa' || item.tipo === 'pix' || item.tipo === 'rg' || item.tipo === 'cnpj')
    return item.valor.toLowerCase().replace(/[^a-z0-9]/g, '');
  return normalizar(item.valor);
}

function resolverSobreposicao(itens: OcorrenciaPii[]): OcorrenciaPii[] {
  const ordenados = [...itens].sort((a, b) => {
    const prioridade = PRIORIDADE_TIPO[b.tipo] - PRIORIDADE_TIPO[a.tipo];
    if (prioridade !== 0) return prioridade;
    const tamanho = b.fim - b.inicio - (a.fim - a.inicio);
    if (tamanho !== 0) return tamanho;
    return a.inicio - b.inicio;
  });
  const aceitos: OcorrenciaPii[] = [];
  for (const item of ordenados) {
    const conflita = aceitos.some((outro) => item.inicio < outro.fim && outro.inicio < item.fim);
    if (!conflita) aceitos.push(item);
  }
  return aceitos.sort((a, b) => a.inicio - b.inicio);
}

export const NOMES_SINTETICOS = {
  primeiros: ['ana', 'joao', 'maria', 'pedro', 'camila', 'lucas', 'juliana', 'rafael'],
  sobrenomes: ['silva', 'santos', 'oliveira', 'souza', 'pereira', 'almeida'],
};
