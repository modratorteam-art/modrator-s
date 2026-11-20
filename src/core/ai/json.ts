// Pure: pull the first complete JSON object out of a model's text, tolerating prose or extra objects around it.
// Models sometimes append text or a second object after the JSON; a greedy first-{ to last-} match then fails to parse.
export function extractJson(text: string): Record<string, unknown> {
  for (let start = text.indexOf("{"); start !== -1; start = text.indexOf("{", start + 1)) {
    let depth = 0, inStr = false, esc = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === "\\") esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === "{") depth++;
      else if (ch === "}" && --depth === 0) {
        const chunk = text.slice(start, i + 1);
        try { return JSON.parse(chunk) as Record<string, unknown>; }
        catch { try { return JSON.parse(chunk.replace(/,\s*([}\]])/g, "$1")) as Record<string, unknown>; } catch { break; } }
      }
    }
  }
  throw new Error("رد غير صالح من مزود الذكاء الاصطناعي");
}
