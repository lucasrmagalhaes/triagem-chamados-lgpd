import { normalizar } from '../dominio/texto';

export const TIPOS_PII = ['cpf', 'email', 'telefone', 'nome'] as const;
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
};

const PRIORIDADE_TIPO: Record<TipoPii, number> = {
  email: 4,
  cpf: 3,
  telefone: 2,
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
const ROTULO_TELEFONE = /(?:tel|telefone|fone|fixo|whats|whatsapp|zap|cel|celular|contato)\b[^\d\n]{0,10}$/i;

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
 * Repete a busca com o que ja foi achado coberto, ate nao sobrar nada. Em "51998765432-51988887777" o segundo
 * numero so aparece depois que o primeiro sai do lado dele. Com uma passada so, ele apareceria no guardrail,
 * que recusaria o chamado.
 */
export function detectarPii(texto: string): OcorrenciaPii[] {
  const achados: OcorrenciaPii[] = [];
  let restante = texto;
  for (;;) {
    const novos = detectarUmaVez(restante);
    if (novos.length === 0) return achados.sort((a, b) => a.inicio - b.inicio);
    achados.push(...novos);
    for (const { inicio, fim } of novos) {
      restante = restante.slice(0, inicio) + cobertura(fim - inicio) + restante.slice(fim);
    }
  }
}

/** Ocupa o lugar do achado, no mesmo tamanho, com colchetes nas pontas como o marcador que vai para o texto. */
function cobertura(tamanho: number): string {
  return tamanho < 2 ? ']' : `[${'_'.repeat(tamanho - 2)}]`;
}

function detectarUmaVez(texto: string): OcorrenciaPii[] {
  const achados: OcorrenciaPii[] = [];
  coletar(texto, /[a-zA-Z0-9À-ÖØ-öø-ÿ._%+-]+ ?@ ?[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, 'email', achados);
  coletar(
    texto,
    /[a-zA-Z0-9À-ÖØ-öø-ÿ._%+-]+(?:\s+arroba\s+|\s*[([]\s*(?:arroba|at)\s*[)\]]\s*)[a-zA-Z0-9-]+(?:\s*(?:\.|\bponto\b)\s*[a-zA-Z]{2,})+/gi,
    'email',
    achados,
  );
  achados.push(...cpfs(texto));
  achados.push(...telefones(texto));
  achados.push(...nomes(texto));
  return resolverSobreposicao(achados);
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

/**
 * CPF com pontuacao canonica entra sempre. Nas outras escritas (so digitos, espacos, barra)
 * entra se o digito verificador fecha ou se a palavra "cpf" vem logo antes. Assim um numero
 * de pedido de 11 digitos continua no texto.
 */
function cpfs(texto: string): OcorrenciaPii[] {
  const achados: OcorrenciaPii[] = [];
  coletar(texto, /(?<!\d)\d{3}\.\d{3}\.\d{3}-\d{2}(?!\d)/g, 'cpf', achados);
  // Cada separador pode ser ponto, hifen, barra ou espaco. O que segura o falso positivo e o digito verificador.
  const solto = /(?<![\d.])\d{3}(?:\s?[-–./]\s?|\s)?\d{3}(?:\s?[-–./]\s?|\s)?\d{3}(?:\s?[-–./]\s?|\s)?\d{2}(?!\d)/g;
  for (const match of texto.matchAll(solto)) {
    const valor = match[0];
    const inicio = match.index ?? 0;
    const rotulado = ROTULO_CPF.test(texto.slice(Math.max(0, inicio - 24), inicio));
    if (rotulado || cpfValido(valor.replace(/\D/g, ''))) {
      achados.push({ inicio, fim: inicio + valor.length, tipo: 'cpf', valor });
    }
  }
  return achados;
}

/**
 * Telefone com DDD valido: celular (9 digitos) ou fixo (8 digitos comecando de 2 a 5), com ou sem +55.
 * Escrito so com digitos, entra apenas o celular: dez digitos corridos costumam ser codigo de pedido.
 * Sem DDD, entra o celular com separador ("98888-7777") e o numero de 8 digitos depois de um rotulo.
 *
 * Pontuacao em volta so tira o numero do jogo quando esta colada a um digito do outro lado:
 * "1.234,56", "10/12/2026" e "2026/51998765432" ficam no texto, e "tel.51998765432" ou
 * "wa.me/5551998765432" sao mascarados. A excecao e a lista ("A/B", "A,B"): ali o que esta do
 * outro lado do separador e outro telefone, e os dois entram, mesmo quando so o primeiro tem DDD.
 */
const NUCLEO_COM_DDD = String.raw`(?:\+?55[ .-]?)?\(?0?\d{2}\)?[ .-]?(?:9[ .-]?\d{4}|[2-5]\d{3})[ .-]?\d{4}`;
const SEPARADOR_DE_LISTA = String.raw` ?[/,;] ?`;
/** Numero sem DDD depois da barra: "51 99876-5432/98888-7777". */
const LISTA_SEM_DDD = /^\/(?:9[ .-]?\d{4}|[2-5]\d{3})[ .-]\d{4}(?!\d|[./-]\d)/;
/** Ramal depois da barra: "(51) 3333-4444/4445". So vale com o DDD entre parenteses: "11 3456-7890/2026" e nota. */
const RAMAL = /^\/\d{1,4}(?!\d|[./-]\d)/;
const ANTES_DO_TELEFONE = String.raw`(?:(?<!\d)(?<!\d[.,/-])|(?<=${NUCLEO_COM_DDD}${SEPARADOR_DE_LISTA}))`;
const LISTA_COM_DDD = new RegExp(String.raw`^${SEPARADOR_DE_LISTA}${NUCLEO_COM_DDD}(?!\d)`);
const TELEFONE_COM_DDD = new RegExp(
  String.raw`${ANTES_DO_TELEFONE}(\+?55[ .-]?)?\(?0?(\d{2})\)?[ .-]?(9[ .-]?\d{4}|[2-5]\d{3})[ .-]?\d{4}(?!\d)`,
  'g',
);

function telefones(texto: string): OcorrenciaPii[] {
  const achados: OcorrenciaPii[] = [];
  for (const match of texto.matchAll(TELEFONE_COM_DDD)) {
    const valor = match[0];
    const inicio = match.index ?? 0;
    if (!DDDS.has(match[2])) continue;
    const celular = match[3].startsWith('9') && match[3].replace(/\D/g, '').length === 5;
    const soDigitos = /^\d+$/.test(valor);
    if (soDigitos && !celular) continue;
    const depois = texto.slice(inicio + valor.length, inicio + valor.length + 30);
    const lista = LISTA_COM_DDD.test(depois) || LISTA_SEM_DDD.test(depois);
    const ramal = valor.includes('(') && RAMAL.test(depois);
    if (/^\/\d/.test(depois) && !lista && !ramal) continue;
    achados.push({ inicio, fim: inicio + valor.length, tipo: 'telefone', valor });
  }
  coletar(texto, /(?<![\d.,/-])9[ .-]?\d{4}[ .-]\d{4}(?![\d/])/g, 'telefone', achados);
  // Depois de um rotulo ("tel.3333-4444", "cel.98888-7777") ou de outro numero ja coberto, na mesma lista,
  // o numero sem DDD entra mesmo colado a pontuacao.
  for (const match of texto.matchAll(/(?<!\d)(?<!\d[.,/-])(?:9[ .-]?\d{4}|[2-5]\d{3})[ .-]\d{4}(?![\d/])/g)) {
    const inicio = match.index ?? 0;
    const antes = texto.slice(Math.max(0, inicio - 24), inicio);
    if (!ROTULO_TELEFONE.test(antes) && !/\] ?[/,;] ?$/.test(antes)) continue;
    achados.push({ inicio, fim: inicio + match[0].length, tipo: 'telefone', valor: match[0] });
  }
  return achados;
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
  if (item.tipo === 'cpf' || item.tipo === 'telefone') return item.valor.replace(/\D/g, '');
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
