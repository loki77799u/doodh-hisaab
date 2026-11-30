// Last resort, only when the built-in parser can't read a sentence and an OpenAI key is set.
// The model only rewrites the sentence into the parser's own grammar; the parser then runs again,
// so home matching, dates and guards stay deterministic. The result is always confirmed ("Sahi hai?").

export const LLM_TIMEOUT_MS = 5000;
/** Parser outcomes that are worth one rewrite: no home found, or a home with no change. */
export const LLM_RETRY_PROBLEMS = new Set(['no_home', 'no_change']);

function instructions(homes) {
  const list = homes.map((h) => `${h.label} (${h.name})`).join(', ');
  return [
    "You turn one sentence from an Indian milkman (Hindi, Hinglish or English) into ONE short command, or reply NONE.",
    'Allowed forms:',
    '- "<home> aaj <liters> liter"   (today)',
    '- "<home> kal <liters> liter dena"   (tomorrow)   or   "<home> kal <liters> liter liya tha"   (yesterday)',
    '- "<home> aaj <liters> liter extra"   or   "<home> aaj <liters> liter kam"',
    '- "<home> aaj band"   or   "<home> kal se <N> din band"',
    '- "<home> phir se chalu"',
    '- "aaj kaun band hai"   (he asks which homes are off today / how much milk is needed)',
    '- "mahine ka bill banao"   (he asks for the month-end bills)',
    `Use exactly one home label from this list: ${list}.`,
    'The sentence comes from speech recognition, so names and numbers may be misspelled or misheard',
    '(e.g. "Shurmaa" = Sharma, "doo litar" = 2 liter, "gutta" = Gupta). Pick the closest home.',
    'Write liters as digits (e.g. 1.5); a kilo of milk counts as a liter. A trip or leave for N days is "<home> aaj se <N> din band".',
    'Reply NONE if the sentence is not about milk, or wants to undo or cancel something.',
    'Reply with the command only.',
  ].join('\n');
}

/** gpt-5/gpt-6 and o-series models accept a reasoning setting; older models reject it. */
export function isReasoningModel(model) {
  return /^(gpt-[5-9]|o\d)/.test(model);
}

function outputText(data) {
  if (typeof data?.output_text === 'string') return data.output_text;
  for (const item of data?.output ?? []) {
    for (const c of item?.content ?? []) if (c?.type === 'output_text' && typeof c.text === 'string') return c.text;
  }
  return '';
}

/** Returns a rewritten sentence, or null (no key, NONE, timeout, or an error). Never throws. */
export async function rewriteWithLlm(text, { config, homes }) {
  if (!config.openaiKey || !text.trim()) return null;
  try {
    const res = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.openaiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.openaiParseModel,
        instructions: instructions(homes),
        input: text.slice(0, 300),
        max_output_tokens: 200,
        // Reasoning models spend the token budget thinking unless told not to; this task needs no reasoning.
        ...(isReasoningModel(config.openaiParseModel) ? { reasoning: { effort: 'none' } } : {}),
      }),
      signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const out = outputText(await res.json()).split('\n')[0].trim().replace(/^["']|["']$/g, '');
    if (!out || /^none\b/i.test(out) || out.length > 120) return null;
    return out;
  } catch {
    return null;
  }
}
