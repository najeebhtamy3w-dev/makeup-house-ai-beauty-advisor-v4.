# PURE_GPT_BASELINE — جرد التحييد V11.0

## التشغيل والرجوع من التطبيق الحالي
ابدأ محادثة جديدة دون عميل أو منتجات أو صور، ثم أرسل أحد أمري التحكم:
- `/baseline single`: السؤال الحالي فقط.
- `/baseline multi`: السؤال الحالي مع آخر ثلاثة أزواج كاملة من رسائل المحادثة نفسها.
- `/baseline integrated`: جلسة جديدة للمسار المتكامل الأصلي. بدء محادثة جديدة عادية دون أمر يعيد المسار الأصلي كذلك.

رسالة تفعيل الوضع رسالة تحكم محلية في الخادم، تكلفتها صفر وليست جواب GPT. لا تدخل رسائل التحكم في سجل النموذج. استخدم محادثة جديدة لكل تجربة حتى لا تختلط الرسائل المرئية القديمة بالسياق الجديد. يمكن الإيقاف العام فورًا بإلغاء PURE_GPT_BASELINE_ENABLED في Preview؛ لم نحذف أو نعطل أي وحدة من المسار الأصلي.

## المسار الفعلي
`Android POST /v1/advisor → auth + dev isolation → handlePureBaseline → atomic lifetime reservation → guardedProviderTransport → current key/BYOK/endpoints/plugin proof → OpenRouter same model → raw message.content → cost settlement → Android answer`.

لا System Message حتى لو فارغة، ولا JSON داخل سؤال المستخدم، ولا tools أو tool_choice أو response_format في الطلب. جواب answer يساوي محتوى النموذج حرفيًا؛ claims/limitations/evidence مصفوفات نقل فارغة لتوافق Android فقط، وليست قالبًا يفرض على GPT أو يعيد صياغته. الرد غير المكتمل أو الكلفة المجهولة خطأ ظاهر دون Fallback. Native provider safety يبقى من سلوك النموذج نفسه؛ لا توجد تعليمات لتجاوزه.

## طريقة التحييد المشتركة
كل ما يلي مُحيّد **بالتجاوز البنيوي**: يوجّه معرف جلسة pure-* إلى pure-gpt-baseline.mjs بدل handleAdvisor. تبقى الملفات والبيانات والأعلام الأصلية دون حذف. الرجوع إلى integrated يعيد المسار كاملًا. لم نضف مفاتيح تفعيل فردية جديدة ولم ننفذ إعادة دمج.

| النظام | الوظيفة وموضع التدخل الأصلي | الملفات/الدوال والاعتماديات | الاختبار المنفرد ثم التراكمي لاحقًا | التأثير المحتمل، غير المثبت حاليًا |
|---|---|---|---|---|
| سياسة المجال وقالب الاستشارة | System Prompt قبل GPT، إجبار JSON وتحديد النص العام | policy.mjs:DOMAIN_POLICY؛ advisor.mjs:handleAdvisor/generation | policy/scientific-output fixtures؛ ثم مقارنة الطلب الخام قبل/بعد إضافة السياسة فقط | يقيد المجال/الشكل؛ يزيد الرموز وقد يغير الاستيضاح |
| تعليمات التخصص | إدراج اختصاصات مختارة وorchestrator/safety/review/evidence دائمًا | specialist-roles.mjs:specialistInstructions/specialistRoles؛ يعتمد selected specialties | فحص النص الناتج ثم تمرير التخصص وحده في harness؛ لا تشغيل حي هنا | توجيه الانتباه أو تقييد الإجابة، تكلفة سياق |
| Intent/Dialogue routing | استنتاج المتابعة والتصحيح والتخصص والأدوات المفضلة | dialogue-focus.mjs:dialogueFocus/requiresProductReselection/refersToPastPhoto؛ scientific.mjs:normalizeArabicForRouting | dialogue-focus/scientific-context fixtures ثم مجموعة متابعات مضبوطة | قد يحسن الإحالات أو يفرض تفسيرًا خاطئًا |
| قواعد السياق العلمي | تغيير السياق عند تبديل الموضوع وتعليمات المخاطر | scientific.mjs:activeConversation/isTopicReset/scientificInstructions | scientific-context tests ثم إعادة نفس المحادثة مع هذه الطبقة فقط | قد يقطع سياقًا مفيدًا أو يضيف قيودًا |
| Orchestrator/التخطيط والوكلاء | ترتيب الأدوات وتعدد الجولات ومنع التكرار | agent-loop.mjs:runAgentLoop؛ semantic-tools.mjs:availableSemanticTools/executeSemanticTool؛ openrouter.mjs:generateRouter | agent-loop/agentic-v7/scoped-tool-transcript tests ثم طبقة واحدة إضافية في harness | زيادة إمكانات الأدوات مع جولات وزمن وكلفة واحتمال تعارض |
| قوالب أدوات Native | أوصاف/schema ومخرجات الأدوات تدخل messages | semantic-tools.mjs:semanticTools؛ المنفذات المرتبطة | تحقق العقود بعزل DB/fetcher ثم تدفق أداة واحد | سياق إضافي وربط مصادر؛ لا أدوات في baseline |
| ذاكرة العميل الدائمة | استدعاء قيم ملف/تصحيحات وحساسيات قبل GPT | customer-memory.mjs:retrieveCustomerMemory؛ customer-context.mjs:customerContext؛ customer-authorization.mjs | memory/consent/isolation fixtures ثم سجل اصطناعي واحد | تخصيص أو سياق قديم؛ بيانات شخصية محتملة؛ baseline يرفض customerId |
| استرجاع المحادثات الطويلة | بحث تصحيحات/رسائل أقدم وإدراج recalledEarlierUserTurns | conversation-recall.mjs:recallRelevantTurns؛ hybrid-recall.mjs:hybridRecall | conversation-recall/hybrid-recall tests ثم نفس الحوار | يستعيد معلومات أو يلوث السياق؛ لا استرجاع في baseline |
| Hybrid RAG وEmbeddings/Re-ranking | ترتيب المعرفة والأدلة والمكونات قبل الإدخال | knowledge-hybrid.mjs:retrieveHybridKnowledge؛ embedding-provider.mjs:embedTexts؛ evidence-ranking.mjs:rankScientificEvidence؛ ingredient-ranking.mjs:rankIngredientContext؛ vector-retrieval.mjs | وحدات الترتيب/SQLite والـvectors؛ ثم مصدر واحد في كل تجربة | قد يحسن الدليل أو يسترجع غير الملائم؛ زمن ونداءات embedding |
| حقن الأدلة والمكونات/التعارضات | إعداد evidence/ingredients/conflicts في context JSON | knowledge.mjs:retrieveEvidence؛ ingredient-context.mjs:ingredientContext؛ evidence-conflict.mjs:detectEvidenceConflicts | scientific-comparison/ingredient fixtures ثم سجل معتمد واحد | تأصيل أو تقييد زائد، زيادة السياق |
| المعرفة العامة المخزنة | إضافة سجلات مكونات خلفية | general-knowledge.mjs:discoverGeneralKnowledge؛ ingredient_knowledge | general-agent/knowledge-hybrid tests ثم مقارنة مصدر واحد | تغطية أو انحياز قاعدة ناقصة |
| Knowledge Graph | علاقات منتج/مكون/دليل من أداة | knowledge-graph.mjs؛ semantic tool get_selected_knowledge_graph | knowledge-graph tests ثم أداة واحدة | علاقات مفيدة أو ضوضاء؛ استعلامات وسياق |
| Deep Research | بحث عام خارجي وخرائط أدلة | research.mjs؛ multisource-research.mjs؛ research_evidence_map/search_scientific_literature داخل semantic-tools | fetch fixtures ومصادر مصطنعة ثم مصدر فعلي مأذون واحد | معلومات أحدث أو أدلة غير مراجعة وزمن شبكة |
| Analysis Cache | إعادة استخدام تحليل منتج حسب الإصدار/الدليل | analysis-cache.mjs:retrieveAnalyses/evidenceFingerprint | cache invalidation fixtures ثم منتج واحد | يقلل الكلفة أو يكرر تحليلًا قديمًا |
| الملاءمة العلمية | تقييم ملف العميل/الحساسية قبل النموذج وتعديل النتيجة بعده | individual-suitability.mjs:assessIndividualSuitability/enforceIndividualSuitability؛ cosmetic-context-assessment.mjs | suitability/safety fixtures ثم نفس الحالة | أمان وتخصيص أو استيضاح زائد؛ لا ملف عميل في baseline |
| مراجعة/إعادة صياغة المخرج | تحقق JSON/claims، إسناد أسماء المنتجات، تطبيق تحذيرات/تعارضات | scientific-output.mjs:validateScientificOutput/groundNamedProductProse؛ advisor-orchestration.mjs:scientificReviewContext/applyScientificReview | scientific-output/scientific-comparison fixtures ثم نفس raw output | يمنع ادعاءات أو يغيّر/يرفض جوابًا جيدًا؛ لا يعمل في baseline |
| الروتين | تجهيز شروط الروتين وفك قالب الروتين ومراجعته | advisor-routine-preview.mjs:createAdvisorRoutinePreview/unfoldAdvisorDraft؛ routine tools | ai-routines/routines tests ثم خطة اصطناعية | يساعد التسلسل أو يفرض قالبًا؛ baseline لا يولد سجل روتين |
| تأكيد الصورة/اختيار المنتج | حل proposal وversion ثم إضافة confirmedPhoto/selected products | vision-consultation.mjs:confirmedVisionIdentity/checkVisionGuard؛ policy.mjs:verifiedProducts | vision scope/consent fixtures ثم صورة اصطناعية | يربط الهوية أو يقيّد سياقًا؛ baseline نصي يرفض الصور/المنتجات |
| مسار التوضيح المحلي | جواب حتمي عند رفض المنتج/الإشارة لصورة سابقة دون GPT | advisor.mjs:localClarification/reselect، dialogue-focus.mjs | product reselection fixtures ثم نفس السؤال | قد يمنع التخمين أو يحل محل GPT؛ baseline لا يستعمله |
| ضغط/تعبئة سياق الأدوات | حذف نتائج اختيارية وحفظ الحرج حسب حد السياق | agent-loop.mjs:fitTranscript/criticalResult؛ openrouter.mjs:fitsRouterToolTranscript | agent transcript safety fixtures ثم حالات طويلة | يحفظ السلامة أو يفقد معلومات؛ baseline يحتفظ بأزواج نصية كاملة فقط |

## جرد الاختصاصات السبعة عشر
الجميع يتشاركون GPT نفسه، وليسوا17نموذجًا. الجدول يحدد منافذ التدخل المرتبطة بهم في المصدر، ولا يمنح حكم اكتمال لقدراتهم.
جميع تعليمات الأدوار في specialist-roles.mjs، والأدوات التنفيذية في semantic-tools.mjs والمنفذات المستوردة منه؛ جميعها غير مستدعاة في baseline.

| التخصص | مفتاح الدور | المنافذ المحيدة |
|---|---|---|
| Skin | skin | assess_cosmetic_context(domain=skin)، review_cosmetic_options، تقييم الملاءمة |
| Hair | hair | assess_cosmetic_context(domain=hair)، review_cosmetic_options |
| Scalp | scalp | assess_cosmetic_context(domain=scalp)، قواعد الإحالة والسياق |
| Ingredient | ingredients | lookup_verified_ingredient، inspect_ingredient_knowledge، find_ingredient_identity_candidates |
| Formulation | formulation | inspect_selected_formulation، check_ingredient_interactions |
| Product Intelligence | product | search_verified_products، read_confirmed_product |
| Product Comparison | comparison | compare_selected_products، assess_selected_evidence |
| Routine | routine | prepare_routine_review، createAdvisorRoutinePreview |
| Safety | safety | suitability/interaction precautions، تعليمات scientificInstructions |
| Evidence Verification | evidence | review_selected_product_evidence، read_reviewed_evidence_brief |
| Deep Research | research | search_scientific_literature، research_evidence_map |
| Global Knowledge | global | search_general_knowledge، discoverGeneralKnowledge |
| Inventory | inventory | check_local_availability |
| Multimodal Vision | vision | confirmedVisionIdentity؛ لا صور مرسلة في baseline |
| Persistent Memory | memory | retrieve_customer_memory، retrieveCustomerMemory |
| Scientific Review | review | applyScientificReview، validateScientificOutput |
| Master Orchestrator | orchestrator | dialogueFocus، runAgentLoop، ترتيب الأدوات وتنسيقها |

## ما بقي مفعلًا عمدًا
المصادقة والتحقق مجددًا من الجلسة/الإلغاء، دور مدير الاختبار، منع Production، عزل سجل المحادثة بالموظف، منع ملفات العملاء والصور والمنتجات في baseline، ورفض المدخل المحتوي على بيانات اتصال بدل إعادة صياغته. سقف1USD غير المتجدد، الحجز السابق الذري، حجز التكلفة المجهولة، التسوية الأصلية، no-auto-retry، المهلة45ثانية، النموذج نفسه، وقراءات المزود والمفتاح وBYOK والتسعير والإضافات الصريحة المعطلة باقية. هذه حواجز بنية وأمان وليست استدلالًا بديلًا.

## حدود القياس
- baseline: استدعاء واحد، output limit1024؛ المسار المتكامل السابق limit512 وجولتان عند الأدوات. يجب تسجيل هذا الفرق وعدم نسبة اختلاف طول الإجابة إلى الوكلاء وحدهم. لا ادعاء A/B مضبوط بالكامل.
- سجل المحادثة القصير محفوظ في جداول الاستشارات/الرسائل الحالية لتوافق التطبيق والتدقيق. ليس ذاكرة عميل، ولا يُسترجع عبر المحادثات. Single يحفظ سجل التجربة لكنه لا يرسله للنموذج، وMulti يأخذ ثلاثة أزواج فقط دون تلخيص أو قص الرسائل.
- وحدة التحييد والرجوع متاحة الآن؛ الاختبارات التراكمية المستقبلية خطة موثقة فقط، وليست إعادة تفعيل منفذة. لا نبدأها قبل قرار المالك.
- التقييم النوعي والسرعة والكلفة الفعلية يحتاجان النتائج الحية وتقييم المالك؛ لا نقرر مسبقًا أن إزالة المكونات تحسن الذكاء.
