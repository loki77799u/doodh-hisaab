// Last resort, only when the built-in parser can't read a sentence and an OpenAI key is set.
// The model only rewrites the sentence into the parser's own grammar; the parser then runs again,
// so home matching, dates and guards stay deterministic. The result is always confirmed ("Sahi hai?").

export const LLM_TIMEOUT_MS = 5000;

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
    `Use exactly one home label from this list: ${list}.`,
    'Write liters as digits (e.g. 1.5). If the sentence is not about milk for one of these homes, reply NONE.',
    'Reply with the command only.',
  ].join('\n');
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
        max_output_tokens: 60,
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
