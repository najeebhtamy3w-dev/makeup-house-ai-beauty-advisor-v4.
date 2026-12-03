package com.makeuphouse.advisor;
import java.util.Objects;

/** In-memory scope for user-confirmed handoffs. Never persisted or inherited. */
final class AdvisorUiScope {
 private static boolean id(String value){return value!=null&&value.matches("[A-Za-z0-9_-]{1,80}");}
 static final class Key {
  final String consultation,customer;
  final int generation;
  private Key(String consultation,String customer,int generation){this.consultation=consultation;this.customer=customer;this.generation=generation;}
  boolean canReviewRoutine(){return customer!=null;}
  @Override public boolean equals(Object value){return value instanceof Key&&generation==((Key)value).generation&&consultation.equals(((Key)value).consultation)&&Objects.equals(customer,((Key)value).customer);}
  @Override public int hashCode(){return Objects.hash(consultation,customer,generation);}
 }
 static Key key(String consultation,String customer,int generation){return id(consultation)&&(customer==null||id(customer))?new Key(consultation,customer,generation):null;}
 static final class Photo {
  final Key scope;final String proposalId,productId;final int revision;
  private Photo(Key scope,String proposalId,String productId,int revision){this.scope=scope;this.proposalId=proposalId;this.productId=productId;this.revision=revision;}
  boolean usableFor(Key active){return scope.equals(active);}
 }
 static Photo photo(Key scope,String proposalId,String productId,int revision){
  if(scope==null||!id(proposalId)||!id(productId)||revision<1)throw new IllegalArgumentException("Invalid photo handoff");
  return new Photo(scope,proposalId,productId,revision);
 }
 private AdvisorUiScope(){}
}
