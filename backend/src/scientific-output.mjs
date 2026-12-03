const bounded=(v,n)=>typeof v==='string'&&v.trim().length>0&&v.length<=n;
export function validateScientificOutput(raw,products=[],evidence=[]){
 if(typeof raw!=='string'||raw.length>12000)return null;
 let a;try{a=JSON.parse(raw)}catch{return null;}
 if(!a||typeof a!=='object'||Array.isArray(a)||Object.keys(a).some(k=>!['kind','answer','claims','limitations'].includes(k)))return null;
 if(!['advice','clarification','referral','out_of_scope'].includes(a.kind)||!bounded(a.answer,3000)||!Array.isArray(a.claims)||a.claims.length>12||!Array.isArray(a.limitations)||a.limitations.length>8||!a.limitations.every(x=>bounded(x,400)))return null;
 const revisions=new Map(products.map(p=>[p.id,p.revision])), refs=new Map(evidence.map(e=>[e.id,e]));
 if(refs.size!==evidence.length)return null;
 const seen=new Set();
 for(const c of a.claims){
 if(!c||typeof c!=='object'||Array.isArray(c)||Object.keys(c).some(k=>!['text','productId','evidenceIds'].includes(k))||!bounded(c.text,500)||!Number.isSafeInteger(revisions.get(c.productId))||revisions.get(c.productId)<1||!Array.isArray(c.evidenceIds)||!c.evidenceIds.length||c.evidenceIds.length>8||!c.evidenceIds.every(id=>refs.get(id)?.productId===c.productId&&refs.get(id).revision===revisions.get(c.productId)))return null;
 // Product-specific statements must reproduce a reviewed claim verbatim.
 if(c.evidenceIds.length!==1||refs.get(c.evidenceIds[0])?.claim!==c.text)return null;
 if(seen.has(c.evidenceIds[0]))return null;
 seen.add(c.evidenceIds[0]);
 }
 if(a.kind!=='advice'&&a.claims.length)return null;
 return a;
}

// Exact catalog-name references belong in reviewed claims, not model prose.
// This is deliberately not a semantic detector for pronouns or paraphrases.
const nameTokens=value=>typeof value==='string'?
 value.normalize('NFKC').toLowerCase().replace(/[\u0640\u064b-\u065f\u0670]/gu,'').match(/[\p{L}\p{N}]+/gu)??[]:[];
export function groundNamedProductProse(output,products){
 const names=products.flatMap(p=>[p.name,p.brand&&p.variant?p.brand+' '+p.variant:null,p.variant&&p.brand?p.variant+' '+p.brand:null]).map(nameTokens).filter(tokens=>tokens.join('').length>=4);
 const directed=text=>products.length>0&&text.split(/[.؛؟!]/u).map(sentence=>nameTokens(sentence).join(' ')).some(sentence=>{
  if(!/(?:^| )(?:هذا|هذه|هاذا|هذي|هو|هي|استعمله|استخدمه|استخدميه|جربيه)(?: |$)/u.test(sentence))return false;
  const matches=sentence.matchAll(/(?:^| )((?:يضمن|تضمن|مضمون|افضل|أفضل|يتفوق|متوافق تماما|آمن للجميع|امن للجميع))(?= |$)/gu);
  return [...matches].some(match=>!/(?:^| )(?:لا|ليس|ليست|مش|غير|عدم)$/u.test(sentence.slice(0,match.index).trim()));
 });
 const namesProduct=text=>{
  const words=nameTokens(text);
  return names.some(name=>words.some((word,index)=>word===name[0]&&name.every((token,i)=>words[index+i]===token)));
 };
 const sentences=output.answer.match(/[^.!؟؛]+[.!؟؛]*/gu)??[output.answer];
 const retained=sentences.filter(sentence=>!namesProduct(sentence)&&!(output.kind==='advice'&&directed(sentence)));
 const answerBlocked=retained.length!==sentences.length;
 const limitations=output.limitations.filter(text=>!namesProduct(text)&&!directed(text));
 if(!answerBlocked&&limitations.length===output.limitations.length)return output;
 const safe={advice:'أعرض فقط ما تدعمه الأدلة المراجعة في قسم الادعاءات، إن وُجد. لا أستطيع تأكيد ادعاء إضافي عن المنتج.',
 clarification:'أحتاج توضيحًا قبل ربط السؤال بالمنتج المختار. ما المعلومة التي تريد التحقق منها؟',
 referral:'الأفضل مراجعة مختص؛ لا يمكن الاعتماد هنا على توصية استخدام للمنتج.',
 out_of_scope:'هذا الطلب خارج نطاق الاستشارة التجميلية.'};
 return {...output,answer:answerBlocked?(retained.join('').trim()||safe[output.kind]):output.answer,limitations:['استُبعد نص عن المنتج غير مرتبط باستشهاد مراجع.',...limitations].slice(0,8)};
}
