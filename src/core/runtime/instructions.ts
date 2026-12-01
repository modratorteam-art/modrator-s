// Pure: resolves the instructions the runtime executes from the node rows of the running version.
// The owner's saved text wins; the built-in text is used only when a node's field is empty.
import { DEFAULT_INSTRUCTIONS } from "@/core/architecture/content";
import { ORDER_EXTRACT } from "./order";

export type RuntimeNode = keyof typeof DEFAULT_INSTRUCTIONS;
export const RUNTIME_NODES = Object.keys(DEFAULT_INSTRUCTIONS) as RuntimeNode[];
export interface NodeInstructionRow { node_code: string; ai_instructions: string | null }

/** Fixed contracts appended in code after the editable text, so no edit can remove them. */
export const A02_CONTRACT = `أعد JSON فقط بهذه الصيغة دون أي نص آخر: {"intent":"product_inquiry|purchase|order_status|complaint|shipping|greeting|other","confidence":0-1,"product":"..."|null}`;
export const FACTS_GUARD = `قاعدة ثابتة لا تتغير: لا تذكر أي سعر أو رقم أو هاتف أو مدة توصيل أو وعد غير موجود حرفيًا في "الحقائق"، ولا تخترع منتجات. اكتب النص الموجه للعميل فقط.`;
const FIXED: Record<RuntimeNode, string> = { A02: A02_CONTRACT, F03: FACTS_GUARD, G06: ORDER_EXTRACT, K17: `${FACTS_GUARD}\nعندما يطلب العميل الشراء، لا تطلب منه تكرار رغبته بعبارات مثل «لو عايز تطلب قولي». اجمع البيانات الناقصة فقط ولا تدّع إنشاء الطلب قبل وجود نتيجة حفظ حقيقية.` };

export interface ResolvedInstructions { text: Record<RuntimeNode, string>; source: Record<RuntimeNode, "node" | "default"> }

export function resolveInstructions(rows: NodeInstructionRow[] | null | undefined): ResolvedInstructions {
  const saved = new Map((rows ?? []).map((r) => [r.node_code, (r.ai_instructions ?? "").trim()]));
  const text = {} as Record<RuntimeNode, string>; const source = {} as Record<RuntimeNode, "node" | "default">;
  for (const code of RUNTIME_NODES) {
    const own = saved.get(code) ?? "";
    source[code] = own ? "node" : "default";
    text[code] = `${own || DEFAULT_INSTRUCTIONS[code]}\n\n${FIXED[code]}`;
  }
  return { text, source };
}
