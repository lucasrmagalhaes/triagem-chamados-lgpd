import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { avaliarMascaramento, lerCasosPii, vazou } from '../avaliacao/pii';
import { lerDataset } from '../dataset/ler';
import { assertSemPii, BloqueioPii, cpfValido, detectarPii, mascararTexto } from './mascaramento';

describe('mascaramento de dados pessoais', () => {
  it('valida o digito do CPF', () => {
    expect(cpfValido('39053344705')).toBe(true);
    expect(cpfValido('11111111111')).toBe(false);
    expect(cpfValido('123')).toBe(false);
  });

  it('mascara CPF, email, telefone e nome antes de sobrar algum padrao conhecido', () => {
    const original =
      'aqui e o Joao Silva, cpf 390.533.447-05 e tambem 39053344705, email ana.silva@exemplo.com, fone (11) 98888-7777 e +55 21 97777-6666.';
    const resultado = mascararTexto(original);

    expect(resultado.tipos).toEqual(['cpf', 'email', 'telefone', 'nome']);
    expect(resultado.texto).not.toMatch(/390/);
    expect(resultado.texto).not.toMatch(/silva@/i);
    expect(resultado.texto).not.toMatch(/98888/);
    expect(resultado.texto).not.toMatch(/97777/);
    expect(resultado.texto).not.toMatch(/joao/i);
    expect(resultado.texto).toContain('[CPF_1]');
    expect(resultado.texto).toContain('[EMAIL_1]');
    expect(resultado.texto).toContain('[TELEFONE_1]');
    expect(resultado.texto).toContain('[NOME_1]');
    expect(() => assertSemPii(resultado.texto)).not.toThrow();
  });

  it('repete o mesmo token para o mesmo CPF', () => {
    const resultado = mascararTexto('cpf 390.533.447-05 de novo 39053344705');
    expect(resultado.texto.match(/\[CPF_1\]/g)).toHaveLength(2);
    expect(resultado.texto).not.toContain('[CPF_2]');
  });

  it('mascara celular sem pontuacao e preserva numero que nao e CPF nem telefone', () => {
    expect(mascararTexto('me liga 11988887777 por favor').texto).toContain('[TELEFONE_1]');
    const pedido = 'o pedido interno e 1234567890123, sem pressa';
    expect(mascararTexto(pedido).texto).toBe(pedido);
  });

  it('mascara CPF formatado mesmo com digito invalido e ignora 11 digitos invalidos', () => {
    expect(mascararTexto('documento 111.111.111-11 no formulario').texto).toContain('[CPF_1]');
    expect(mascararTexto('protocolo 11111111111 aberto ontem').texto).toContain('11111111111');
  });

  it('mascara nome introduzido fora do dicionario e para antes de palavra comum', () => {
    const resultado = mascararTexto('me chamo Zuleica Pires e o boleto nao caiu');
    expect(resultado.texto).toContain('[NOME_1]');
    expect(resultado.texto).not.toMatch(/zuleica/i);
    expect(resultado.texto).not.toMatch(/pires/i);
    expect(resultado.texto).toContain('boleto');

    const financeiro = mascararTexto('me chamo Ana do financeiro, o boleto nao caiu');
    expect(financeiro.texto).toContain('financeiro');
    expect(financeiro.texto).toContain('boleto');
    expect(financeiro.texto).not.toMatch(/\bana\b/i);
  });

  it('nao trata o telefone depois de me chama no como nome', () => {
    const resultado = mascararTexto('me chama no (11) 98888-7777 quando puder');
    expect(resultado.tipos).toContain('telefone');
    expect(resultado.tipos).not.toContain('nome');
    expect(resultado.texto).toContain('[TELEFONE_1]');
  });

  it('e idempotente e o guardrail barra texto cru', () => {
    const umaVez = mascararTexto('senha da camila ferreira, email c.ferreira@exemplo.com');
    const duasVezes = mascararTexto(umaVez.texto);
    expect(duasVezes.texto).toBe(umaVez.texto);
    expect(() => assertSemPii('cpf 390.533.447-05')).toThrow(BloqueioPii);
    expect(detectarPii('atraso de dois dias na entrega')).toEqual([]);
  });

  it('mascara CPF com hifen, travessao ou espaco em volta em qualquer separador', () => {
    for (const cpf of ['390-533-447-05', '390 533 447 - 05', '390.533.447 – 05', '390/533/447/05', '390-533.447 05']) {
      expect(mascararTexto(`o documento dele e ${cpf} mesmo`).texto).toBe('o documento dele e [CPF_1] mesmo');
    }
  });

  it('nao confunde protocolo ou codigo com CPF quando o digito verificador nao fecha', () => {
    for (const codigo of ['390-533-447-06', '123-456-789-01', '2026-390-533-447']) {
      expect(mascararTexto(`protocolo ${codigo} aberto`).texto).toBe(`protocolo ${codigo} aberto`);
    }
  });

  it('mascara email com arroba por extenso entre parenteses ou colchetes', () => {
    for (const email of [
      'joao.silva(arroba)empresa.com',
      'joao.silva [at] empresa.com.br',
      'joao (arroba) empresa ponto com',
    ]) {
      expect(mascararTexto(`responder para ${email}`).texto).toBe('responder para [EMAIL_1]');
    }
  });

  it('mascara CPF escrito com espacos, barra ou sem validar o digito quando vem rotulado', () => {
    for (const texto of [
      'segue o cpf: 529 982 247 25',
      'o documento e 529982247-25',
      'cpf 529.982.247/25',
      'o cpf dele e 12345678900',
    ]) {
      const resultado = mascararTexto(texto);
      expect(resultado.tipos, texto).toEqual(['cpf']);
      expect(resultado.texto, texto).not.toMatch(/\d{3}/);
    }
  });

  it('mascara telefone com espaco, ponto, fixo, sem DDD e com +55 colado', () => {
    for (const texto of [
      'telefone 11 98888 7777',
      'contato 51 99876.5432',
      'fixo (51) 3333-4444',
      'meu celular e 98888-7777',
      'telefone: 3333-4444',
      'numero +5521977776666',
      'fone (011) 98888-7777',
    ]) {
      const resultado = mascararTexto(texto);
      expect(resultado.tipos, texto).toEqual(['telefone']);
      expect(resultado.texto, texto).not.toMatch(/\d{4}/);
    }
  });

  it('nao confunde codigo de pedido, CNPJ, valor ou data com dado pessoal', () => {
    for (const texto of [
      'pedido 1134567890 nao aparece no rastreio',
      'cnpj 12.345.678/0001-90 com razao social errada',
      'o boleto de 1.234,56 venceu dia 10/12/2026',
      'o romaneio 4455 6677 nao fecha',
      'sku 7891000100103 sem estoque',
      'nota 3333-4444 sem xml',
    ]) {
      expect(detectarPii(texto), texto).toEqual([]);
    }
  });

  it('mascara telefone colado a ponto, barra ou virgula e em lista sem espaco', () => {
    for (const texto of [
      'retornar no tel.51998765432',
      'me chama no wa.me/5551998765432',
      'fones (51) 99876-5432/(51) 98888-7777',
      'telefones 51998765432/51988887777',
      'contatos: 51998765432,51988887777;51977776666',
      'ligar no cel.98888-7777',
      'recado no tel.3333-4444',
      'fixo (51) 3333-4444/RS',
    ]) {
      const resultado = mascararTexto(texto);
      expect(resultado.tipos, texto).toEqual(['telefone']);
      expect(resultado.texto, texto).not.toMatch(/\d{4}/);
      expect(() => assertSemPii(resultado.texto), texto).not.toThrow();
    }
  });

  it('mascara os dois numeros colados por hifen ou ponto, e o guardrail aceita a saida', () => {
    const casos = [
      ['fones 51998765432-51988887777 pra retorno', 'fones [TELEFONE_1]-[TELEFONE_2] pra retorno'],
      ['contato 52998224725-51998765432 obrigado', 'contato [CPF_1]-[TELEFONE_1] obrigado'],
      ['liga (51) 3333-4444.51998765432 hoje', 'liga [TELEFONE_1].[TELEFONE_2] hoje'],
    ];
    for (const [entrada, saida] of casos) {
      const { texto } = mascararTexto(entrada);
      expect(texto).toBe(saida);
      expect(() => assertSemPii(texto)).not.toThrow();
      expect(mascararTexto(texto).texto).toBe(texto);
    }
  });

  it('mascara a lista em que so o primeiro numero tem DDD, e o numero com ramal', () => {
    expect(mascararTexto('tel (51) 99876-5432/98888-7777').texto).toBe('tel [TELEFONE_1]/[TELEFONE_2]');
    expect(mascararTexto('ligar 51 99876-5432/98888-7777').texto).toBe('ligar [TELEFONE_1]/[TELEFONE_2]');
    expect(mascararTexto('fone (51) 3333-4444/4445').texto).toBe('fone [TELEFONE_1]/4445');
    expect(detectarPii('nota 11 3456-7890/2026 sem xml')).toEqual([]);
  });

  it('mascara todos os numeros da lista com barra, com ou sem DDD', () => {
    for (const [texto, esperado] of [
      ['cel 99876-5432/98888-7777', 'cel [TELEFONE_1]/[TELEFONE_2]'],
      ['tel.98888-7777/98888-6666', 'tel.[TELEFONE_1]/[TELEFONE_2]'],
      ['tel (51) 3333-4444/3333-5555/3333-6666', 'tel [TELEFONE_1]/[TELEFONE_2]/[TELEFONE_3]'],
      ['contatos 3333-4444/3333-5555', 'contatos [TELEFONE_1]/[TELEFONE_2]'],
      ['51998765432/98888-7777/51988886666', '[TELEFONE_1]/[TELEFONE_2]/[TELEFONE_3]'],
      ['cel 99876-5432/whats', 'cel [TELEFONE_1]/whats'],
      ['recado da Ana Lima, 3333-4444', 'recado da [NOME_1], [TELEFONE_1]'],
    ]) {
      expect(mascararTexto(texto).texto, texto).toBe(esperado);
      expect(() => assertSemPii(esperado), texto).not.toThrow();
    }
  });

  it('barra, prefixo de codigo e colchete do usuario nao viram telefone', () => {
    for (const texto of [
      'romaneios 3333-4444/3333-5555 sem baixa',
      'periodo 2025-2026/2026-2027',
      'valor de 1.234,56/2.345,67',
      'codigo sku-91234-5678/91234-5679',
      'tela /pedidos/11987654321 trava',
      'ticket INC-11987654321 e OS.11987654321',
      'item [LOTE],3333-4444 duplicado',
    ]) {
      expect(detectarPii(texto), texto).toEqual([]);
    }
  });

  it('mascara por inteiro o numero colado ao email, com e sem acento', () => {
    const numeros = [
      '123 456 789 09',
      '123.456.789-09',
      '12345678909',
      '529 982 247/25',
      '(51) 99876-5432',
      '51998765432',
    ];
    for (const numero of numeros) {
      for (const separador of ['-', '.', '/', '_', '']) {
        for (const email of ['joão@exemplo.com', 'joao@exemplo.com', 'joao arroba exemplo ponto com']) {
          const texto = `cadastro ${numero}${separador}${email} nao abre`;
          const saida = mascararTexto(texto).texto;
          expect(saida.replace(/\[[A-Z]+_\d+\]/g, ''), texto).toMatch(/^cadastro [-./_]?\/? nao abre$/);
          expect(mascararTexto(saida).texto, texto).toBe(saida);
          expect(() => assertSemPii(saida), texto).not.toThrow();
        }
      }
    }
    expect(mascararTexto('123 456 789 09-joão@exemplo.com').texto).toBe('[CPF_1]-[EMAIL_1]');
    expect(mascararTexto('(51) 99876-5432-joao@exemplo.com').texto).toBe('[TELEFONE_1]-[EMAIL_1]');
  });

  it('email colado a outro email ou a nome nao deixa parte de nenhum no texto', () => {
    for (const [texto, esperado] of [
      ['ana@exemplo.comjoao@exemplo.com', '[EMAIL_1]'],
      ['ana@exemplo.com.joão@exemplo.com', '[EMAIL_1]'],
      ['ana@exemplo.com-jose arroba exemplo ponto com', '[EMAIL_1]'],
      ['ana@exemplo.com.Thiago Lima', '[EMAIL_1] [NOME_1]'],
      ['ana@exemplo.com.Thiago Lima jose arroba exemplo ponto com', '[EMAIL_1] [NOME_1] [EMAIL_2]'],
      ['Contato joao@exemplo.com', 'Contato [EMAIL_1]'],
      ['ana@exemplo.com,joao@exemplo.com', '[EMAIL_1],[EMAIL_2]'],
    ]) {
      expect(mascararTexto(texto).texto, texto).toBe(esperado);
    }
  });

  it('dados repetidos ate o limite da API nao travam a busca', () => {
    // Uma passada inteira por telefone levava mais de 4 segundos. Hoje sao poucos milissegundos: o limite tem
    // folga para maquina lenta e ainda reprova a volta do problema.
    for (const parte of [
      '51998765432-',
      '51998765432.',
      '51998765432/',
      '51998765432-51988887777.(51) 3333-4444/98888-7777,',
      'ana@exemplo.com-',
      'ana@exemplo.com_',
      '529.982.247-25-',
      '123 456 789 09-joão@exemplo.com ',
      '51998765432-ana@exemplo.com/529.982.247-25.',
      '3333-4444 / ',
      'a',
    ]) {
      const texto = parte.repeat(Math.floor(4000 / parte.length));
      const inicio = performance.now();
      const saida = mascararTexto(texto).texto;
      expect(performance.now() - inicio, parte).toBeLessThan(500);
      if (parte !== '3333-4444 / ') expect(saida, parte).not.toMatch(/\d{4}|@/);
    }
  });

  it('nome de uma letra so nao quebra a repeticao da busca', () => {
    expect(mascararTexto('me chamo J e o portal caiu').texto).toBe('me chamo [NOME_1] e o portal caiu');
  });

  it('pontuacao colada a outro numero continua nao sendo telefone', () => {
    for (const texto of [
      'protocolo 2026/51998765432 em aberto',
      'fatura de 1.234.567,89 em aberto',
      'processo 0001234-51.2024.8.21.0001 sem andamento',
      'nota 3333-4444/2026 sem xml',
      'lote 3.51998765432 parado',
      'codigo sku-91234-5678 sem estoque',
      'versao 2.51.99876-5432 do app',
    ]) {
      expect(detectarPii(texto), texto).toEqual([]);
    }
  });

  it('mascara por inteiro o email com acento antes do arroba', () => {
    for (const texto of ['meu email e joão.silva@exemplo.com', 'escreve para conceição@exemplo.com.br']) {
      const resultado = mascararTexto(texto);
      expect(resultado.tipos, texto).toEqual(['email']);
      expect(resultado.texto, texto).toMatch(/ \[EMAIL_1\]$/);
    }
  });

  it('mascara email com espaco em volta do arroba ou escrito por extenso', () => {
    expect(mascararTexto('email joana.prado @ exemplo.com').texto).toBe('email [EMAIL_1]');
    expect(mascararTexto('meu email e joana.prado arroba exemplo.com').texto).toBe('meu email e [EMAIL_1]');
  });

  it('acha nome fora da lista por assinatura, rotulo e inicial maiuscula', () => {
    expect(mascararTexto('Att, Thiago Lima').texto).toBe('Att, [NOME_1]');
    expect(mascararTexto('o pedido nao saiu.\nAtenciosamente,\nWellington Nascimento').texto).toContain('[NOME_1]');
    expect(mascararTexto('o Uelinton Nascimento do financeiro nao consegue logar').texto).toBe(
      'o [NOME_1] do financeiro nao consegue logar',
    );
    expect(mascararTexto('dona Marlene nao recebeu a nota fiscal').texto).toBe(
      'dona [NOME_1] nao recebeu a nota fiscal',
    );
    expect(mascararTexto('a Kelly do rh pediu acesso').texto).toBe('a [NOME_1] do rh pediu acesso');
    expect(mascararTexto('cadastro da fernanda costa esta duplicado').texto).toBe(
      'cadastro da [NOME_1] esta duplicado',
    );
    expect(mascararTexto('CLIENTE MARIA APARECIDA DA SILVA RECLAMOU').texto).toBe('CLIENTE [NOME_1] RECLAMOU');
  });

  it('preserva lugar, papel e palavra comum que parecem nome', () => {
    for (const texto of [
      'a loja de São Paulo esta sem sistema',
      'filial de São José dos Campos sem vpn',
      'a carga saiu do porto de Santos ontem',
      'sou o responsavel pela loja e o caixa travou',
      'Bom dia. Nota Fiscal nao emite no Portal Novo',
      'o cliente cobrando a entrega de leite e a rocha da obra',
      'obrigado desde ja, fico no aguardo',
    ]) {
      expect(mascararTexto(texto).texto, texto).toBe(texto);
    }
  });

  it('continua sem achar nome em minuscula, fora da lista e sem frase de apresentacao', () => {
    // Limite conhecido de um detector sem NER. O teste existe para o README nao prometer mais do que isto.
    expect(detectarPii('quem abriu foi o estagiario novo, o kevin')).toEqual([]);
  });
});

describe('conjunto adversarial de PII', () => {
  const casos = lerCasosPii();
  const resumo = avaliarMascaramento(casos);

  it('mantem o recall e a preservacao publicados no README', () => {
    expect(resumo.recall.cpf.recall).toBe(1);
    expect(resumo.recall.email.recall).toBe(1);
    expect(resumo.recall.telefone.recall).toBe(1);
    expect(resumo.recall.nome.recall).toBeGreaterThanOrEqual(0.95);
    expect(resumo.preservacao.taxa).toBe(1);
    expect(resumo.vazamentos.map((item) => item.id)).toEqual(['pii-051']);
  });

  it('o resultado versionado e o que o codigo produz', () => {
    const versionado = JSON.parse(readFileSync('eval/resultados/pii.json', 'utf8'));
    expect(versionado).toEqual(resumo);
  });

  it('mascarar duas vezes nao muda o texto e nada mascarado dispara o guardrail', () => {
    for (const texto of [...casos.map((caso) => caso.texto), ...lerDataset().map((item) => item.texto)]) {
      const umaVez = mascararTexto(texto).texto;
      expect(mascararTexto(umaVez).texto, texto).toBe(umaVez);
      expect(() => assertSemPii(umaVez), texto).not.toThrow();
    }
  });

  it('o criterio de vazamento conta mascaramento pela metade', () => {
    expect(vazou('cpf', '529 982 247 25', 'cpf [CPF_1] 247 25')).toBe(true);
    expect(vazou('telefone', '51 99876.5432', 'tel [TELEFONE_1]')).toBe(false);
    expect(vazou('nome', 'Pedro Henrique de Souza', '[NOME_1] henrique de [NOME_2]')).toBe(true);
    expect(vazou('nome', 'Ana de Souza', 'chamado de [NOME_1]')).toBe(false);
    expect(vazou('email', 'joana.prado @ exemplo.com', 'email joana.prado @ exemplo.com')).toBe(true);
  });
});

describe('casos novos de PII, escritos sem ajustar o detector', () => {
  const casos = lerCasosPii('dataset/pii-novos.jsonl');
  const resumo = avaliarMascaramento(casos);

  it('tem ids proprios e o resultado versionado e o que o codigo produz', () => {
    const regressao = new Set(lerCasosPii().map((caso) => caso.id));
    expect(new Set(casos.map((caso) => caso.id)).size).toBe(casos.length);
    expect(casos.filter((caso) => regressao.has(caso.id))).toEqual([]);
    expect(JSON.parse(readFileSync('eval/resultados/pii-novos.json', 'utf8'))).toEqual(resumo);
  });

  it('o que vaza e nome fora de padrao, e nenhum trecho legitimo e apagado', () => {
    expect(resumo.vazamentos.every((item) => item.tipo === 'nome')).toBe(true);
    expect(resumo.apagados).toEqual([]);
  });

  it('mascarar duas vezes nao muda o texto e nada mascarado dispara o guardrail', () => {
    for (const caso of casos) {
      const umaVez = mascararTexto(caso.texto).texto;
      expect(mascararTexto(umaVez).texto, caso.id).toBe(umaVez);
      expect(() => assertSemPii(umaVez), caso.id).not.toThrow();
    }
  });
});
