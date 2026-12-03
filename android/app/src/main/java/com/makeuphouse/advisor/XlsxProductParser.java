package com.makeuphouse.advisor;

import java.io.*;
import java.nio.ByteBuffer;
import java.nio.charset.*;
import java.util.*;
import java.util.zip.*;
import javax.xml.parsers.*;
import org.xml.sax.*;
import org.xml.sax.helpers.DefaultHandler;

/** Bounded, text-only XLSX import. Formula values and numeric barcodes are never trusted. */
final class XlsxProductParser {
 static final int MAX_BYTES=2*1024*1024;
 private static final String SHEET_NS="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
 static final class Row {
  final String name,brand,variant,barcode;final List<String> ingredients;
  Row(String name,String brand,String variant,String barcode,List<String> ingredients){this.name=name;this.brand=brand;this.variant=variant;this.barcode=barcode;this.ingredients=Collections.unmodifiableList(new ArrayList<>(ingredients));}
 }
 static List<Row> parse(InputStream source)throws IOException {
  try {
   Map<String,byte[]> entries=new HashMap<>();int total=0,count=0;
   try(ZipInputStream zip=new ZipInputStream(new LimitedInputStream(source,MAX_BYTES))){
    ZipEntry entry;byte[] buffer=new byte[4096];
    while((entry=zip.getNextEntry())!=null){
     if(++count>100)throw invalid("ملف Excel يحتوي ملفات داخلية كثيرة");
     String name=entry.getName();if(name.startsWith("/")||name.contains("..")||name.contains("\\")||entries.containsKey(name))throw invalid("بنية Excel غير صالحة");
     ByteArrayOutputStream out=new ByteArrayOutputStream();int n;
     while((n=zip.read(buffer))!=-1){total+=n;if(total>MAX_BYTES||out.size()+n>MAX_BYTES)throw invalid("حجم Excel بعد الفك يتجاوز 2MB");out.write(buffer,0,n);}
     entries.put(name,out.toByteArray());zip.closeEntry();
    }
   }
   Node workbook=xml(required(entries,"xl/workbook.xml"));root(workbook,"workbook",SHEET_NS);
   Node sheets=workbook.child("sheets");if(sheets==null||sheets.children.isEmpty())throw invalid("لا توجد ورقة بيانات");
   Node first=sheets.children.get(0);if(!first.name.equals("sheet")||"hidden".equals(first.attr("state"))||"veryHidden".equals(first.attr("state")))throw invalid("يجب أن تكون ورقة المنتجات الأولى ظاهرة");
   String relation=first.attr("id");if(relation==null)throw invalid("رابط الورقة غير صالح");
   Node rels=xml(required(entries,"xl/_rels/workbook.xml.rels"));root(rels,"Relationships","http://schemas.openxmlformats.org/package/2006/relationships");
   String sheetPath=null;
   for(Node rel:rels.children)if(relation.equals(rel.attr("Id"))){
    if(sheetPath!=null||rel.attr("TargetMode")!=null||!"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet".equals(rel.attr("Type")))throw invalid("رابط ورقة خارجي أو ملتبس");
    String target=rel.attr("Target");if(target==null||!target.matches("(?:/xl/)?worksheets/[A-Za-z0-9_-]+\\.xml"))throw invalid("مسار ورقة غير مدعوم");
    sheetPath=target.startsWith("/xl/")?target.substring(1):"xl/"+target;
   }
   if(sheetPath==null)throw invalid("تعذر تحديد ورقة المنتجات الأولى");
   List<String> strings=new ArrayList<>();
   if(entries.containsKey("xl/sharedStrings.xml")){
    Node shared=xml(entries.get("xl/sharedStrings.xml"));root(shared,"sst",SHEET_NS);
    for(Node si:shared.children){if(!si.name.equals("si"))throw invalid("نصوص Excel غير صالحة");if(strings.size()>=1000)throw invalid("عدد النصوص كبير");strings.add(cellText(si));}
   }
   Node sheet=xml(required(entries,sheetPath));root(sheet,"worksheet",SHEET_NS);Node data=sheet.child("sheetData");if(data==null)throw invalid("ورقة المنتجات فارغة");
   String[] expected={"name","brand","variant","barcode","ingredients"};Map<Integer,String> headers=new HashMap<>();List<Row> rows=new ArrayList<>();Set<String> barcodes=new HashSet<>();int previousRow=0;
   for(Node row:data.children){
    if(!row.name.equals("row"))throw invalid("صف Excel غير صالح");int number=integer(row.attr("r"),10000);if(number<=previousRow)throw invalid("ترتيب صفوف غير صالح");previousRow=number;
    Map<Integer,String> cells=new HashMap<>();
    for(Node cell:row.children){
     if(!cell.name.equals("c")||cell.child("f")!=null)throw invalid("احذف الصيغ؛ الاستيراد يقبل قيمًا نصية فقط");
     String ref=cell.attr("r");if(ref==null||!ref.matches("[A-Z]{1,3}[1-9][0-9]{0,4}"))throw invalid("عنوان خلية غير صالح");
     int split=0;while(split<ref.length()&&Character.isLetter(ref.charAt(split)))split++;
     if(integer(ref.substring(split),10000)!=number)throw invalid("عنوان خلية لا يطابق الصف");int column=0;for(int i=0;i<split;i++)column=column*26+(ref.charAt(i)-'A'+1);column--;
     if(column>=5||cells.containsKey(column))throw invalid("الأعمدة المقبولة خمسة فقط دون تكرار");
     String type=cell.attr("t"),value;
     if("s".equals(type)){Node v=cell.child("v");int index=integer(v==null?null:v.text.toString(),1000);if(index>=strings.size())throw invalid("مرجع نص غير صالح");value=strings.get(index);}
     else if("inlineStr".equals(type)){Node is=cell.child("is");if(is==null)throw invalid("نص خلية مفقود");value=cellText(is);}
     else {Node v=cell.child("v");value=v==null?"":v.text.toString();if(!value.trim().isEmpty())throw invalid("نسّق جميع أعمدة الاستيراد كنص، خصوصًا الباركود؛ الأرقام والصيغ والتواريخ غير مقبولة");}
     cells.put(column,value.trim());
    }
    if(cells.values().stream().allMatch(String::isEmpty))continue;
    if(headers.isEmpty()){
     if(number!=1||cells.size()!=5)throw invalid("الصف الأول يجب أن يحتوي name, brand, variant, barcode, ingredients");
     Set<String> seen=new HashSet<>();for(Map.Entry<Integer,String> c:cells.entrySet()){String h=c.getValue().toLowerCase(Locale.ROOT);if(!Arrays.asList(expected).contains(h)||!seen.add(h))throw invalid("عمود غير معتمد أو مكرر؛ الحقول المالية ممنوعة");headers.put(c.getKey(),h);}continue;
    }
    if(rows.size()>=50)throw invalid("الحد الأقصى 50 منتجًا في الدفعة");Map<String,String> fields=new HashMap<>();for(Map.Entry<Integer,String> h:headers.entrySet())fields.put(h.getValue(),cells.getOrDefault(h.getKey(),""));
    String name=fields.get("name"),brand=fields.get("brand"),variant=fields.get("variant"),barcode=fields.get("barcode"),inci=fields.get("ingredients");
    if(name.isEmpty()||name.length()>250||brand.length()>150||variant.length()>150||!barcode.matches("[0-9]{8,14}"))throw invalid("تحقق من اسم المنتج والباركود النصي وطول الحقول في الصف "+number);
    if(!barcodes.add(barcode))throw invalid("باركود مكرر داخل الملف في الصف "+number);
    List<String> ingredients=new ArrayList<>();if(!inci.isEmpty())for(String part:inci.split("[;\\n\\r]+")){String ingredient=part.trim();if(ingredient.isEmpty())continue;if(ingredient.length()>150||ingredients.size()>=200)throw invalid("قائمة مكونات غير صالحة في الصف "+number);ingredients.add(ingredient);}
    rows.add(new Row(name,brand,variant,barcode,ingredients));
   }
   if(headers.isEmpty()||rows.isEmpty())throw invalid("لا توجد منتجات للاستيراد");return Collections.unmodifiableList(rows);
  }catch(IOException e){throw e;}catch(Exception e){throw invalid("تعذر قراءة XLSX آمن؛ تحقق من تنسيق الملف والأعمدة النصية");}
 }
 private static IOException invalid(String message){return new IOException(message);}
 private static byte[] required(Map<String,byte[]> entries,String key)throws IOException{byte[] value=entries.get(key);if(value==null)throw invalid("ملف XLSX ناقص");return value;}
 private static int integer(String value,int max)throws IOException{if(value==null||!value.matches("[0-9]{1,6}"))throw invalid("قيمة Excel غير صالحة");int n=Integer.parseInt(value);if(n>max)throw invalid("قيمة Excel خارج الحدود");return n;}
 private static String cellText(Node node)throws IOException {StringBuilder b=new StringBuilder();appendText(node,b);if(b.length()>4000)throw invalid("نص الخلية طويل جدًا");return b.toString();}
 private static void appendText(Node node,StringBuilder out){if(node.name.equals("rPh"))return;if(node.name.equals("t"))out.append(node.text);for(Node child:node.children)appendText(child,out);}
 private static void root(Node root,String name,String namespace)throws IOException{if(!root.name.equals(name)||!root.namespace.equals(namespace))throw invalid("نوع XML غير مدعوم");}
 private static final class Node {String name,namespace;Map<String,String> attrs=new HashMap<>();List<Node> children=new ArrayList<>();StringBuilder text=new StringBuilder();String attr(String key){return attrs.get(key);}Node child(String key){for(Node c:children)if(c.name.equals(key))return c;return null;}}
 private static Node xml(byte[] bytes)throws Exception {
  String raw=StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString();
  if(raw.startsWith("\ufeff"))raw=raw.substring(1);
  if(raw.indexOf('\0')>=0||raw.contains("<!DOCTYPE")||raw.contains("<!ENTITY")||raw.matches("(?s).*<\\?xml[^>]*encoding\\s*=\\s*['\"](?![Uu][Tt][Ff]-8)[^'\"]+['\"].*"))throw invalid("تعريفات XML الخارجية والترميزات غير المدعومة ممنوعة");
  SAXParserFactory factory=SAXParserFactory.newInstance();factory.setNamespaceAware(true);
  try{factory.setFeature("http://xml.org/sax/features/external-general-entities",false);}catch(ParserConfigurationException|SAXException ignored){}
  try{factory.setFeature("http://xml.org/sax/features/external-parameter-entities",false);}catch(ParserConfigurationException|SAXException ignored){}
  final Node[] root={null};Deque<Node> stack=new ArrayDeque<>();final int[] count={0},characters={0};
  DefaultHandler handler=new DefaultHandler(){
   @Override public InputSource resolveEntity(String publicId,String systemId)throws SAXException{throw new SAXException("External entity blocked");}
   @Override public void startElement(String uri,String local,String q,Attributes attrs)throws SAXException {
    if(++count[0]>5000||stack.size()>=32||attrs.getLength()>20)throw new SAXException("XML limit");Node n=new Node();n.name=local;n.namespace=uri;
    for(int i=0;i<attrs.getLength();i++){String key=attrs.getLocalName(i);if(n.attrs.put(key,attrs.getValue(i))!=null)throw new SAXException("Duplicate attribute");}
    if(stack.isEmpty()){if(root[0]!=null)throw new SAXException("Duplicate root");root[0]=n;}else stack.peek().children.add(n);stack.push(n);
   }
   @Override public void characters(char[] chars,int start,int length)throws SAXException{characters[0]+=length;if(characters[0]>MAX_BYTES||stack.isEmpty())throw new SAXException("XML text limit");stack.peek().text.append(chars,start,length);}
   @Override public void endElement(String uri,String local,String q){stack.pop();}
   @Override public void error(SAXParseException e)throws SAXException{throw e;}
   @Override public void fatalError(SAXParseException e)throws SAXException{throw e;}
  };
  factory.newSAXParser().parse(new InputSource(new StringReader(raw)),handler);if(root[0]==null)throw invalid("XML فارغ");return root[0];
 }
 private static final class LimitedInputStream extends FilterInputStream {int remaining;LimitedInputStream(InputStream in,int max){super(in);remaining=max;}@Override public int read()throws IOException{int n=super.read();if(n!=-1&&--remaining<0)throw invalid("حجم الملف المضغوط يتجاوز 2MB");return n;}@Override public int read(byte[] b,int off,int len)throws IOException{int n=super.read(b,off,Math.min(len,remaining+1));if(n>0&&(remaining-=n)<0)throw invalid("حجم الملف المضغوط يتجاوز 2MB");return n;}}
}
