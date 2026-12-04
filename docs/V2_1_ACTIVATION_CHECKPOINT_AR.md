# V2.1 — نقطة تفعيل Preview

المصدر المستعاد: 1cecc987b3a9cdf7da8da013b89a1181274f0a42، Tree a05144976323a57580333dc42abf6b0e025bd4ad. طابقت بصمات الحزمة ونجح fsck، ونُشر التاريخ نفسه على integration/unified-v4-remediation دون تغيير الفروع الأصلية. نُقل التاريخ بواسطة GitHub Actions على فرع تشغيلي مستقل activation/unified-v21-history-import؛ لا force push.

Preview: https://integration-unified-v4-remedi-makeup-house-ai-beauty-advisor-v4.najeeb-htamy3w.workers.dev
Health HTTP200؛ auth/status يعمل، لكن migration reports كانت SKIPPED/NON_TARGET_BRANCH بسبب استهداف الفرع القديم. الإصلاح الوحيد الحالي ينقل PREVIEW_AUTH_TARGET.branch إلى الفرع الموحد مع ثبات حساب Cloudflare وPreview D1 ورفض Production. نجح 49/49 من اختبارات migration/storage المرتبطة؛ لم تُعد اختبارات576 المحلية لمجرد الاستعادة.

OpenRouter: الدخول للوحة نجح؛ مفتاح MAKEUP HOUSE AI BEAUTY ADVISOR V4 يعرض Limit1USD وReset=N/A وTotal usage0، لكن BYOK لا يُحتسب في الحد. كل77مزودًا في صفحةBYOK يعرضNot configured. Response Healing وPareto Router معطلان؛ Prevent overrides للبحث وPDF=false. لا يعني ذلك اجتياز عقد الإثبات البرمجي؛ PLUGIN_SETTINGS_UNVERIFIED لم يُتجاوز، ولا طلب مدفوع أو APK.

التالي: إتمام ترحيلاتPreview0100/0101 منBuildالموثوق، تثبيتPrivateR2المعزول، إثباتkey metadata/BYOK/plugin وعقدالسعرقبلأيpaiddispatch، ثم smoke/50سيناريوضمن1USD. لاProductionولاعملاءحقيقيون.
