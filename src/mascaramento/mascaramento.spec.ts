import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { comDigitoErrado, cpfValidoDe, formatar } from '../../test/documentos';
import { avaliarMascaramento, lerCasosPii, vazou } from '../avaliacao/pii';
import { lerDataset } from '../dataset/ler';
import { cnpjValido, luhnValido } from './documentos';
import { assertSemPii, BloqueioPii, cpfValido, detectarPii, mascararTexto } from './mascaramento';

describe('mascaramento de dados pessoais', () => {
  it('valida o digito do CPF', () => {
    const cpf = cpfValidoDe('000000123');
    expect(cpfValido(cpf)).toBe(true);
    expect(cpfValido(comDigitoErrado(cpf))).toBe(false);
    expect(cpfValido('11111111142')).toBe(false);
    expect(cpfValido('11111111111')).toBe(false);
    expect(cpfValido('123')).toBe(false);
  });

  it('mascara CPF, email, telefone e nome antes de sobrar algum padrao conhecido', () => {
    const original =
      'aqui e o Joao Silva, cpf 111.111.111-42 e tambem 11111111142, email ana.silva@example.com, fone (11) 90000-0001 e +55 21 90000-0003.';
    const resultado = mascararTexto(original);

    expect(resultado.tipos).toEqual(['cpf', 'email', 'telefone', 'nome']);
    expect(resultado.texto).not.toMatch(/111/);
    expect(resultado.texto).not.toMatch(/silva@/i);
    expect(resultado.texto).not.toMatch(/90000/);
    expect(resultado.texto).not.toMatch(/joao/i);
    expect(resultado.texto).toContain('[CPF_1]');
    expect(resultado.texto).toContain('[EMAIL_1]');
    expect(resultado.texto).toContain('[TELEFONE_1]');
    expect(resultado.texto).toContain('[NOME_1]');
    expect(() => assertSemPii(resultado.texto)).not.toThrow();
  });

  it('repete o mesmo token para o mesmo CPF', () => {
    const resultado = mascararTexto('cpf 111.111.111-42 de novo 11111111142');
    expect(resultado.texto.match(/\[CPF_1\]/g)).toHaveLength(2);
    expect(resultado.texto).not.toContain('[CPF_2]');
  });

  it('mascara celular sem pontuacao e preserva numero que nao e CPF nem telefone', () => {
    expect(mascararTexto('me liga 11900000001 por favor').texto).toContain('[TELEFONE_1]');
    const pedido = 'o pedido interno e 1234567890123, sem pressa';
    expect(mascararTexto(pedido).texto).toBe(pedido);
  });

  it('mascara CPF formatado mesmo com digito invalido e ignora 11 digitos depois de protocolo', () => {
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
    const resultado = mascararTexto('me chama no (11) 90000-0001 quando puder');
    expect(resultado.tipos).toContain('telefone');
    expect(resultado.tipos).not.toContain('nome');
    expect(resultado.texto).toContain('[TELEFONE_1]');
  });

  it('e idempotente e o guardrail barra texto cru', () => {
    const umaVez = mascararTexto('senha da camila ferreira, email c.ferreira@example.com');
    const duasVezes = mascararTexto(umaVez.texto);
    expect(duasVezes.texto).toBe(umaVez.texto);
    expect(() => assertSemPii('cpf 111.111.111-42')).toThrow(BloqueioPii);
    expect(detectarPii('atraso de dois dias na entrega')).toEqual([]);
  });

  it('mascara CPF com hifen, travessao ou espaco em volta em qualquer separador', () => {
    for (const cpf of ['111-111-111-42', '111 111 111 - 42', '111.111.111 – 42', '111/111/111/42', '111-111.111 42']) {
      expect(mascararTexto(`o documento dele e ${cpf} mesmo`).texto).toBe('o documento dele e [CPF_1] mesmo');
    }
  });

  it('nao confunde protocolo ou codigo com CPF quando o digito verificador nao fecha', () => {
    for (const codigo of ['111-111-111-43', '444-444-444-08', '2026-111-111-111']) {
      expect(mascararTexto(`protocolo ${codigo} aberto`).texto).toBe(`protocolo ${codigo} aberto`);
    }
  });

  it('mascara email com arroba por extenso entre parenteses ou colchetes', () => {
    for (const email of [
      'joao.silva(arroba)example.com',
      'joao.silva [at] empresa.example',
      'joao (arroba) example ponto com',
    ]) {
      expect(mascararTexto(`responder para ${email}`).texto).toBe('responder para [EMAIL_1]');
    }
  });

  it('mascara CPF escrito com espacos, barra ou sem validar o digito quando vem rotulado', () => {
    for (const texto of [
      'segue o cpf: 222 222 222 05',
      'o documento e 222222222-05',
      'cpf 222.222.222/05',
      'o cpf dele e 55555555520',
    ]) {
      const resultado = mascararTexto(texto);
      expect(resultado.tipos, texto).toEqual(['cpf']);
      expect(resultado.texto, texto).not.toMatch(/\d{3}/);
    }
  });

  it('mascara telefone com espaco, ponto, fixo, sem DDD e com +55 colado', () => {
    for (const texto of [
      'telefone 11 90000 0001',
      'contato 51 90000.0002',
      'fixo (51) 3000-0001',
      'meu celular e 90000-0001',
      'telefone: 3000-0001',
      'numero +5521900000003',
      'fone (011) 90000-0001',
    ]) {
      const resultado = mascararTexto(texto);
      expect(resultado.tipos, texto).toEqual(['telefone']);
      expect(resultado.texto, texto).not.toMatch(/\d{4}/);
    }
  });

  it('nao confunde codigo de pedido, valor ou data com dado pessoal', () => {
    for (const texto of [
      'pedido 1130000004 nao aparece no rastreio',
      'o boleto de 1.234,56 venceu dia 10/12/2026',
      'o romaneio 4455 6677 nao fecha',
      'sku 7891000100103 sem estoque',
      'nota 3000-0001 sem xml',
    ]) {
      expect(detectarPii(texto), texto).toEqual([]);
    }
  });

  it('mascara telefone colado a ponto, barra ou virgula e em lista sem espaco', () => {
    for (const texto of [
      'retornar no tel.51900000002',
      'me chama no wa.me/5551900000002',
      'fones (51) 90000-0002/(51) 90000-0001',
      'telefones 51900000002/51900000001',
      'contatos: 51900000002,51900000001;51900000003',
      'ligar no cel.90000-0001',
      'recado no tel.3000-0001',
      'fixo (51) 3000-0001/RS',
    ]) {
      const resultado = mascararTexto(texto);
      expect(resultado.tipos, texto).toEqual(['telefone']);
      expect(resultado.texto, texto).not.toMatch(/\d{4}/);
      expect(() => assertSemPii(resultado.texto), texto).not.toThrow();
    }
  });

  it('mascara os dois numeros colados por hifen ou ponto, e o guardrail aceita a saida', () => {
    const casos = [
      ['fones 51900000002-51900000001 pra retorno', 'fones [TELEFONE_1]-[TELEFONE_2] pra retorno'],
      ['contato 22222222205-51900000002 obrigado', 'contato [CPF_1]-[TELEFONE_1] obrigado'],
      ['liga (51) 3000-0001.51900000002 hoje', 'liga [TELEFONE_1].[TELEFONE_2] hoje'],
    ];
    for (const [entrada, saida] of casos) {
      const { texto } = mascararTexto(entrada);
      expect(texto).toBe(saida);
      expect(() => assertSemPii(texto)).not.toThrow();
      expect(mascararTexto(texto).texto).toBe(texto);
    }
  });

  it('mascara a lista em que so o primeiro numero tem DDD, e o numero com ramal', () => {
    expect(mascararTexto('tel (51) 90000-0002/90000-0001').texto).toBe('tel [TELEFONE_1]/[TELEFONE_2]');
    expect(mascararTexto('ligar 51 90000-0002/90000-0001').texto).toBe('ligar [TELEFONE_1]/[TELEFONE_2]');
    expect(mascararTexto('fone (51) 3000-0001/4445').texto).toBe('fone [TELEFONE_1]/4445');
    expect(detectarPii('nota 11 3000-0004/2026 sem xml')).toEqual([]);
  });

  it('mascara todos os numeros da lista com barra, com ou sem DDD', () => {
    for (const [texto, esperado] of [
      ['cel 90000-0002/90000-0001', 'cel [TELEFONE_1]/[TELEFONE_2]'],
      ['tel.90000-0001/90000-0004', 'tel.[TELEFONE_1]/[TELEFONE_2]'],
      ['tel (51) 3000-0001/3000-0002/3000-0003', 'tel [TELEFONE_1]/[TELEFONE_2]/[TELEFONE_3]'],
      ['contatos 3000-0001/3000-0002', 'contatos [TELEFONE_1]/[TELEFONE_2]'],
      ['51900000002/90000-0001/51900000004', '[TELEFONE_1]/[TELEFONE_2]/[TELEFONE_3]'],
      ['cel 90000-0002/whats', 'cel [TELEFONE_1]/whats'],
      ['recado da Ana Lima, 3000-0001', 'recado da [NOME_1], [TELEFONE_1]'],
    ]) {
      expect(mascararTexto(texto).texto, texto).toBe(esperado);
      expect(() => assertSemPii(esperado), texto).not.toThrow();
    }
  });

  it('barra, prefixo de codigo e colchete do usuario nao viram telefone', () => {
    for (const texto of [
      'romaneios 3000-0001/3000-0002 sem baixa',
      'periodo 2025-2026/2026-2027',
      'valor de 1.234,56/2.345,67',
      'codigo sku-90000-0005/90000-0006',
      'tela /pedidos/11900000007 trava',
      'ticket INC-11900000007 e OS.11900000007',
      'item [LOTE],3000-0001 duplicado',
    ]) {
      expect(detectarPii(texto), texto).toEqual([]);
    }
  });

  it('mascara por inteiro o numero colado ao email, com e sem acento', () => {
    const numeros = [
      '444 444 444 07',
      '444.444.444-07',
      '44444444407',
      '222 222 222/05',
      '(51) 90000-0002',
      '51900000002',
    ];
    for (const numero of numeros) {
      for (const separador of ['-', '.', '/', '_', '']) {
        for (const email of ['joão@example.com', 'joao@example.com', 'joao arroba example ponto com']) {
          const texto = `cadastro ${numero}${separador}${email} nao abre`;
          const saida = mascararTexto(texto).texto;
          expect(saida.replace(/\[[A-Z]+_\d+\]/g, ''), texto).toMatch(/^cadastro [-./_]?\/? nao abre$/);
          expect(mascararTexto(saida).texto, texto).toBe(saida);
          expect(() => assertSemPii(saida), texto).not.toThrow();
        }
      }
    }
    expect(mascararTexto('444 444 444 07-joão@example.com').texto).toBe('[CPF_1]-[EMAIL_1]');
    expect(mascararTexto('(51) 90000-0002-joao@example.com').texto).toBe('[TELEFONE_1]-[EMAIL_1]');
  });

  it('email colado a outro email ou a nome nao deixa parte de nenhum no texto', () => {
    for (const [texto, esperado] of [
      ['ana@example.comjoao@example.com', '[EMAIL_1]'],
      ['ana@example.com.joão@example.com', '[EMAIL_1]'],
      ['ana@example.com-jose arroba example ponto com', '[EMAIL_1]'],
      ['ana@example.com.Thiago Lima', '[EMAIL_1] [NOME_1]'],
      ['ana@example.com.Thiago Lima jose arroba example ponto com', '[EMAIL_1] [NOME_1] [EMAIL_2]'],
      ['Contato joao@example.com', 'Contato [EMAIL_1]'],
      ['ana@example.com,joao@example.com', '[EMAIL_1],[EMAIL_2]'],
    ]) {
      expect(mascararTexto(texto).texto, texto).toBe(esperado);
    }
  });

  it('dados repetidos ate o limite da API nao travam a busca', () => {
    // Uma passada inteira por telefone levava mais de 4 segundos. Hoje sao poucos milissegundos: o limite tem
    // folga para maquina lenta e ainda reprova a volta do problema.
    for (const parte of [
      '51900000002-',
      '51900000002.',
      '51900000002/',
      '51900000002-51900000001.(51) 3000-0001/90000-0001,',
      'ana@example.com-',
      'ana@example.com_',
      '222.222.222-05-',
      '444 444 444 07-joão@example.com ',
      '51900000002-ana@example.com/222.222.222-05.',
      '3000-0001 / ',
      'a',
      'cpf 1 ',
      'cpf um ',
      '111 111 111 42 ',
      'pedido 11111111142 ',
      'placa ZZZ-0000, ',
      '00000-000, ',
      'a ponto ',
      'aarroba',
      '5555 5555 5555 5555 13/99 999 ',
      'cartao 5555 5555 5555 5555, ',
      'rg 77.777.777-7 ',
      'rg   ',
      '99.999.999/9998-00 ',
    ]) {
      const texto = parte.repeat(Math.floor(4000 / parte.length));
      const inicio = performance.now();
      const saida = mascararTexto(texto).texto;
      expect(performance.now() - inicio, parte).toBeLessThan(500);
      if (!/^(?:3000-0001|cpf 1|pedido)/.test(parte)) expect(saida, parte).not.toMatch(/\d{4}|@/);
    }
  });

  it('nome de uma letra so nao quebra a repeticao da busca', () => {
    expect(mascararTexto('me chamo J e o portal caiu').texto).toBe('me chamo [NOME_1] e o portal caiu');
  });

  it('pontuacao colada a outro numero continua nao sendo telefone', () => {
    for (const texto of [
      'protocolo 2026/51900000002 em aberto',
      'fatura de 1.234.567,89 em aberto',
      'processo 0001234-51.2024.8.21.0001 sem andamento',
      'nota 3000-0001/2026 sem xml',
      'lote 3.51900000002 parado',
      'codigo sku-90000-0005 sem estoque',
      'versao 2.51.90000-0002 do app',
    ]) {
      expect(detectarPii(texto), texto).toEqual([]);
    }
  });

  it('mascara por inteiro o email com acento antes do arroba', () => {
    for (const texto of ['meu email e joão.silva@example.com', 'escreve para conceição@loja.example']) {
      const resultado = mascararTexto(texto);
      expect(resultado.tipos, texto).toEqual(['email']);
      expect(resultado.texto, texto).toMatch(/ \[EMAIL_1\]$/);
    }
  });

  it('mascara email com espaco em volta do arroba ou escrito por extenso', () => {
    expect(mascararTexto('email joana.prado @ example.com').texto).toBe('email [EMAIL_1]');
    expect(mascararTexto('meu email e joana.prado arroba example.com').texto).toBe('meu email e [EMAIL_1]');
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

describe('formatos de CPF, valido ou digitado errado', () => {
  // Cobre toda faixa de regiao fiscal e nao grava numero nenhum: os validos sao montados aqui.
  const bases = Array.from({ length: 200 }, (_, i) => String((i * 7_654_321 + 1_234) % 1_000_000_000).padStart(9, '0'));
  const escritas = [
    '###.###.###-##',
    '### ### ### ##',
    '###-###-###-##',
    '###/###/###/##',
    '###.###.### ##',
    '#########-##',
  ];

  it('mascara com rotulo e sem rotulo, com o digito certo e com o digito errado', () => {
    for (const base of bases) {
      const certo = cpfValidoDe(base);
      for (const cpf of [certo, comDigitoErrado(certo)]) {
        for (const formato of escritas) {
          const escrito = formatar(cpf, formato);
          expect(mascararTexto(`cpf ${escrito} travado`).texto).toBe('cpf [CPF_1] travado');
          expect(mascararTexto(`o cadastro ${escrito} nao abre`).texto).toBe('o cadastro [CPF_1] nao abre');
        }
        expect(mascararTexto(`meu cpf e ${cpf}`).texto).toBe('meu cpf e [CPF_1]');
      }
    }
  });

  it('so digitos e sem rotulo: o valido sempre sai, e o errado sai como CPF ou celular, menos com cara de data', () => {
    for (const base of bases) {
      const certo = cpfValidoDe(base);
      expect(mascararTexto(`o titular ${certo} ligou`).texto).toBe('o titular [CPF_1] ligou');
      const errado = comDigitoErrado(certo);
      if (/^(?:19|20|0[3589]00)/.test(errado)) continue;
      expect(mascararTexto(`o titular ${errado} ligou`).texto).toMatch(/^o titular \[(?:CPF|TELEFONE)_1\] ligou$/);
    }
  });

  it('mascara CPF em agrupamento solto, com digito faltando ou sobrando e ditado em parte por extenso', () => {
    for (const cpf of [
      '1 1 1 1 1 1 1 1 1 4 2',
      '111  111  111  42',
      '11111 111 142',
      '111.111.111',
      '111.111.111-4',
      '111.111.111-421',
      '111 ponto 111 ponto 111 traço 42',
      '111111111 digito 42',
      'um um um 111 111 42',
      '111 111 111 quarenta e dois',
      'cento e onze 111 111 42',
      'três três três três três três três três três um quatro',
    ]) {
      expect(mascararTexto(`cpf ${cpf}, pode conferir`).texto, cpf).toBe('cpf [CPF_1], pode conferir');
    }
  });

  it('numero de codigo, valor, data, IP e frase com a palavra cpf continuam no texto', () => {
    for (const texto of [
      'pedidos 11111111142, 22222222205 e 33333333314',
      'nota fiscal eletronica 111 111 111 42',
      'o numero do pedido: 11111111142',
      'o servidor 192.168.100.10 nao responde',
      'saldo de R$ 111.111.111 42 vezes',
      'cadastro 20260115123 duplicado',
      'o sac 08001234567 nao atende',
      'cpf nao bate desde 10/12/2026 10h',
      'cpf invalido no pedido 111111111',
      'cpf de um cliente, 2 notas e 3 boletos',
      'cpf com 11 digitos',
    ]) {
      expect(detectarPii(texto), texto).toEqual([]);
    }
  });
});

describe('telefone, email, placa, CEP e chave Pix em formatos menos comuns', () => {
  it('telefone com DDI, sem DDD, so com digitos depois do rotulo ou com DDD errado', () => {
    for (const [texto, esperado] of [
      ['ligar +55(51)90000-0002', 'ligar [TELEFONE_1]'],
      ['ligar +1 202 555 0100', 'ligar [TELEFONE_1]'],
      ['meu zap 900000002', 'meu zap [TELEFONE_1]'],
      ['fone 30000001', 'fone [TELEFONE_1]'],
      ['tel 5130000001', 'tel [TELEFONE_1]'],
      ['ligar (20) 3000-0001', 'ligar [TELEFONE_1]'],
    ]) {
      expect(mascararTexto(texto).texto).toBe(esperado);
    }
    for (const texto of ['fone do pedido 30000001', 'hotel 3000-0001', 'contato 20261204', 'liga 5130000001']) {
      expect(detectarPii(texto), texto).toEqual([]);
    }
  });

  it('email ditado, com arroba entre parenteses, sem o fim do dominio ou de provedor conhecido', () => {
    const brasileiro = ['joana@loja', 'com', 'br'].join('.');
    for (const email of [
      brasileiro,
      'joana(@)example.com',
      'joana@example',
      'joana arroba gmail',
      'joanaarrobaexample.com',
      'joana ponto prado arroba example ponto com',
      'joana underline prado arroba example.com',
      'joana [at] example [dot] com',
      'joana at example dot com',
    ]) {
      expect(mascararTexto(`responder ${email} hoje`).texto, email).toBe('responder [EMAIL_1] hoje');
    }
    for (const texto of ['comprei 15 arroba de boi', 'valeu @loja', '3 cx @ 10,00', 'bati o ponto as 8']) {
      expect(detectarPii(texto), texto).toEqual([]);
    }
  });

  it('placa Mercosul solta, placa antiga e minuscula so com rotulo', () => {
    for (const placa of ['ZZZ0Z00', 'ZZZ-0Z00', 'zzz0z00', 'ZZZ-0000', 'zzz0000']) {
      expect(mascararTexto(`a placa ${placa} nao baixa`).texto, placa).toBe('a placa [PLACA_1] nao baixa');
    }
    expect(mascararTexto('ZZZ0Z00 parado na doca').texto).toBe('[PLACA_1] parado na doca');
    expect(mascararTexto('caminhoes ZZZ-0000, ZZZ-0001 e ZZZ-0002').texto).toBe(
      'caminhoes [PLACA_1], [PLACA_2] e [PLACA_3]',
    );
    for (const texto of ['erro ZZZ-0000', 'sku ZZZ0Z00', 'moto do pedido PED-1234', 'caminhao ano 2024']) {
      expect(detectarPii(texto), texto).toEqual([]);
    }
  });

  it('CEP com o numero da casa, e chave Pix aleatoria so depois de "pix" ou "chave"', () => {
    for (const [texto, esperado] of [
      ['cep 00000-000, 120', 'cep [CEP_1]'],
      ['moro no 00000-000 numero 120 apto 3', 'moro no [CEP_1]'],
      ['cep 00000000 errado', 'cep [CEP_1] errado'],
      ['chave pix 00000000-0000-4000-8000-000000000000', 'chave pix [PIX_1]'],
      ['minha chave aleatoria: 00000000000040008000000000000000', 'minha chave aleatoria: [PIX_1]'],
    ]) {
      expect(mascararTexto(texto).texto).toBe(esperado);
    }
    for (const texto of [
      'produto 12345-678',
      'cep nao encontrado para 3 clientes',
      'pix nao caiu, trace 00000000-0000-4000-8000-000000000000',
      'req 00000000-0000-4000-8000-000000000000',
    ]) {
      expect(detectarPii(texto), texto).toEqual([]);
    }
  });
});

describe('cartao, RG e CNPJ', () => {
  const comLuhn = (base: string) =>
    [...'0123456789'].map((final) => base + final).find((numero) => luhnValido(numero)) as string;

  it('cartao entra com o Luhn certo ou errado, agrupado ou corrido, com e sem rotulo', () => {
    for (const base of ['555566667777888', '444455556666777', '222233334444555', '666677778888999']) {
      const certo = comLuhn(base);
      const errado = `${base}${(Number(certo[15]) + 1) % 10}`;
      expect(luhnValido(errado)).toBe(false);
      for (const numero of [certo, errado]) {
        for (const formato of [
          '################',
          '#### #### #### ####',
          '####-####-####-####',
          '####.####.####.####',
        ]) {
          const escrito = formatar(numero, formato);
          expect(mascararTexto(`cartao ${escrito} recusado`).texto).toBe('cartao [CARTAO_1] recusado');
          expect(mascararTexto(`cobraram no ${escrito} ontem`).texto).toBe('cobraram no [CARTAO_1] ontem');
        }
      }
      expect(mascararTexto(`rastreio ${errado} parado`).texto).toBe(`rastreio ${errado} parado`);
    }
  });

  it('validade e codigo de seguranca ao lado saem junto, e o mesmo cartao repete o marcador', () => {
    for (const texto of [
      '5555 5555 5555 5555 val 13/99 cvv 000',
      '5555 5555 5555 5555 | 13/99 | 999',
      '5555555555555555, validade 13/2099, codigo de seguranca 999',
      '5555555555555555 cvc: 000 e exp 13/99',
    ]) {
      expect(mascararTexto(`cartao ${texto}`).texto, texto).toBe('cartao [CARTAO_1]');
    }
    expect(mascararTexto('cartao 5555555555555555 13/99 e de novo 5555 5555 5555 5555').texto).toBe(
      'cartao [CARTAO_1] e de novo [CARTAO_1]',
    );
    expect(mascararTexto('o cvv 000 nao passa').texto).toBe('o [CARTAO_1] nao passa');
    expect(mascararTexto('5555 5555 5555 5555 10/12/2026').texto).toBe('[CARTAO_1] 10/12/2026');
  });

  it('cartao de 19 digitos sai inteiro, e a divisao de 6 e 10 ou 13 digitos so depois de rotulo', () => {
    for (const [texto, esperado] of [
      ['cartao 6666 6666 6666 6666 666 recusado', 'cartao [CARTAO_1] recusado'],
      ['cartao 6666-6666-6666-6666-666 recusado', 'cartao [CARTAO_1] recusado'],
      ['cobraram no 6666.6666.6666.6666.666, estorna', 'cobraram no [CARTAO_1], estorna'],
      ['6666 6666 6666 6666 666 val 13/99 cvv 000', '[CARTAO_1]'],
      ['cartao 6666666666666666666 recusado', 'cartao [CARTAO_1] recusado'],
      ['cartao 555555 5555555555 recusado', 'cartao [CARTAO_1] recusado'],
      ['visa 555555-5555555555, val 13/99', 'visa [CARTAO_1]'],
      ['cartao 666666 6666666666666 recusado', 'cartao [CARTAO_1] recusado'],
      // O numero depois do cartao e valor ou quantidade, nao o fim dele.
      ['cartao 5555 5555 5555 5555 150 reais', 'cartao [CARTAO_1] 150 reais'],
      ['cartao 5555 5555 5555 5555 150,00', 'cartao [CARTAO_1] 150,00'],
      ['cartao 5555 5555 5555 5555 120 caixas', 'cartao [CARTAO_1] 120 caixas'],
    ]) {
      expect(mascararTexto(texto).texto, texto).toBe(esperado);
    }
    for (const texto of [
      'lote 555555 5555555555 sem baixa',
      'o coletor leu 555555 5555555555',
      'cartao recusado no pedido 555555 5555555555',
      'rastreio 6666 6666 6666 6666 666 parado',
      'grade 2000 3000 4000 5000 600',
    ]) {
      expect(detectarPii(texto), texto).toEqual([]);
    }
  });

  it('boleto, NF-e, codigo de barras, IMEI, data com hora e serie de medidas nao sao cartao nem CNPJ', () => {
    for (const texto of [
      '23793.38128 60000.000003 00000.000400 1 84340000010000',
      '836200000005 667800481000 180975657313 001589636081',
      'chave 4326 1299 9999 9999 9999 5500 1000 0000 0110 0000 0001',
      'imei 356666666666666',
      'ean 7891000100103 e gtin 17891000100103',
      'log 20261204101112',
      'anos 2022 2023 2024 2025',
      'grade 2000 3000 4000 5000',
      'cartao final 5555',
      'cartao recusado no pedido 5555666677778',
      'codigo de seguranca nao chega',
      'validade 13/99 do lote',
    ]) {
      expect(detectarPii(texto), texto).toEqual([]);
    }
  });

  it('RG pontuado entra sozinho; nos outros formatos, so depois de "rg" ou "identidade"', () => {
    for (const rg of ['7777777', '77.777.777', '7.777.777-7', '777777777-x', 'MG-7.777.777', '7777777777']) {
      expect(mascararTexto(`rg ${rg} ilegivel`).texto, rg).toBe('rg [RG_1] ilegivel');
    }
    expect(mascararTexto('o 77.777.777-7 nao entra').texto).toBe('o [RG_1] nao entra');
    for (const texto of [
      'o 77.777.777 nao entra',
      'versao 12.345.678-9 do coletor',
      'rg emitido em 10/12/2010',
      'rg vence em 2026',
      'identidade visual 00012345',
      'peso 12.345.678 kg',
    ]) {
      expect(detectarPii(texto), texto).toEqual([]);
    }
  });

  it('CNPJ com barra entra sempre; so digitos, com rotulo ou com o verificador certo', () => {
    for (const cnpj of [
      '99.999.999/9998-00',
      '99999999/9998-00',
      '99999999999800',
      '99 999 999 9998 00',
      'Z9.ZZZ.999/ZZZZ-00',
    ]) {
      expect(mascararTexto(`cnpj ${cnpj} recusado`).texto, cnpj).toBe('cnpj [CNPJ_1] recusado');
    }
    const finais = Array.from({ length: 100 }, (_, i) => String(i).padStart(2, '0'));
    const certos = finais.map((final) => `999999999998${final}`).filter(cnpjValido);
    expect(certos).toHaveLength(1);
    expect(mascararTexto(`entrega para ${certos[0]} hoje`).texto).toBe('entrega para [CNPJ_1] hoje');
    expect(mascararTexto(`gtin ${certos[0]} sem estoque`).tipos).toEqual([]);
    expect(mascararTexto('99.999.999/9998-00-joao@example.com').texto).toBe('[CNPJ_1]-[EMAIL_1]');
  });

  it('CPF errado perto de pedido: sai quando o pedido ja tem numero ou quando o texto diz que e o cpf', () => {
    for (const [texto, esperado] of [
      ['pedido 4410, 11111111143', 'pedido 4410, [CPF_1]'],
      ['pedido 11111111143, é meu cpf', 'pedido [CPF_1], é meu cpf'],
      ['nota 11111111143 (cpf)', 'nota [CPF_1] (cpf)'],
    ]) {
      expect(mascararTexto(texto).texto).toBe(esperado);
    }
    for (const texto of [
      'pedido 2026 11111111143',
      'pedidos 11111111143 e 11111111144',
      'protocolo 20261231 11111111143',
    ]) {
      expect(detectarPii(texto), texto).toEqual([]);
    }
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
    expect(vazou('cpf', '222 222 222 05', 'cpf [CPF_1] 222 05')).toBe(true);
    expect(vazou('telefone', '51 90000.0002', 'tel [TELEFONE_1]')).toBe(false);
    expect(vazou('nome', 'Pedro Henrique de Souza', '[NOME_1] henrique de [NOME_2]')).toBe(true);
    expect(vazou('nome', 'Ana de Souza', 'chamado de [NOME_1]')).toBe(false);
    expect(vazou('email', 'joana.prado @ example.com', 'email joana.prado @ example.com')).toBe(true);
  });
});

describe('casos de documentos, escritos antes das regras', () => {
  it('o resultado versionado e o que o codigo produz', () => {
    const resumo = avaliarMascaramento(lerCasosPii('dataset/pii-documentos.jsonl'));
    expect(JSON.parse(readFileSync('eval/resultados/pii-documentos.json', 'utf8'))).toEqual(resumo);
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
