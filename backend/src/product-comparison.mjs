export function compareVerifiedProducts(products,ids){
 if(!Array.isArray(ids)||ids.length<2||ids.length>5||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'))throw Error('Invalid comparison selection');
 const selected=ids.map(id=>products.find(p=>p.id===id));
 if(selected.some(p=>!p))throw Error('Product not selected');
 return {products:selected.map(p=>({id:p.id,name:p.name,brand:p.brand,variant:p.variant})),limitation:'Identity attributes only. Comparative efficacy, concentration and suitability require reviewed evidence; no winner inferred.'};
}
