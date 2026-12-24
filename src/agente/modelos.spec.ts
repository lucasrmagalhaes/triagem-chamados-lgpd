import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { MAX_SAIDA_CLAUDE_56, MAX_SAIDA_PADRAO, ajustesDoModelo, ehClaude56 } from './modelos';
import { classificarComSdk } from './sdk';

const uso = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 20, text: 20, reasoning: undefined },
};

type Chamada = Parameters<MockLanguageModelV4['doGenerate']>[0];

async function capturarChamada(modeloId: string): Promise<Chamada> {
  const chamadas: Chamada[] = [];
  const model = new MockLanguageModelV4({
    doGenerate: async (opcoes) => {
      chamadas.push(opcoes);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              categoria: 'acesso',
              prioridade: 'media',
              fila: 'fila_acessos',
              confianca: 0.8,
              justificativa: 'senha expirada',
            }),
          },
        ],
        finishReason: { unified: 'stop', raw: undefined },
        usage: uso,
        warnings: [],
      };
    },
  });
  await classificarComSdk({
    model,
    modeloId,
    textoMascarado: 'nao consigo entrar no sistema, senha expirada',
    exemplos: [],
    buscarMais: async () => [],
    telemetria: false,
    registrarConteudo: false,
  });
  expect(chamadas).toHaveLength(1);
  return chamadas[0];
}

describe('ajustes por modelo', () => {
  it('reconhece o Claude 5.6 nos ids do gateway e da API da Anthropic', () => {
    expect(ehClaude56('anthropic/claude-sonnet-5.6')).toBe(true);
    expect(ehClaude56('anthropic/claude-opus-5.6')).toBe(true);
    expect(ehClaude56('claude-sonnet-5-6')).toBe(true);
    expect(ehClaude56('claude-opus-5-6')).toBe(true);
    expect(ehClaude56('anthropic/claude-haiku-4.5')).toBe(false);
    expect(ehClaude56('anthropic/claude-sonnet-5.5')).toBe(false);
    expect(ehClaude56('claude-haiku-5-5')).toBe(false);
    expect(ehClaude56('anthropic/claude-sonnet-5.65')).toBe(false);
    expect(ehClaude56('google/gemini-2.5-flash-lite')).toBe(false);
  });

  it('nao muda os outros modelos', () => {
    for (const modelo of ['google/gemini-2.5-flash-lite', 'openai/gpt-5-nano', 'anthropic/claude-haiku-4.5']) {
      expect(ajustesDoModelo(modelo)).toEqual({ maxOutputTokens: MAX_SAIDA_PADRAO });
    }
  });

  it('o Claude 5.6 sai com thinking adaptativo, effort low e sem parametro que devolve 400', async () => {
    const chamada = await capturarChamada('anthropic/claude-sonnet-5.6');
    expect(chamada.providerOptions?.anthropic).toEqual({
      thinking: { type: 'adaptive' },
      effort: 'low',
      structuredOutputMode: 'outputFormat',
    });
    expect(chamada.maxOutputTokens).toBe(MAX_SAIDA_CLAUDE_56);
    expect(chamada.temperature).toBeUndefined();
    expect(chamada.topP).toBeUndefined();
    expect(chamada.topK).toBeUndefined();
    // tool_choice forcado (any/tool) devolve 400 no 5.6.
    expect(chamada.toolChoice?.type ?? 'auto').toBe('auto');
    expect(chamada.responseFormat?.type).toBe('json');
    // O prompt termina no turno do usuario: sem prefill de assistant.
    expect(chamada.prompt.at(-1)?.role).toBe('user');
  });

  it('o Gemini padrao da triagem segue sem providerOptions e com o limite antigo', async () => {
    const chamada = await capturarChamada('google/gemini-2.5-flash-lite');
    expect(chamada.providerOptions?.anthropic).toBeUndefined();
    expect(chamada.maxOutputTokens).toBe(MAX_SAIDA_PADRAO);
    expect(chamada.temperature).toBeUndefined();
    expect(chamada.toolChoice?.type ?? 'auto').toBe('auto');
  });
});
