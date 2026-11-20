import { Label } from "@/components/ui/label";

type Kind = "services" | "ecommerce";
const OPTIONS: { id: Kind; label: string; hint: string }[] = [
  { id: "services", label: "أقدّم خدمات", hint: "مواعيد وحجوزات" },
  { id: "ecommerce", label: "أبيع منتجات", hint: "طلبات وشحن" },
];

/** One-time choice of business nature; it can't be changed later. */
export function BusinessKindPicker({ value, onChange }: { value: Kind | ""; onChange: (k: Kind) => void }) {
  return (
    <div className="space-y-2">
      <Label>طبيعة نشاطك</Label>
      <div className="grid grid-cols-2 gap-2">
        {OPTIONS.map((o) => (
          <button key={o.id} type="button" onClick={() => onChange(o.id)} aria-pressed={value === o.id}
            className={`rounded-lg border p-3 text-start ${value === o.id ? "border-brand bg-brand/10" : ""}`}>
            <p className="text-sm font-semibold">{o.label}</p>
            <p className="text-xs text-muted-foreground">{o.hint}</p>
          </button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">لا يمكن تغيير هذا الاختيار لاحقًا.</p>
    </div>
  );
}
