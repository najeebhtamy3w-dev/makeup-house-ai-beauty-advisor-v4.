# V2.1 — نقطة استئناف التفعيل الفعلي

## المصدر والحفظ

استعيدت الحزمة المعتمدة بعد فحص ZIP وSHA-256 وGit fsck. نُشر التاريخ الكامل بنفس Commit `1cecc987b3a9cdf7da8da013b89a1181274f0a42` وTree `a05144976323a57580333dc42abf6b0e025bd4ad` على `integration/unified-v4-remediation` دون تغيير main أو فرع Work الأصلي. استُخدم فرع تشغيلي `activation/unified-v21-history-import` لاستيراد Git Bundle المتحقق من بصمته عبر صلاحيات GitHub Actions، دون force push أو إعادة إنشاء تاريخ Dot.

## ما نُفذ فعليًا

- عُدّل استهداف أداة ترحيل Preview إلى الفرع الموحد مع ثبات حساب Cloudflare ومعرّف قاعدة الاختبار ورفض قاعدة الإنتاج.
- أثبت التشغيل أن 0100 والترحيلات السابقة مطبقة أصلًا؛ لم تُعد. طُبق 0101 بعد حفظ checkpoint، وأعادت المراجعة APPLIED_AND_VERIFIED.
- أنشئ مخزن `mh-beauty-v4-preview-images` بعد التحقق من غياب مخزن اختبار سابق. Public Access معطل، وIMAGES مربوط به ضمن previews فقط؛ الإنتاج محفوظ.
- نجح اختبار R2 حقيقي بمنتج وصورة اصطناعيين: رفع، قراءة مأذونة، مطابقة البايتات، رفض المجهول401، منع التكرار، ثم حذف صورة الاختبار فقط. المنتج الاصطناعي بقي rejected ولم يدخل التوصيات.
- فُصلت أخطاء النقل/استجابة JSON عن فشل المصادقة دون كشف بيانات المفتاح أو محتوى الرد.
- حُدد السبب الجذري لفشل OpenRouter: تاريخ التوافق2026-11-30 لا يفعّل redirect:error دون `fetch_redirect_error`. أضيف العلم فقط مع الإبقاء على منع التحويلات؛ توثيق المصدر: https://developers.cloudflare.com/changelog/post/2026-11-28-fetch-redirect-error/
- نجح بعد ذلك GET metadata الموثق إلى OpenRouter؛ المزود أكد حد1USD والمتبقي1USD والاستهلاك0 وreset=null. هذا اتصال metadata وليس تشغيل GPT.

## النتائج المثبتة

Preview: https://integration-unified-v4-remedi-makeup-house-ai-beauty-advisor-v4.najeeb-htamy3w.workers.dev

Health200؛ دخول مدير التطبيق200؛ D1/R2 كلاهما true. أحدث كود متحقق عند إعداد هذا السجل `e7f0cb3e281d02f2771ba817cc3a7b07d96fbd5b`. Backend CI47261110368:579/579، fail/skip/cancel=0؛ Workers Check success. اختبارات التغيير المحلي المرتبطة: migration/storage49/49 وprovider/budget25/25. لم تُعد اختبارات Android52 أوFocusedV10 الأصلية لمجرد الاستعادة، ولم يُبن APK.

الأدلة المنقحة في `docs/evidence/V2_1_PREVIEW_ACTIVATION.json`، وسجلات الاختبارات المستهدفة في `docs/evidence/`.

## المانع الحالي والخطوة التالية

قيمة `include_byok_in_limit` الحية false، ولذلك يرفض حارس الطلب KEY_BUDGET_UNVERIFIED. واجهة تحرير المفتاح المعتادة لا تعرض تغيير هذه القيمة، وواجهة PATCH الرسمية تتطلب Management API Key. جُهز طلب في صفحة OpenRouter الرسمية للمفتاح المخصص وحده، بجسم `{"include_byok_in_limit":true}`، دون تعديل الحد أو دوريته أو قيمة المفتاح. لم يُرسل الطلب لغياب صلاحية الإدارة اللازمة. لا توضع مفاتيح إدارة المزود في APK أو Git أو تقارير، ولا حاجة لمنح التطبيق هذا المفتاح الإداري.

الرابط الرسمي: https://openrouter.ai/docs/api/api-reference/api-keys/update-an-api-key?playground=open

بعد تدخل المالك الآمن: أعد قراءة metadata فقط؛ ثم استكمل عقد إثبات عدم فرض plugins/BYOK وتسعير الطلب النصي. سجل endpoints الفعلي يختلف عن fixtures القديمة، فلا يُفترض أن مجرد تغيير BYOK يفتح بوابة الدفع. الصور وembeddings غير المثبتة تظل محظورة؛ يستمر الرجوع المعجمي القائم. لا owner-boolean bypass ولا رفع سقف الإنفاق.

بعد اجتياز الحماية المالية فقط: تجهيز fixtures اصطناعية مأذونة، smoke حقيقي ثم مجموعة50 وفق الرصيد؛ Critical100% وGeneral90% على الأقل. بعدها فقط Compile/Lint ثم APK Debug مستقل Preview وفق بوابات المالك. حتى الآن GPT requests=0، إنفاقAI=0USD، القبول الحي NOT TESTED، APK لم يُبن، ولا نشر Production.

بيانات مدير التطبيق ورمز الجلسة محفوظة خارج Git؛ أجاز المالك صراحة استعمالها لفحوص Preview دون عرضها. لا تُنسخ إلى حزمة أو تقرير. تُستأنف الخطوة من مانع الصلاحية المحدد، دون إعادة استيراد المصدر أو ترحيل سابق أو إعادة اختبار ناجح بلا تغيير.


## استئناف بعد تعديل المالك للمفتاح

نجح PATCH لدى المزود، ثم أثبت Preview عبر API أن includesByok=true وlimitMicro=1000000 وremainingMicro=1000000 وusageMicro=0 وreset=null. أصبحت أهلية السقف الأساسية true؛ هذا ليس إذن inference. فحص inventory توقف بـHTTP401 عند byok_configuration لأن واجهة BYOK تتطلب Management key.

أضيف اعتماد خادمي منفصل اختياري باسم OPENROUTER_MANAGEMENT_READ_KEY؛ يتحقق من is_management_key عبرGET/key ويستعمله فقط لقراءةGET/byok. لا يمرر مفتاح الإدارة إلى inference أو pricing أو الردود أو الكتابات. الاختبارات المستهدفة27/27PASS؛ لا طلب مدفوع. ينبغي إدخال Management Key من مستوىRead only كـSecret فيPreviewالموحد فقط، لا مفتاحRead and write ولا APK أو Git. يجب استكمال عقد plugins والأسعار بعد القراءة؛ لم تُفتح بوابةPLUGIN_SETTINGS_UNVERIFIED ولم يُدّع اكتمالها.


## استئناف بعد إضافة مفتاح القراءة

أكد المالك إضافة المفتاح. أثبت فحصPreview أن BYOKلميعديعيد401، ووصلالحارسلفحصmodelmetadata. ميتاداتاOpenRouterالفعليةتعيدmax_prompt_tokens=nullواسمmax_completion_tokensلبعضالمسارات؛صُححالمحلللاستعمالcontext_lengthالكاملحدًاأعلىمحافظًا،وللتعرفعلىتسميةحدالمخرجات. لمتُخفّضحدودالتكلفةأوتُستنتجtokensمنعددالحروف. الاختباراتالمستهدفة29/29PASS.

تبقىحقولالرسومالإضافيةrequest/imageغيرمصرحبهابصفرصراحةفيالـendpointالفعلية،وتوجدرسومweb_searchوcacheفيبعضالمسارات. لايفترضالغيابصفرًاولايفتحPLUGINS_SETTINGS_UNVERIFIED. يظلالإرسالالمدفوعمحظورًاحتىاستكمالدليلتسعيروفعالياتإضافاتقابلللاستخدامفيالحارس،بدونرفعالسقفأوتجاوزالحماية. مصدرالأسعارالفعليةGET/api/v1/models/openai/gpt-4.1-mini/endpointsوGET/api/v1/models،قراءاتعامةدونمفتاح. لاطلبمفاتيحإضافيةمنالمالكلهذهالمطابقةالبرمجية.


## V2.2 — معالجة التسعير والمانع المالي المتبقي

عولج عدم توافق التسعير مع API الفعلية: cap عشري مضبوط بدلاً من التقريب إلى دولار كامل لكل مليون Token، وحد الكلفة يحسب بالأعداد الصحيحة من نفس القيمة النصية المرسلة للمزود. pricing.input_cache_read المقبول لا يزيد عن prompt، ولا يضاف كرسم مستقل. الرسوم الشرطية/الكتابة المؤقتة/المجهولة غير المحكومة تبقى مرفوضة. غيابrequest/image لا يعامل كإثبات مجانية: max_price.request/image="0" يطلب من المزود رفض أي مسار برسوم غير صفرية لهذين البعدين؛ والطلب نصي حصريًا. هذا مطابق للمخطط العام الرسميOpenAPI الذي يعرّف max_price كقيم نصية مع request/image وحدود prompt/completion.

النموذجGPT4.1mini: سقفinput0.4USD/M وoutput1.6USD/M، حد كاملprompt1047576 وoutput512. أسوأ حالة419850microUSD لكلcall، و839700 لجولتين؛ حجز900000 ضمن السقف التراكمي1000000 نفسه، دون إنفاق أو رفع الميزانية.31/31من اختباراتprovider/budgetالمستهدفةPASS.

الإرسالمازالمحظورًاعندفحصالإضافات؛ لا يُحوّلنجاحخطةالتكلفةإلىpaidCallAllowed=trueقبلالدليل. فُحصOpenAPIالعام(135path):Workspaceيعرضdisabled_server_toolsولا يعرضeffectiveplugin/defaults/prevent-overrides؛OrganizationSettingsيعرضid/filtered-model-catalogفقط،ولامسارقراءةpluginsettingsموثق. مصدرالعقدوبصمتهوحقولهوميتاداتاالنموذجمحفوظةفيdocs/evidence/V2_2_PROVIDER_CONTRACT.json.

الشرطالمفقودبدقة: إثباتعدمفرضإضافةمدفوعةأوتوليدنماذجتابعةخارجحسابالمسارالنصيوقتالإرسال. مفتاحReadOnlyنجحفيBYOK؛لا حاجةلمفاتيحأخرىلحلهذاالنقصفيعقدالمزوّد. الإجراءاللازم: عقدموثقمنOpenRouterلقراءةالإضافاتالفعالةونوعقفلها،أوتصميمإثباتإداريبديلمعتمدصراحةيتحققمنالمصدروالحداثةوالنطاقدونإسقاطالسقف. لافتحبوابةبـbooleanولاطلبمدفوعلتجربةحظالميزانية. AI_ENABLEDيبقىfalse،والصور/embeddingsمؤجلتان،والاسترجاعالمعجميالقائممحفوظ.
