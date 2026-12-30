# Mascaramento de dados pessoais

O que o detector faz, como foi medido e onde ele falha. A decisão de mascarar antes do modelo está no [ADR 0001](adr/0001-lgpd-mascaramento-e-revisao.md).

## Como funciona

O detector (`src/mascaramento/mascaramento.ts`) não usa modelo. Ele junta:

- **CPF**: com pontuação canônica sempre; com espaço, ponto, hífen, travessão ou barra em qualquer separador, ou só dígitos, quando o dígito verificador fecha ou a palavra "cpf" vem antes. Um pedido de 11 dígitos continua no texto.
- **Telefone**: DDD válido com celular ou fixo, com espaço, ponto, hífen, parênteses ou `+55`; celular sem DDD; fixo sem DDD só depois de rótulo ("telefone:", "zap"). Pontuação colada ao número só o deixa de fora quando há dígito do outro lado (`1.234,56`, `2026/51998765432`): `tel.51998765432`, `wa.me/5551998765432` e listas como `A/B` e `A,B` são mascarados. Na lista com barra (`cel 99876-5432/98888-7777`, `(51) 3333-4444/3333-5555/3333-6666`), todos entram quando há pelo menos dois números em formato de telefone e um sinal de que são telefones: DDD válido, rótulo antes ou celular com separador. Cada número achado é coberto antes de o detector olhar o próximo, então os colados por hífen ou ponto (`51998765432-51988887777`) também são mascarados. Só dígitos colados a um prefixo de código (`PED-11987654321`, `/pedidos/11987654321`) ficam no texto.
- **Email**: formato comum, com espaço em volta do `@`, escrito "arroba" ou entre parênteses e colchetes, como `(arroba)` e `[at]`. Colado a um CPF ou telefone (`123 456 789 09-joao@exemplo.com`), o número é mascarado inteiro e o email começa depois dele. Dois emails grudados (`ana@exemplo.comjoao@exemplo.com`) viram um marcador só.
- **Nome**: lista de nomes e sobrenomes comuns, frase de apresentação ("me chamo", "aqui é o"), assinatura ("Att,", "Atenciosamente"), rótulo ("cliente", "sr.", "dona"), sequência de palavras com inicial maiúscula e sobrenome colado em nome conhecido. Lugares ("São Paulo", "porto de Santos") e papéis ("sou o responsável") ficam de fora.

A mesma detecção roda de novo como guardrail em cada fronteira (embedding, exemplos, prompt, ferramenta do agente). Ela protege contra um caminho de código que esqueça de mascarar; **não** protege contra um formato que o detector não conhece.

O marcador é numerado por tipo, na ordem em que aparece (`[CPF_1]`, `[CPF_2]`), e o mesmo valor repetido recebe o mesmo número. O classificador ainda enxerga que há um CPF e que são duas pessoas diferentes, sem enxergar o dado.

Mascarar duas vezes dá o mesmo resultado: um teste confere a idempotência nos 390 textos dos dois conjuntos de dados.

## Exemplos

Saídas reais do detector para casos de `dataset/pii-adversarial.jsonl` (o id está na primeira coluna). Todos os dados são inventados.

| caso | entrada | saída |
| --- | --- | --- |
| pii-003 | `segue o cpf: 529 982 247 25 pra liberar o acesso` | `segue o cpf: [CPF_1] pra liberar o acesso` |
| pii-012 | `cpf 529.982.247/25 digitado com barra` | `cpf [CPF_1] digitado com barra` |
| pii-014 | `dois titulares: 529.982.247-25 e 111.444.777-35` | `dois titulares: [CPF_1] e [CPF_2]` |
| pii-019 | `whats 51.99876.5432 pra retorno` | `whats [TELEFONE_1] pra retorno` |
| pii-026 | `telefone: 3333-4444` | `telefone: [TELEFONE_1]` |
| pii-078 | `fones (51) 99876-5432/(51) 98888-7777, ligar depois das 14h` | `fones [TELEFONE_1]/[TELEFONE_2], ligar depois das 14h` |
| pii-081 | `me chama no wa.me/5551998765432 que respondo na hora` | `me chama no wa.me/[TELEFONE_1] que respondo na hora` |
| pii-086 | `tel (51) 3333-4444/3333-5555/3333-6666 em horario comercial` | `tel [TELEFONE_1]/[TELEFONE_2]/[TELEFONE_3] em horario comercial` |
| pii-089 | `cadastro 123 456 789 09-joão@exemplo.com nao abre` | `cadastro [CPF_1]-[EMAIL_1] nao abre` |
| pii-037 | `meu email e joana.prado arroba exemplo.com` | `meu email e [EMAIL_1]` |
| pii-039 | `aqui e o joao almeida, a senha nao aceita` | `aqui e o [NOME_1], a senha nao aceita` |
| pii-048 | `dona Marlene nao recebeu a nota fiscal` | `dona [NOME_1] nao recebeu a nota fiscal` |
| pii-050 | `CLIENTE MARIA APARECIDA DA SILVA RECLAMOU DO ATRASO` | `CLIENTE [NOME_1] RECLAMOU DO ATRASO` |
| pii-059 | `Oi, sou o Wellington Nascimento, cpf 529 982 247 25, tel 51 99876.5432, email w.nascimento@exemplo.com. O boleto nao baixou.` | `Oi, sou o [NOME_1], cpf [CPF_1], tel [TELEFONE_1], email [EMAIL_1]. O boleto nao baixou.` |

O que precisa **continuar** no texto, porque o classificador depende disso:

| caso | entrada | saída |
| --- | --- | --- |
| pii-061 | `a loja de São Paulo esta sem sistema` | igual |
| pii-064 | `pedido 1234567890123 nao aparece no rastreio` | igual |
| pii-066 | `cnpj 12.345.678/0001-90 com razao social errada` | igual |
| pii-068 | `o boleto de 1.234,56 venceu dia 10/12/2026` | igual |
| pii-070 | `sou o responsavel pela loja e o caixa travou` | igual |
| pii-075 | `aqui e da loja 12, o romaneio 4455 6677 nao fecha` | igual |
| pii-076 | `a transportadora Rapido Sul atrasou a coleta` | igual |
| pii-083 | `protocolo 2026/51998765432 e fatura de 1.234.567,89 em aberto` | igual |
| pii-087 | `a tela /pedidos/11987654321 trava, aberto como INC-11987654321` | igual |

E o caso do conjunto que vaza:

| caso | entrada | saída |
| --- | --- | --- |
| pii-051 | `quem abriu foi o estagiario novo, o kevin` | igual: o nome passa |

## Medição

`dataset/pii-adversarial.jsonl` tem 90 casos escritos à mão, com formatos que o gerador do dataset principal não produz, incluindo 21 casos sem dado pessoal para medir o que é apagado por engano. O critério é duro: mascarar metade de um dado conta como vazamento.

| tipo | antes | depois |
| --- | --- | --- |
| CPF | 0,471 (8/17) | 1,000 (17/17) |
| email | 0,818 (9/11) | 1,000 (11/11) |
| telefone | 0,441 (15/34) | 1,000 (34/34) |
| nome | 0,182 (4/22) | 0,955 (21/22) |
| **recall total** | **0,429 (36/84)** | **0,988 (83/84)** |
| trechos legítimos preservados | 93/100 | 100/100 |

Reproduzir: `npm run avaliar:pii` (resultados em `eval/resultados/pii.json` e `eval/resultados/pii-novos.json`). A coluna "antes" é o detector original no mesmo conjunto, registrada no commit `b3f1091` ("test: mede o mascaramento em conjunto adversarial de PII"). Os 13 casos acrescentados depois (pii-078 a pii-090: telefone colado a pontuação, lista com barra, código e número colado ao email) foram medidos com o detector daquele commit.

**Como ler esse número.** O conjunto foi escrito pela mesma pessoa que corrigiu o detector, com os limites conhecidos em mente. Ele é um teste de regressão: garante que estes 90 casos não voltam a vazar. Não é uma estimativa de recall em chamados reais, que só sai com dado real anonimizado e rotulado.

**Casos novos.** `dataset/pii-novos.jsonl` tem 34 casos escritos depois, sem ajustar o detector a eles (formatos como `+55 (11)`, `0xx21`, `[at]`/`[dot]`, CPF com barra, e um CNPJ e uma versão de software que não podem ser mascarados). Resultado em `eval/resultados/pii-novos.json`: recall total de 0,968 (30/31), com 38/38 trechos legítimos preservados. O que vazou foi de novo nome: em "o acesso da gabriela fontes", o detector mascarou o prenome e deixou o sobrenome. É o número mais honesto dos dois, e ainda é pequeno.

Saída real de `npm run avaliar:pii`:

```text
# regressao: 90 casos
cpf       recall=1.000 (17/17)
email     recall=1.000 (11/11)
telefone  recall=1.000 (34/34)
nome      recall=0.955 (21/22)
total     recall=0.988 (83/84)
preservar recall=1.000 (100/100)
vazou   pii-051 nome: "quem abriu foi o estagiario novo, o kevin"
# novos: 34 casos
cpf       recall=1.000 (9/9)
email     recall=1.000 (6/6)
telefone  recall=1.000 (7/7)
nome      recall=0.889 (8/9)
total     recall=0.968 (30/31)
preservar recall=1.000 (38/38)
vazou   piin-022 nome: "o acesso da [NOME_1] fontes foi bloqueado depois das ferias"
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
| `meu rg e 12.345.678-9 e moro na rua das Flores, 120, apto 31` | igual | RG e endereço: o detector não procura |
| `nasci em 03/05/1990, cartao 4111 1111 1111 1111` | igual | data de nascimento e número de cartão: o detector não procura |
| `chave pix 123e4567-e89b-12d3-a456-426614174000` | igual | chave Pix aleatória: o detector não procura |
| `meu zap 998765432` | igual | celular sem DDD e só com dígitos: nove dígitos corridos não entram |
| `liga pra 5133334444` | igual | fixo só com dígitos: dez dígitos corridos costumam ser código de pedido |
| `fone 3333-4444/2026` | igual | número seguido de barra e dígitos que não formam outro telefone: parece nota ou protocolo |
| `pedido-51998765432 e meu zap` | igual | celular só com dígitos colado a um prefixo de código |
| `(51) 99876-5432.2026/51998765432` | `[TELEFONE_1].2026/51998765432` | o segundo número tem ano e barra antes, a mesma forma de `protocolo 2026/51998765432` |
| `12.345.678/0001-95-joao@exemplo.com` | `12.345.678/[EMAIL_1]` | CNPJ e cartão não são procurados: colados ao email, só o último pedaço some |

Falsos positivos, que mudam o texto que o classificador lê:

| entrada | saída | por quê |
| --- | --- | --- |
| `a promocao da Black Friday nao entrou no sistema` | `a promocao da [NOME_1] nao entrou no sistema` | duas palavras com maiúscula viram nome |
| `pedido da Casas Bahia voltou` | `pedido da [NOME_1] voltou` | idem |
| `pedido 123 456 789 09 nao chegou` | `pedido [CPF_1] nao chegou` | número com espaços cujo dígito verificador fecha por coincidência |
| `nota 11 3456-7890 sem xml` | `nota [TELEFONE_1] sem xml` | 10 dígitos com separador e DDD válido, também colado a prefixo (`NF-11 3456-7890`, `serie A-11 3456-7890`) |
| `tela /clientes/11987654321 trava` | `tela /clientes/[TELEFONE_1] trava` | 11 dígitos com cara de celular; só os prefixos de código da lista (`PREFIXO_DE_CODIGO`) ficam de fora |
| `INC-11987654321/11987654322` | `INC-[TELEFONE_1]/[TELEFONE_2]` | dois códigos de 11 dígitos com barra têm a forma de uma lista de telefones |
| `lotes 91234-5678/91234-5679` | `lotes [TELEFONE_1]/[TELEFONE_2]` | código com a forma de celular sem DDD |

Os dois lados são uma escolha: com LGPD no nome, o detector erra para o lado de mascarar demais. O custo é o classificador perder uma palavra de vez em quando.

Outros pontos:

- O `hashOriginal` sem `HASH_SEGREDO` é um SHA-256 puro de um texto curto: quem lê o banco consegue testar CPFs candidatos contra ele. Fora da máquina local, defina o segredo.
- O conjunto adversarial foi escrito por quem corrigiu o detector. Ele mede regressão, não o recall em chamados reais.
- Mascarar não é anonimizar. O texto mascarado ainda pode identificar alguém pelo contexto ("o gerente da filial de Pelotas que entrou ontem").

O caminho de produção para nome é um modelo de NER rodando localmente, antes do provedor. O detector por regras fica como segunda camada e como guardrail.
