# Mascaramento de dados pessoais

O que o detector faz, como foi medido e onde ele falha. A decisão de mascarar antes do modelo está no [ADR 0001](adr/0001-lgpd-mascaramento-e-revisao.md).

## Como funciona

O detector (`src/mascaramento/mascaramento.ts`) não usa modelo. Ele junta:

- **CPF**: com pontuação canônica sempre; com espaço, ponto, hífen, travessão ou barra em qualquer separador, ou só dígitos, também entra, com o dígito verificador certo ou errado: quem erra um dígito continua identificável. Com o dígito errado e sem a palavra "cpf", o número fica no texto quando algo em volta diz que é código ("pedido", "nota", "protocolo", prefixo colado), valor, data ou IP. Mesmo depois de "pedido", ele sai quando o pedido já tem número (`pedido 4410, 11111111143`) ou quando o texto diz que é o CPF (`pedido 11111111143, é meu cpf`). Depois da palavra "cpf", os dígitos entram em qualquer agrupamento, de 9 a 12 no total, inclusive ditados em parte por extenso (`cpf 111 ponto 111 ponto 111 traço 42`, `um um um 111 111 42`).
- **Telefone**: DDD válido com celular ou fixo, com espaço, ponto, hífen, parênteses ou `+55`; celular sem DDD; fixo sem DDD só depois de rótulo ("telefone:", "zap"). Depois do rótulo, os dígitos corridos também entram, com ou sem DDD (`zap 900000002`). Número de outro país entra pelo `+` (`+1 202 555 0100`), e DDD que não existe entra quando está entre parênteses. Pontuação colada ao número só o deixa de fora quando há dígito do outro lado (`1.234,56`, `2026/51900000002`): `tel.51900000002`, `wa.me/5551900000002` e listas como `A/B` e `A,B` são mascarados. Na lista com barra (`cel 90000-0002/90000-0001`, `(51) 3000-0001/3000-0002/3000-0003`), todos entram quando há pelo menos dois números em formato de telefone e um sinal de que são telefones: DDD válido, rótulo antes ou celular com separador. Cada número achado é coberto antes de o detector olhar o próximo, então os colados por hífen ou ponto (`51900000002-51900000001`) também são mascarados. Só dígitos colados a um prefixo de código (`PED-11900000007`, `/pedidos/11900000007`) ficam no texto.
- **Email**: formato comum, com espaço em volta do `@`, escrito "arroba" ou entre parênteses e colchetes, como `(arroba)`, `[at]` e `(@)`. Também o ditado (`joana ponto prado arroba example ponto com`), o de provedor conhecido sem o fim (`joana arroba gmail`) e o digitado sem o ".com" (`joana@example`). Colado a um CPF ou telefone (`444 444 444 07-joao@example.com`), o número é mascarado inteiro e o email começa depois dele. Dois emails grudados (`ana@example.comjoao@example.com`) viram um marcador só.
- **Nome**: lista de nomes e sobrenomes comuns, frase de apresentação ("me chamo", "aqui é o"), assinatura ("Att,", "Atenciosamente"), rótulo ("cliente", "sr.", "dona"), sequência de palavras com inicial maiúscula e sobrenome colado em nome conhecido. Lugares ("São Paulo", "porto de Santos") e papéis ("sou o responsável") ficam de fora.
- **Placa**: Mercosul em maiúsculas sempre, menos depois de palavra de código ("sku", "lote"). Em minúsculas, e no modelo antigo (`ZZZ-0000`, igual a um código de pedido), só depois de "placa", "carro", "caminhão" e parecidos.
- **CEP**: `00000-000`, menos depois de palavra de código; sem hífen, só depois de "cep". O número da casa escrito logo depois sai junto.
- **Chave Pix aleatória**: só depois de "pix" ou "chave", porque tem a mesma forma do id de um erro. Chave que é CPF, email ou telefone cai nas regras acima.
- **Cartão**: 16 dígitos começando de 2 a 6, agrupados ou corridos, os 19 agrupados de quatro em quatro, e o formato de Amex e Diners, com o dígito de Luhn certo ou errado. Validade e código de segurança ao lado saem no mesmo marcador, e `cvv 000` sai mesmo sozinho. Depois de "cartão", "crédito" ou do nome da bandeira, entram também 12 a 19 dígitos, inclusive divididos em 6 e 10 ou 6 e 13. Depois de "pedido", "rastreio", "boleto" e parecidos, só entra agrupado e com o Luhn certo. Chave de NF-e, linha digitável, GTIN, IMEI e data com hora ficam no texto.
- **RG**: o formato muda por estado e não tem verificador comum. Só `00.000.000-0` entra sem rótulo; o resto (`MG-7.777.777`, `7777777777`) precisa de "rg", "identidade", "registro geral" ou parecido.
- **CNPJ**: com a barra, ou na divisão 2-3-3-4-2, sempre, inclusive o formato com letras. Só dígitos, depois de "cnpj" ou "mei", ou com o verificador certo e sem palavra de código antes. Por que mascarar: o CNPJ de MEI e de empresário individual aponta para uma pessoa, e pelo número não dá para saber qual é o caso (ver o [ADR 0001](adr/0001-lgpd-mascaramento-e-revisao.md)).

A mesma detecção roda de novo como guardrail em cada fronteira (embedding, exemplos, prompt, ferramenta do agente). Ela protege contra um caminho de código que esqueça de mascarar; **não** protege contra um formato que o detector não conhece.

O marcador é numerado por tipo, na ordem em que aparece (`[CPF_1]`, `[CPF_2]`), e o mesmo valor repetido recebe o mesmo número. O classificador ainda enxerga que há um CPF e que são duas pessoas diferentes, sem enxergar o dado.

Mascarar duas vezes dá o mesmo resultado: um teste confere a idempotência nos 450 textos dos dois conjuntos de dados.

## Exemplos

Saídas reais do detector para casos de `dataset/pii-adversarial.jsonl` (o id está na primeira coluna). Todos os dados são inventados.

| caso | entrada | saída |
| --- | --- | --- |
| pii-003 | `segue o cpf: 222 222 222 05 pra liberar o acesso` | `segue o cpf: [CPF_1] pra liberar o acesso` |
| pii-012 | `cpf 222.222.222/05 digitado com barra` | `cpf [CPF_1] digitado com barra` |
| pii-014 | `dois titulares: 222.222.222-05 e 333.333.333-14` | `dois titulares: [CPF_1] e [CPF_2]` |
| pii-019 | `whats 51.90000.0002 pra retorno` | `whats [TELEFONE_1] pra retorno` |
| pii-026 | `telefone: 3000-0001` | `telefone: [TELEFONE_1]` |
| pii-078 | `fones (51) 90000-0002/(51) 90000-0001, ligar depois das 14h` | `fones [TELEFONE_1]/[TELEFONE_2], ligar depois das 14h` |
| pii-081 | `me chama no wa.me/5551900000002 que respondo na hora` | `me chama no wa.me/[TELEFONE_1] que respondo na hora` |
| pii-086 | `tel (51) 3000-0001/3000-0002/3000-0003 em horario comercial` | `tel [TELEFONE_1]/[TELEFONE_2]/[TELEFONE_3] em horario comercial` |
| pii-089 | `cadastro 444 444 444 07-joão@example.com nao abre` | `cadastro [CPF_1]-[EMAIL_1] nao abre` |
| pii-037 | `meu email e joana.prado arroba example.com` | `meu email e [EMAIL_1]` |
| pii-039 | `aqui e o joao almeida, a senha nao aceita` | `aqui e o [NOME_1], a senha nao aceita` |
| pii-048 | `dona Marlene nao recebeu a nota fiscal` | `dona [NOME_1] nao recebeu a nota fiscal` |
| pii-050 | `CLIENTE MARIA APARECIDA DA SILVA RECLAMOU DO ATRASO` | `CLIENTE [NOME_1] RECLAMOU DO ATRASO` |
| pii-059 | `Oi, sou o Wellington Nascimento, cpf 222 222 222 05, tel 51 90000.0002, email w.nascimento@example.com. O boleto nao baixou.` | `Oi, sou o [NOME_1], cpf [CPF_1], tel [TELEFONE_1], email [EMAIL_1]. O boleto nao baixou.` |

O que precisa **continuar** no texto, porque o classificador depende disso:

| caso | entrada | saída |
| --- | --- | --- |
| pii-061 | `a loja de São Paulo esta sem sistema` | igual |
| pii-064 | `pedido 1234567890123 nao aparece no rastreio` | igual |
| pii-143 | `rastreio 5555 6666 7777 8888 e grade 2000 3000 4000 5000` | igual |
| pii-144 | `imei 356666666666666 e gtin 17891000100103` | igual |
| pii-068 | `o boleto de 1.234,56 venceu dia 10/12/2026` | igual |
| pii-070 | `sou o responsavel pela loja e o caixa travou` | igual |
| pii-075 | `aqui e da loja 12, o romaneio 4455 6677 nao fecha` | igual |
| pii-076 | `a transportadora Rapido Sul atrasou a coleta` | igual |
| pii-083 | `protocolo 2026/51900000002 e fatura de 1.234.567,89 em aberto` | igual |
| pii-087 | `a tela /pedidos/11900000007 trava, aberto como INC-11900000007` | igual |

E o caso do conjunto que vaza:

| caso | entrada | saída |
| --- | --- | --- |
| pii-051 | `quem abriu foi o estagiario novo, o kevin` | igual: o nome passa |

## Medição

`dataset/pii-adversarial.jsonl` tem 150 casos escritos à mão, com formatos que o gerador do dataset principal não produz, incluindo 34 casos sem dado pessoal para medir o que é apagado por engano. O critério é duro: mascarar metade de um dado conta como vazamento.

| tipo | antes | depois |
| --- | --- | --- |
| CPF | 0,214 (6/28) | 1,000 (28/28) |
| email | 0,706 (12/17) | 1,000 (17/17) |
| telefone | 0,385 (15/39) | 1,000 (39/39) |
| nome | 0,182 (4/22) | 0,955 (21/22) |
| CEP | 0,000 (0/4) | 1,000 (4/4) |
| placa | 0,000 (0/5) | 1,000 (5/5) |
| Pix | 0,000 (0/3) | 1,000 (3/3) |
| cartão | 0,000 (0/8) | 1,000 (8/8) |
| RG | 0,000 (0/3) | 1,000 (3/3) |
| CNPJ | 0,000 (0/4) | 1,000 (4/4) |
| **recall total** | **0,278 (37/133)** | **0,992 (132/133)** |
| trechos legítimos preservados | 160/167 | 167/167 |

Reproduzir: `npm run avaliar:pii` (resultados em `eval/resultados/pii.json` e `eval/resultados/pii-novos.json`). A coluna "antes" é o detector original no mesmo conjunto, registrada no commit `b3f1091` ("test: mede o mascaramento em conjunto adversarial de PII"). Os casos acrescentados depois foram medidos com o detector daquele commit: pii-078 a pii-090 (telefone colado a pontuação, lista com barra, código e número colado ao email) e pii-091 a pii-130 (CPF com digitação errada, telefone só com dígitos, email ditado, placa, CEP e chave Pix) e pii-131 a pii-150 (cartão, RG, CNPJ e CPF perto de pedido). O caso pii-066 mudou de lado: o CNPJ dele era tratado como texto legítimo e passou a contar como dado a mascarar.

**Números fictícios.** Os CPFs dos dois conjuntos foram trocados por números que não são de ninguém: nove dígitos iguais e verificador errado. Com isso, o detector original caiu de 8/17 para 6/17 nos 90 primeiros casos, e o detector anterior a esta mudança, de 17/17 para 16/17, porque parte da detecção dependia do verificador certo. Nos 130 casos que o conjunto tinha então, o detector anterior acertava 85/115.

**Como os últimos casos foram escritos.** pii-113 a pii-130 foram escritos depois de as regras novas estarem prontas. Na primeira medição, 11 dos 14 dados foram mascarados e 18 dos 19 trechos legítimos ficaram. As falhas foram corrigidas, e por isso os 18 casos entraram no conjunto de regressão, não no de casos novos. O 11/14 é a melhor ideia que há de quanto essas regras (CPF digitado errado, telefone, email ditado, placa, CEP e Pix) pegam em texto que não conhecem, e a amostra é pequena.

**Como ler esse número.** O conjunto foi escrito pela mesma pessoa que corrigiu o detector, com os limites conhecidos em mente. Ele é um teste de regressão: garante que estes 150 casos não voltam a vazar. Não é uma estimativa de recall em chamados reais, que só sai com dado real anonimizado e rotulado.

**Casos novos.** `dataset/pii-novos.jsonl` tem 34 casos escritos depois, sem ajustar o detector a eles (formatos como `+55 (11)`, `0xx21`, `[at]`/`[dot]`, CPF com barra, e uma versão de software que não pode ser mascarada). Resultado em `eval/resultados/pii-novos.json`: recall total de 0,968 (30/31), com 38/38 trechos legítimos preservados. Ele não mede placa, CEP, chave Pix, cartão, RG nem CNPJ. O que vazou foi de novo nome: em "o acesso da gabriela fontes", o detector mascarou o prenome e deixou o sobrenome. É o número mais honesto dos dois, e ainda é pequeno.

**Documentos.** `dataset/pii-documentos.jsonl` tem 44 casos de cartão, RG, CNPJ e CPF perto de pedido, 16 deles sem dado pessoal (boleto, NF-e, código de barras, rastreio). Foram escritos e medidos antes de existir regra: 1/32. Com as regras prontas, foram medidos uma vez: 31/32, com 45/45 trechos legítimos preservados. Nada foi ajustado depois disso. O detector anterior ainda estragava alguns desses textos, mascarando um pedaço do cartão como telefone. Quem escreveu os casos escreveu as regras, então o número é otimista.

| tipo | antes das regras | depois |
| --- | --- | --- |
| cartão (com validade e código) | 0/12 | 12/12 |
| RG | 0/9 | 9/9 |
| CNPJ | 0/7 | 7/7 |
| CPF perto de pedido ou nota | 1/4 | 3/4 |

O que vazou: `pedido do valdir 11111111143 parado`. O nome está em minúscula e fora da lista, e o número vem logo depois de "pedido".

Saída real de `npm run avaliar:pii`:

```text
# regressao: 150 casos
cpf       recall=1.000 (28/28)
email     recall=1.000 (17/17)
telefone  recall=1.000 (39/39)
nome      recall=0.955 (21/22)
cep       recall=1.000 (4/4)
placa     recall=1.000 (5/5)
pix       recall=1.000 (3/3)
cartao    recall=1.000 (8/8)
rg        recall=1.000 (3/3)
cnpj      recall=1.000 (4/4)
total     recall=0.992 (132/133)
preservar recall=1.000 (167/167)
vazou   pii-051 nome: "quem abriu foi o estagiario novo, o kevin"
# novos: 34 casos
cpf       recall=1.000 (9/9)
email     recall=1.000 (6/6)
telefone  recall=1.000 (7/7)
nome      recall=0.889 (8/9)
total     recall=0.968 (30/31)
preservar recall=1.000 (38/38)
vazou   piin-022 nome: "o acesso da [NOME_1] fontes foi bloqueado depois das ferias"
# documentos: 44 casos
cpf       recall=0.750 (3/4)
cartao    recall=1.000 (12/12)
rg        recall=1.000 (9/9)
cnpj      recall=1.000 (7/7)
total     recall=0.969 (31/32)
preservar recall=1.000 (45/45)
vazou   piid-029 cpf: "pedido do valdir 11111111143 parado"
```

O script lista cada vazamento e cada trecho apagado por engano, com o id do caso. Os testes travam os dois números: o recall não pode cair e a lista de vazamentos tem que ser exatamente a conhecida.

## O guardrail

`assertSemPii` roda o mesmo detector sobre o texto que está prestes a cruzar uma fronteira e lança um erro 422 se achar alguma coisa. Ele é chamado:

- no pipeline, logo depois do mascaramento e sobre cada exemplo recuperado;
- dentro do embedding (`embed` e `embedMuitos`);
- no agente com LLM: sobre o texto, sobre os exemplos, sobre o prompt montado e sobre a consulta que o modelo escreve para a ferramenta `buscar_exemplos`.

O que ele compra é barato e limitado: se alguém criar um caminho de código que mande texto sem mascarar, a chamada falha em vez de vazar. Ele **não** amplia a cobertura, porque usa as mesmas regras. Quando dispara na API, a resposta é 422 e a auditoria grava o evento `bloqueio_pii` com o hash e os tipos, sem o texto.

## Limites

Passam sem máscara (saídas reais):

| entrada | saída | por quê |
| --- | --- | --- |
| `quem abriu foi o kevin` | igual | nome em minúscula, fora da lista e sem frase de apresentação |
| `Kelly pediu acesso ao modulo de ponto` | igual | nome isolado com maiúscula, sem rótulo nem "do/da" depois |
| `moro na rua das Flores, 120, apto 31` | igual | endereço: o detector não procura |
| `o 77.777.777 nao entra` | igual | RG sem o dígito e sem "rg" antes: tem a forma de um valor |
| `fatura 5555666677778888` | igual | 16 dígitos corridos depois de palavra de código |
| `lancou 555555 5555555555 no caixa` | igual | cartão dividido em 6 e 10 dígitos, sem "cartão" nem bandeira antes: tem a forma de um lote com código |
| `cartao 55555 55555 555555` | igual | cartão em outra divisão incomum, mesmo com rótulo |
| `cartao 6666 6666 6666 6666 666 vezes` | `cartao [CARTAO_1] 666 vezes` | três dígitos antes de "reais", "vezes", "caixas" e parecidos são quantidade, não o fim de um cartão de 19 |
| `cartao final 5555, val 13/99` | igual | final do cartão e validade sem o número inteiro |
| `99999999999800 nao fatura` | igual | CNPJ só com dígitos, verificador errado e sem "cnpj" ou "mei" antes |
| `nasci em 03/05/1990` | igual | data de nascimento: o detector não procura |
| `pedido 11111111142 no nome dele` | igual | CPF com dígito errado logo depois de palavra de código: pode ser o número do pedido, e nada no texto separa os dois |
| `cadastro 11111111, falta o resto` | igual | menos de 9 dígitos não é tratado como CPF, nem depois de "cpf" |
| `anota ai: um um um um um um um um um quatro dois` | igual | CPF por extenso só entra depois da palavra "cpf" |
| `me liga no 900000002` | igual | nove dígitos corridos, sem "telefone", "zap" ou parecido antes |
| `ZZZ-0000 parado na doca` | igual | placa antiga sem "placa" ou "caminhão" antes: tem a forma de um código |
| `a chave 00000000-0000-4000-8000-000000000000 voltou, erro 00000000-0000-4000-8000-000000000001` | `a chave [PIX_1] voltou, erro 00000000-0000-4000-8000-000000000001` | UUID sem "pix" ou "chave" antes é tratado como id de erro |
| `rua das Flores, 120, 00000-000` | `rua das Flores, 120, [CEP_1]` | número antes do CEP e nome da rua: endereço não é procurado |
| `joana@ example. com` | igual | email com espaço no meio do domínio |
| `liga pra 5130000001` | igual | fixo só com dígitos: dez dígitos corridos costumam ser código de pedido |
| `fone 3000-0001/2026` | igual | número seguido de barra e dígitos que não formam outro telefone: parece nota ou protocolo |
| `pedido-51900000002 e meu zap` | igual | celular só com dígitos colado a um prefixo de código |
| `(51) 90000-0002.2026/51900000002` | `[TELEFONE_1].2026/51900000002` | o segundo número tem ano e barra antes, a mesma forma de `protocolo 2026/51900000002` |

Falsos positivos, que mudam o texto que o classificador lê:

| entrada | saída | por quê |
| --- | --- | --- |
| `cartao 5555 5555 5555 5555 120 pessoas na fila` | `cartao [CARTAO_1] pessoas na fila` | três dígitos logo depois do cartão são lidos como o fim de um de 19, fora das palavras de quantidade da lista |
| `a promocao da Black Friday nao entrou no sistema` | `a promocao da [NOME_1] nao entrou no sistema` | duas palavras com maiúscula viram nome |
| `pedido da Casas Bahia voltou` | `pedido da [NOME_1] voltou` | idem |
| `sequencia 22222222206 da maquina` | `sequencia [CPF_1] da maquina` | 11 dígitos sem palavra de código conhecida antes; matrícula, PIS, CNH e Renavam também saem como CPF |
| `a grade 00000-001 travou` | `a grade [CEP_1] travou` | cinco dígitos, hífen e três dígitos |
| `cartao fidelidade 7777777777777 sem pontos` | `cartao fidelidade [CARTAO_1] sem pontos` | qualquer cartão numerado depois da palavra "cartão" |
| `peca 12.345.678-9 em falta` | `peca [RG_1] em falta` | código com a forma exata de um RG, sem palavra de código conhecida antes |
| `o codigo de seguranca 1234 expirou` | `o [CARTAO_1] expirou` | código de acesso chamado pelo mesmo nome do CVV |
| `root@servidor sem acesso` | `[EMAIL_1] sem acesso` | usuário e máquina têm a forma de um email sem o ".com" |
| `nota 11 3000-0004 sem xml` | `nota [TELEFONE_1] sem xml` | 10 dígitos com separador e DDD válido, também colado a prefixo (`NF-11 3000-0004`, `serie A-11 3000-0004`) |
| `tela /clientes/11900000007 trava` | `tela /clientes/[TELEFONE_1] trava` | 11 dígitos com cara de celular; só os prefixos de código da lista (`PREFIXO_DE_CODIGO`) ficam de fora |
| `INC-11900000007/11900000008` | `INC-[TELEFONE_1]/[TELEFONE_2]` | dois códigos de 11 dígitos com barra têm a forma de uma lista de telefones |
| `lotes 90000-0005/90000-0006` | `lotes [TELEFONE_1]/[TELEFONE_2]` | código com a forma de celular sem DDD |

Os dois lados são uma escolha: com LGPD no nome, o detector erra para o lado de mascarar demais. O custo é o classificador perder uma palavra de vez em quando.

Outros pontos:

- Um número de pedido cujo dígito verificador fecha por coincidência (cerca de 1 em cada 100 números de 11 dígitos) vira CPF mesmo depois da palavra "pedido".
- O `hashOriginal` sem `HASH_SEGREDO` é um SHA-256 puro de um texto curto: quem lê o banco consegue testar CPFs candidatos contra ele. Fora da máquina local, defina o segredo.
- O conjunto adversarial foi escrito por quem corrigiu o detector. Ele mede regressão, não o recall em chamados reais.
- Mascarar não é anonimizar. O texto mascarado ainda pode identificar alguém pelo contexto ("o gerente da filial de Pelotas que entrou ontem").

O caminho de produção para nome é um modelo de NER rodando localmente, antes do provedor. O detector por regras fica como segunda camada e como guardrail.
