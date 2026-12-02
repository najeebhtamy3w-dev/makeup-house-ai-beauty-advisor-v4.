package com.makeuphouse.advisor;
import org.junit.Test;
import static org.junit.Assert.*;
public class WhatsAppTargetTest {
 private final String phone="+967712345678";
 @Test public void preservesArabicMessageAndRecipient(){WhatsAppTarget target=WhatsAppTarget.parse("https://wa.me/967712345678?text=%D9%85%D8%B1%D8%AD%D8%A8%D8%A7%20%26%20care",phone);assertEquals("مرحبا & care",target.message);assertEquals(phone,target.phone);}
 @Test public void rejectsWrongRecipientsAndDestinations(){for(String value:new String[]{"https://wa.me/967712345679?text=x","https://evil.example/967712345678?text=x","http://wa.me/967712345678?text=x","https://user@wa.me/967712345678?text=x","https://wa.me:443/967712345678?text=x","https://wa.me/967712345678?text=x#fragment"}){try{WhatsAppTarget.parse(value,phone);fail(value);}catch(IllegalArgumentException expected){}}}
 @Test public void rejectsAmbiguousQueriesAndEmptyText(){for(String value:new String[]{"https://wa.me/967712345678?text=x&text=y","https://wa.me/967712345678?text=","https://wa.me/967712345678/?text=x","https://wa.me/%39%36%37%37%31%32%33%34%35%36%37%38?text=x"}){try{WhatsAppTarget.parse(value,phone);fail(value);}catch(IllegalArgumentException expected){}}}
 @Test public void reviewedTargetMustMatchLatestRecipientAndText(){WhatsAppTarget reviewed=WhatsAppTarget.parse("https://wa.me/967712345678?text=old",phone);assertTrue(reviewed.sameRecipientAndMessage(WhatsAppTarget.parse("https://wa.me/967712345678?text=old",phone)));assertFalse(reviewed.sameRecipientAndMessage(WhatsAppTarget.parse("https://wa.me/967712345679?text=old","+967712345679")));assertFalse(reviewed.sameRecipientAndMessage(WhatsAppTarget.parse("https://wa.me/967712345678?text=changed",phone)));}
}
