/**
 * Reads JSON out of a language model's reply: bare JSON, a ```json fenced
 * block, or the outermost {...} / [...] inside surrounding prose. Returns
 * undefined when no valid JSON can be found; never repairs or guesses.
 */
export function parseModelJson(text: string): unknown {
  const attempt = (candidate: string): unknown => {
    try {
      return JSON.parse(candidate);
    } catch {
      return undefined;
    }
  };

  const trimmed = text.trim();
  if (!trimmed) return undefined;

  const direct = attempt(trimmed);
  if (direct !== undefined) return direct;

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced) {
    const inner = attempt(fenced[1]);
    if (inner !== undefined) return inner;
  }

  // Try the earliest opening bracket first so "[{...},{...}]" is read as an array.
  const candidates: [number, number][] = [];
  const objStart = trimmed.indexOf("{");
  const objEnd = trimmed.lastIndexOf("}");
  const arrStart = trimmed.indexOf("[");
  const arrEnd = trimmed.lastIndexOf("]");
  if (arrStart !== -1 && arrEnd > arrStart) candidates.push([arrStart, arrEnd]);
  if (objStart !== -1 && objEnd > objStart) candidates.push([objStart, objEnd]);
  candidates.sort((a, b) => a[0] - b[0]);
  for (const [start, end] of candidates) {
    const parsed = attempt(trimmed.slice(start, end + 1));
    if (parsed !== undefined) return parsed;
  }
  return undefined;
}
