export async function readResearchJSON(response,limit=524288){
 const length=response.headers.get('content-length');
 if(length!==null&&Number(length)>limit)throw Error('Research response too large');
 const reader=response.body?.getReader();if(!reader)throw Error('Missing response');
 let bytes=0,raw='';const decoder=new TextDecoder();
 try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>limit){await reader.cancel();throw Error('Research response too large');}raw+=decoder.decode(value,{stream:true});}return JSON.parse(raw+decoder.decode());}finally{reader.releaseLock();}
}
