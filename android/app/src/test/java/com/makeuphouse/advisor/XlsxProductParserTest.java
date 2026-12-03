package com.makeuphouse.advisor;

import org.junit.Test;
import static org.junit.Assert.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.zip.*;

public class XlsxProductParserTest {
 private static final String NS="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
 private String cell(String ref,String text){return "<c r='"+ref+"' t='inlineStr'><is><t>"+text+"</t></is></c>";}
 private String headers(){StringBuilder b=new StringBuilder("<row r='1'>");String[] names={"name","brand","variant","barcode","ingredients"};for(int i=0;i<5;i++)b.append(cell(""+(char)('A'+i)+1,names[i]));return b+"</row>";}
 private String row(int n,String barcode){return "<row r='"+n+"'>"+cell("A"+n,"منتج لطيف")+cell("B"+n,"Brand")+cell("C"+n,"")+cell("D"+n,barcode)+cell("E"+n,"Aqua; Glycerin")+"</row>";}
 private Map<String,String> files(String rows){Map<String,String> f=new LinkedHashMap<>();f.put("xl/workbook.xml","<workbook xmlns='"+NS+"' xmlns:r='http://schemas.openxmlformats.org/officeDocument/2006/relationships'><sheets><sheet name='Products' sheetId='1' r:id='rId9'/></sheets></workbook>");f.put("xl/_rels/workbook.xml.rels","<Relationships xmlns='http://schemas.openxmlformats.org/package/2006/relationships'><Relationship Id='rId9' Type='http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet' Target='worksheets/products.xml'/></Relationships>");f.put("xl/worksheets/products.xml","<worksheet xmlns='"+NS+"'><sheetData>"+rows+"</sheetData></worksheet>");return f;}
 private byte[] zip(Map<String,String> files)throws Exception{ByteArrayOutputStream out=new ByteArrayOutputStream();try(ZipOutputStream zip=new ZipOutputStream(out)){for(Map.Entry<String,String> entry:files.entrySet()){zip.putNextEntry(new ZipEntry(entry.getKey()));zip.write(entry.getValue().getBytes(StandardCharsets.UTF_8));zip.closeEntry();}}return out.toByteArray();}
 private List<XlsxProductParser.Row> parse(Map<String,String> files)throws Exception{return XlsxProductParser.parse(new ByteArrayInputStream(zip(files)));}
 private void rejects(Map<String,String> files)throws Exception{try{parse(files);fail("Expected rejected workbook");}catch(IOException expected){assertFalse(expected.getMessage().isEmpty());}}
 @Test public void inlineArabicAndLeadingZeros()throws Exception{Map<String,String> f=files(headers()+row(2,"0012345678901"));List<XlsxProductParser.Row> rows=parse(f);assertEquals(1,rows.size());assertEquals("0012345678901",rows.get(0).barcode);assertEquals("منتج لطيف",rows.get(0).name);assertEquals(Arrays.asList("Aqua","Glycerin"),rows.get(0).ingredients);}
 @Test public void sharedStringsRichTextAndWorkbookRelationshipAreResolved()throws Exception{String rows=headers()+row(2,"0012345678901").replace(cell("A2","منتج لطيف"),"<c r='A2' t='s'><v>0</v></c>");Map<String,String> f=files(rows);f.put("xl/sharedStrings.xml","<sst xmlns='"+NS+"'><si><r><t>Gentle </t></r><r><t>cleanser</t></r></si></sst>");assertEquals("Gentle cleanser",parse(f).get(0).name);}
 @Test public void formulasNumericBarcodesAndFinancialColumnsAreRejected()throws Exception{rejects(files(headers()+row(2,"0012345678901").replace(cell("D2","0012345678901"),"<c r='D2'><v>12345678901</v></c>")));rejects(files(headers()+row(2,"0012345678901").replace("<is><t>منتج لطيف</t></is>","<f>HYPERLINK(&quot;https://test&quot;)</f><v>Product</v>")));rejects(files(headers().replace("ingredients","price")+row(2,"0012345678901")));}
 @Test public void duplicateBarcodesDuplicateCellsMissingHeadersAndWrongRowsAreRejected()throws Exception{rejects(files(headers()+row(2,"0012345678901")+row(3,"0012345678901")));rejects(files(headers()+row(2,"0012345678901").replace("</row>",cell("A2","Duplicate")+"</row>")));rejects(files(row(2,"0012345678901")));rejects(files(headers()+row(2,"0012345678901").replace("D2","D3")));}
 @Test public void externalEntitiesAndExternalWorksheetRelationshipsAreRejected()throws Exception{Map<String,String> f=files(headers()+row(2,"0012345678901"));f.put("xl/sharedStrings.xml","<!DOCTYPE sst [<!ENTITY x SYSTEM 'file:///etc/passwd'>]><sst xmlns='"+NS+"'><si><t>&x;</t></si></sst>");rejects(f);f=files(headers()+row(2,"0012345678901"));f.put("xl/_rels/workbook.xml.rels",f.get("xl/_rels/workbook.xml.rels").replace("Target='worksheets/products.xml'","TargetMode='External' Target='https://test/data.xml'"));rejects(f);}
 @Test public void rowAndUncompressedZipLimitsAreEnforced()throws Exception{StringBuilder rows=new StringBuilder(headers());for(int i=2;i<53;i++)rows.append(row(i,String.format(Locale.ROOT,"%013d",i)));rejects(files(rows.toString()));Map<String,String> f=files(headers()+row(2,"0012345678901"));char[] huge=new char[XlsxProductParser.MAX_BYTES+1];Arrays.fill(huge,'x');f.put("xl/extra.xml",new String(huge));rejects(f);}
 @Test public void missingWorksheetAndBadSharedStringIndexAreRejected()throws Exception{Map<String,String> f=files(headers()+row(2,"0012345678901"));f.remove("xl/worksheets/products.xml");rejects(f);f=files(headers()+row(2,"0012345678901").replace(cell("A2","منتج لطيف"),"<c r='A2' t='s'><v>999</v></c>"));rejects(f);}
}
