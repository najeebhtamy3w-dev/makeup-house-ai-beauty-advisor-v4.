package com.makeuphouse.advisor;

import org.junit.Test;
import static org.junit.Assert.*;

public class InventoryExpiryInputTest {
 @Test public void blankIsUnknown(){
  assertNull(InventoryExpiryInput.parse(""));
  assertNull(InventoryExpiryInput.parse(" \t "));
 }
 @Test public void leavesValidIsoDateUnchanged(){
  assertEquals("2026-12-03",InventoryExpiryInput.parse(" 2026-12-03 "));
  assertEquals("2000-02-29",InventoryExpiryInput.parse("2000-02-29"));
 }
 @Test public void normalizesArabicDigitsWithoutChangingDateOrder(){
  assertEquals("2028-02-29",InventoryExpiryInput.parse("٢٠٢٨-٠٢-٢٩"));
  assertEquals("2026-12-03",InventoryExpiryInput.parse("۲۰۲۶-۱۲-۰۳"));
 }
 @Test public void rejectsImpossibleCalendarDates(){
  for(String raw:new String[]{"2025-02-29","1900-02-29","2026-04-31","2026-00-12","2026-13-01","٢٠٢٦-١٢-٠٠"})
   assertThrows(raw,IllegalArgumentException.class,()->InventoryExpiryInput.parse(raw));
 }
 @Test public void rejectsAmbiguousOrNonContractDateFormats(){
  for(String raw:new String[]{"03/12/2026","2026-2-03","2026-12-03T00:00:00Z","+02026-12-03","٢٠٢٦/١٢/٠٣","2026- 12-03","２０２６-１２-０３"})
   assertThrows(raw,IllegalArgumentException.class,()->InventoryExpiryInput.parse(raw));
 }
}
