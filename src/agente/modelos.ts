import type { ToolLoopAgentSettings } from 'ai';

type ProviderOptions = NonNullable<ToolLoopAgentSettings['providerOptions']>;

/** Limite de saida dos modelos sem thinking obrigatorio. A saida estruturada cabe com folga. */
export const MAX_SAIDA_PADRAO = 500;
/**
 * No Claude 5.6 os tokens de thinking contam em max_tokens. Com 500 a resposta pode ser cortada
 * antes do JSON. 4000 deixa folga para o thinking adaptativo em effort low.
 */
export const MAX_SAIDA_CLAUDE_56 = 4000;

/**
 * Claude Opus 5.6 e Sonnet 5.6, nos dois formatos de id:
 * AI Gateway (`anthropic/claude-sonnet-5.6`) e API da Anthropic (`claude-sonnet-5-6`).
 */
export function ehClaude56(modeloId: string): boolean {
  return /^(anthropic\/)?claude-(opus|sonnet)-5[.-]6(?![.\d])/.test(modeloId.trim().toLowerCase());
}

export type AjustesModelo = {
  maxOutputTokens: number;
  providerOptions?: ProviderOptions;
};

/**
 * Parametros por modelo. Os outros modelos seguem como antes: sem providerOptions e sem
 * temperature, toolChoice ou thinking explicitos.
 *
 * No Claude 5.6 o thinking e sempre adaptativo. `disabled`, `between_tools` e `budget_tokens`
 * devolvem 400, e o mesmo vale para temperature/top_p/top_k e tool_choice forcado. Por isso:
 * - thinking adaptativo explicito e effort `low` (o padrao e `medium`), o bastante para classificar;
 * - structuredOutputMode `outputFormat`: usa o output_format nativo. O modo `jsonTool` cria uma
 *   ferramenta `json` com tool_choice forcado, que o 5.6 recusa.
 */
export function ajustesDoModelo(modeloId: string): AjustesModelo {
  if (!ehClaude56(modeloId)) return { maxOutputTokens: MAX_SAIDA_PADRAO };
  return {
    maxOutputTokens: MAX_SAIDA_CLAUDE_56,
    providerOptions: {
      anthropic: {
        thinking: { type: 'adaptive' },
        effort: 'low',
        structuredOutputMode: 'outputFormat',
      },
    },
  };
}
