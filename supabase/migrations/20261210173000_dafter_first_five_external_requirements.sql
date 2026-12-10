BEGIN;

UPDATE public.data_transfer_reference_items
SET external_requirements = CASE item_number
  WHEN 3 THEN 'تأكيد رسمي من Dafter بأن كل حدث order.status_changed يحمل installation_id ثابتًا ومشمولًا بتوقيع HMAC، أو تقديم مواصفات سر/مفتاح توقيع منفصل لكل تثبيت مع آلية تدويره والتحقق منه.'
  WHEN 4 THEN 'تأكيد ما إذا كان Dafter يرسل event_id أو مفتاح idempotency ثابتًا لكل تحديث، وتوضيح ضمانات ترتيب الأحداث وإعادة إرسالها، والاستجابات التي تعني قبولًا نهائيًا حتى لا ينتج عن timeout إنشاء طلب مكرر.'
  WHEN 5 THEN 'تأكيد إلزامية delivery_zone_id لكل طلب، والسلوك المعتمد للشحن الداخلي أو الاستلام من المتجر أو المنطقة غير الموجودة في كتالوج Dafter، والقائمة النهائية لحالات Dafter، والحقل الدقيق لرقم تتبع الشحنة أو المندوب، ومثال JSON معتمد لإنشاء الطلب وتحديث حالته.'
END
WHERE section = 'ours'
  AND item_number BETWEEN 3 AND 5
  AND coalesce(external_requirements, '') = '';

COMMIT;
