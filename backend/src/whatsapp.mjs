export function whatsappLink(phone, message) {
 if(typeof phone !== 'string' || !/^\+[1-9]\d{7,14}$/.test(phone)) throw new Error('Invalid international phone');
 if(typeof message !== 'string' || !message.trim()) throw new Error('Empty message');
 return 'https://wa.me/'+phone.slice(1)+'?text='+encodeURIComponent(message);
}
export function nextOutboxStatus(current, action, role, consent) {
 if(role !== 'manager' || (!consent&&action!=='cancel')) throw new Error('Forbidden');
 const transitions={pending:{approve:'approved',cancel:'cancelled'},approved:{open:'opened',cancel:'cancelled'},opened:{confirmSent:'sent_confirmed',cancel:'cancelled'}};
 const next=transitions[current]?.[action];
 if(!next) throw new Error('Invalid transition');
 return next;
}
