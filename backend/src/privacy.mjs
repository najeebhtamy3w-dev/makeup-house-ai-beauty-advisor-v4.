export function redactContact(text){
 return String(text).replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[email removed]').replace(/(?:\+|00)?[0-9٠-٩۰-۹](?:[\s().-]*[0-9٠-٩۰-۹]){8,14}(?![0-9٠-٩۰-۹])/gu,'[number removed]');
}
