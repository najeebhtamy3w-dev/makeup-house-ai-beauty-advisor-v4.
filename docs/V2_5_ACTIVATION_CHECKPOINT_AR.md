# نقطة استئناف V2.5 — 2026-12-04

## المنفذ
- استعيد فرع integration/unified-v4-remediation عند cb3cdf73ac2bf7b47cffb00bc13108708d510761 دون إعادة الأعمال السابقة.
- استعيدت جلسة مدير التطبيق من موضعها الخاص خارج Git؛ نجحت فحوص الإدارة HTTPS إلى Preview الموحد. لم تطبع بيانات الاعتماد أو الجلسة.
- الفحص الحالي: local spent=0، reserved=0، provider usage=0، remaining=1USD، limit=1USD، limit_reset=null، include_byok_in_limit=true.
- صحح مشغل القبول وعنوان Android وقائمة HTTPS المسموحة إلى Preview الموحد. بقيت Production والفروع الأصلية دون تغيير. لم يبن APK.
- أضيف تمييز تشخيصي غير سري لرفض مفتاح الإدارة management_identity عن رفض مفتاح الاستدلال key_metadata. الاختبار الموجه 26/26 PASS. لا تغيير في المصادقة أو شروط السماح بالإنفاق.

## موانع آنية
1. صفحة جلسة OpenRouter المستعادة وصلت إلى handshake للمصادقة، ورفضت سياسة المتصفح إتاحة التحكم/المشاهدة. لم يحاول التنفيذ تجاوزها أو استخراج الجلسة. لذلك لم يتجدد الإثبات الإداري للإضافات. آخر نافذة انتهت 05:40 UTC ولا يصح تمديدها دون تحقق حالي.
2. فحص الطلب المالي يعيد PROVIDER_METADATA_UNAVAILABLE، HTTP401، أثناء قراءة هوية المفتاح. مفتاح الاستدلال نجح في فحص ميزانية مجاور؛ بعد نشر 63d0a17 ثبت الرفض في operation=management_identity تحديدًا بتاريخ 08:14:28 UTC؛ نجح فحص مفتاح الاستدلال قبل ذلك. لا يثبت 401 وحده هل المفتاح منتهي أو ملغى أو غير صحيح.

## المطلوب التالي
- اكتمل تشخيص مصدر 401. طلب من المالك تحديث مفتاح الإدارة Read only في Secret Preview فقط. بعد إبلاغه، افحص الهوية مرة واحدة؛ لا تستدع النموذج قبل تجديد تحقق الإضافات والنافذة.
- إذا كان operation=management_identity، يلزم استعادة صلاحية OPENROUTER_MANAGEMENT_READ_KEY عبر Secret في Preview فقط؛ لا ترسل المفتاح في المحادثة ولا تضعه في Git، ولا تستخدم مفتاح كتابة لإجراء الاستدلال.
- تحقق إداري حالي من Web Search وPDF Inputs وResponse Healing وPareto Router وPrevent overrides وBYOK، ثم سجل نافذة محدودة جديدة دون تجديد ميزانية الدولار.
- استعد النص الاصطناعي عبر smokeQuestionHash المطابق في provider-test-window-record.mjs وسجل V2.3. لا تستبدل النص أو تضف بيانات حقيقية.
- شغل أول POST فعلي فقط عندما تصبح البوابة READY_FOR_SCOPED_TEST، ثم تحقق من receipts والنموذج والأدوات وusage.cost وتسوية الطلب، ولا تعد محاولة طلب ذي تكلفة غير محسومة.
- متابعة 50 سيناريو وفق السقف والبوابات السابقة؛ ملفات الذاكرة الاصطناعية غير مجهزة في نافذة V2.3، فلا تنسب نجاحها. لا APK قبل اجتياز بوابات القبول المعتمدة.

لا استدعاء GPT مدفوع في هذه الجولة؛ لا زيادة للميزانية، ولا نشر Production، ولا تعديل بيانات العملاء.

## تحقق النشر
- Backend CI للـCommit 63d0a17: 590/590 PASS؛ 0 FAIL/SKIP/CANCEL. Run: https://github.com/najeebhtamy3w-dev/makeup-house-ai-beauty-advisor-v4./actions/runs/47295544020
- Workers Builds check 144914528494: SUCCESS.
- Android compile/resources/unit/Lint دون APK: SUCCESS، Run: https://github.com/najeebhtamy3w-dev/makeup-house-ai-beauty-advisor-v4./actions/runs/47295543965

## استئناف V2.6
- أكد المالك تحديث OPENROUTER_MANAGEMENT_READ_KEY. الفحص الحي التالي نجح في هوية الإدارة وBYOK والتسعير؛ زال HTTP401.
- لا إنفاق ولا حجوزات؛ سقف المزود والمحلي USD1 دون تجديد.
- البوابة الحالية PLUGIN_SETTINGS_UNVERIFIED لأن نافذة V2.3 منتهية. حاولت أداة المتصفح فتح لوحة OpenRouter الحالية فرفضت سياسة الوصول التحكم/المشاهدة، ولم يحاول التنفيذ تجاوزها.
- المتبقي الذي يتطلب المالك: صور حالية لإعدادات Configure في Web Search وPDF Inputs وResponse Healing وPareto Router، مع إظهار Prevent overrides وحالة تفعيل الإضافتين الأخيرتين، دون أسرار. هذه أدلة إعدادات وليست طلب مفتاح جديد.
- لا تتجدد النافذة إلا بعد التحقق من الصور/لوحة مسموحة؛ ثم فحص READY_FOR_SCOPED_TEST واستدعاء النص الاصطناعي المحفوظ. لم يرسل طلب GPT ولم يبن APK في V2.6.
