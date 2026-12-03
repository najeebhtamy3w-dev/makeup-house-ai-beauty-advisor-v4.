package com.makeuphouse.advisor;
import org.junit.Test;
import static org.junit.Assert.*;
public class AdvisorUiScopeTest {
 @Test public void explicitPhotoCannotCrossSessionCustomerOrLoginGeneration(){
  AdvisorUiScope.Key original=AdvisorUiScope.key("consult-a","customer-a",3);
  AdvisorUiScope.Photo image=AdvisorUiScope.photo(original,"proposal","product",4);
  assertTrue(image.usableFor(AdvisorUiScope.key("consult-a","customer-a",3)));
  assertFalse(image.usableFor(AdvisorUiScope.key("consult-b","customer-a",3)));
  assertFalse(image.usableFor(AdvisorUiScope.key("consult-a","customer-b",3)));
  assertFalse(image.usableFor(AdvisorUiScope.key("consult-a","customer-a",4)));
  assertFalse(image.usableFor(null));
 }
 @Test public void aBoundPhotoRequiresAnExistingConsultationAndAValidIdentity(){
  assertNull(AdvisorUiScope.key(null,"customer",1));
  assertThrows(IllegalArgumentException.class,()->AdvisorUiScope.photo(null,"proposal","product",1));
  assertThrows(IllegalArgumentException.class,()->AdvisorUiScope.photo(AdvisorUiScope.key("session",null,1),"../photo","product",1));
  assertFalse(AdvisorUiScope.key("session",null,1).canReviewRoutine());
  assertTrue(AdvisorUiScope.key("session","customer",1).canReviewRoutine());
 }
}
