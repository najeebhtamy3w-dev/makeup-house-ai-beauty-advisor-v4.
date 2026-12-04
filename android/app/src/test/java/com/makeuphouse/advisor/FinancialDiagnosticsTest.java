package com.makeuphouse.advisor;
import org.junit.Test;
import static org.junit.Assert.*;
public class FinancialDiagnosticsTest {
 @Test public void reasonsDoNotConfuseExpiryFundsAndProvider429(){
  assertNotEquals(FinancialDiagnostics.explain("AI_TEST_WINDOW_EXPIRED"),FinancialDiagnostics.explain("LOCAL_BUDGET_EXHAUSTED"));
  assertNotEquals(FinancialDiagnostics.explain("PROVIDER_HTTP_429"),FinancialDiagnostics.explain("PROVIDER_BUDGET_EXHAUSTED"));
  assertNotEquals(FinancialDiagnostics.explain("LOCAL_BUDGET_HELD"),FinancialDiagnostics.explain("SETTLEMENT_VERIFICATION_REQUIRED"));
  assertNull(FinancialDiagnostics.explain("arbitrary-provider-body"));
 }
 @Test public void currencyIsExactToMicroDollars(){
  assertEquals("$0.000936",FinancialDiagnostics.usd(936));
  assertEquals("$1.000000",FinancialDiagnostics.usd(1000000));
  assertEquals("غير متاح",FinancialDiagnostics.usd(-1));
 }
}
