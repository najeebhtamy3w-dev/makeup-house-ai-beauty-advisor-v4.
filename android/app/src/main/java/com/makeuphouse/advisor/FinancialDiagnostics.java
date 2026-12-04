package com.makeuphouse.advisor;

import java.util.Locale;

final class FinancialDiagnostics {
 private FinancialDiagnostics(){}
 static String explain(String code){
  if(code==null)return null;
  switch(code){
   case "AI_TEST_WINDOW_EXPIRED": return "انتهت نافذة الاختبار الزمنية. هذه الرسالة لا تعني نفاد الدولار.";
   case "AI_TEST_AUTHORIZATION_UNAVAILABLE": return "تفويض الاختبار المدفوع غير متاح؛ لا يمكن إرسال السؤال.";
   case "LOCAL_BUDGET_EXHAUSTED": return "نفد الرصيد المتاح في السجل المحلي.";
   case "PROVIDER_BUDGET_EXHAUSTED": return "لا يوجد رصيد متاح على مفتاح OpenRouter.";
   case "LOCAL_WORST_CASE_EXCEEDS_BALANCE":
   case "PROVIDER_WORST_CASE_EXCEEDS_BALANCE": return "يوجد رصيد، لكنه أقل من الحد الأعلى المحسوب لهذا الطلب.";
   case "WORST_CASE_EXCEEDS_BUDGET": return "الحد الأعلى لتكلفة هذا الطلب يتجاوز مخصص الطلب الواحد.";
   case "LOCAL_BUDGET_HELD": return "جزء من الرصيد محجوز لطلبات جارية أو غير محسومة.";
   case "LOCAL_BUDGET_RECONCILIATION_REQUIRED":
   case "SETTLEMENT_VERIFICATION_REQUIRED": return "تعذّر إثبات تسوية الميزانية؛ راجع التشخيص المالي قبل الإعادة.";
   case "PROVIDER_COST_UNCERTAIN": return "تكلفة الطلب غير مؤكدة؛ بقي الحجز ولم تُكرر المحاولة.";
   case "PROVIDER_HTTP_429": return "أعاد OpenRouter رمز 429؛ السبب التفصيلي غير مؤكد. بقي الحجز حتى التحقق.";
   case "LOCAL_BUDGET_ADMISSION_CHANGED": return "تغيّر الرصيد أو الحجوزات أثناء فحص الطلب.";
   case "LOCAL_BUDGET_UNAVAILABLE": return "تعذّر التحقق من إعدادات الميزانية المحلية.";
   case "KEY_BUDGET_UNVERIFIED":
   case "PROVIDER_PREFLIGHT_UNAVAILABLE": return "تعذّر التحقق من ميزانية المزود أو شروط الإرسال الآمن.";
   default: return null;
  }
 }
 static String usd(long micro){return micro<0?"غير متاح":String.format(Locale.ROOT,"$%d.%06d",micro/1000000,micro%1000000);}
}
