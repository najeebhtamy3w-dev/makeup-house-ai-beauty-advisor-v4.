package com.makeuphouse.advisor;
import org.junit.Test;
import static org.junit.Assert.*;
import java.io.ByteArrayInputStream;
import java.io.IOException;

public class ImageUploadPolicyTest {
 @Test public void contentSignatureDeterminesSupportedTypes(){
  assertEquals("image/jpeg",ImageUploadPolicy.mime(new byte[]{(byte)255,(byte)216,(byte)255,0}));
  assertEquals("image/png",ImageUploadPolicy.mime(new byte[]{(byte)137,80,78,71,13,10,26,10}));
  assertEquals("image/webp",ImageUploadPolicy.mime(new byte[]{'R','I','F','F',0,0,0,0,'W','E','B','P'}));
  assertNull(ImageUploadPolicy.mime("<svg/>".getBytes()));assertNull(ImageUploadPolicy.mime(new byte[]{(byte)255}));
 }
 @Test public void exactSourceLimitIsAllowed()throws Exception{assertArrayEquals(new byte[]{1,2,3},ImageUploadPolicy.readBounded(new ByteArrayInputStream(new byte[]{1,2,3}),3));}
 @Test(expected=IOException.class) public void unknownLengthSourceCannotExceedLimit()throws Exception{ImageUploadPolicy.readBounded(new ByteArrayInputStream(new byte[]{1,2,3,4}),3);}
 @Test(expected=IOException.class) public void emptyImageIsRejected()throws Exception{ImageUploadPolicy.readBounded(new ByteArrayInputStream(new byte[0]),4);}
 @Test public void geometryUsesVisionLimits(){assertTrue(ImageUploadPolicy.dimensions(64,64));assertTrue(ImageUploadPolicy.dimensions(4000,4000));assertFalse(ImageUploadPolicy.dimensions(4096,4096));assertFalse(ImageUploadPolicy.dimensions(63,100));assertFalse(ImageUploadPolicy.dimensions(5000,100));}
 @Test(expected=IOException.class) public void aggregateCannotExceedVisionLimit()throws Exception{ImageUploadPolicy.batch(3,ImageUploadPolicy.MAX_TOTAL_BYTES+1L);}
 @Test(expected=IOException.class) public void fourthImageIsRejected()throws Exception{ImageUploadPolicy.batch(4,100);}
}
