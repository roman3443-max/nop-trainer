// Pure rules for the training path. Keep the exam and stored reports unchanged.
export const PILOT_VERSION = "l1-20261221.1";
type Line = {role:string; content:string; speaker?:string|null};
export const urgent = "В 10:15 пришла отдельная задача по другой поставке. На неё нужен час (60 минут), решение требуется сегодня. Как расставить приоритеты?";
const events = [
  "У меня 180 минут, 30 оставляю в резерве. А — «Деталь», 40 минут до 17:00, Б — два заказа, 60 минут, день 3, В — «Восток», 45 минут, Г — рекламация, 15 минут, Д — презентация, 60 минут, Е — старые заказы, 90 минут. Как это разместить?",
  "Согласование «Востока» перенесли со вторника на среду к 12:00. Что меняем в плане?",
  "По «Детали» поставщик перенёс отгрузку с четверга на понедельник. Клиенту товар нужен до пятницы. Объём затронутой части пока неизвестен. Что меняем в графике?"
];
export function pilotEvent(scene:string, turn:number, speaker:string|null, history:Line[], stop:boolean) {
  if (stop) return null;
  if (scene==="c2-2" && turn>=3 && turn<=5) {
    return {key:["1","2","4"][turn-3], text:events[turn-3]};
  }
  if (scene!=="c3" || turn<3 || !speaker?.startsWith("Ольга")) return null;
  const shown = history.some(m=>m.role==="character" && m.speaker?.startsWith("Ольга") &&
    (m.content.includes(urgent) || (/10:15/u.test(m.content) && /друг[а-я]+ поставк/iu.test(m.content) && /60 мин|час/iu.test(m.content))));
  return shown ? null : {key:"urgent",text:urgent};
}

export function pilotPrompt(scene:string, raw:string, includeGuidance = true) {
  let text=raw;
  if(scene==="c1") text=text.replace("«Гараж» 100→75,", "«Деталь» 100→75, «Гараж» 100→75,")
    .replace(/^— В конце попроси: «Сформулируй итог:.*$/mu,"— В конце сам сформулируй А3 и назови проверку со сроком.");
  if(scene==="c0") text=text.replace(/^4\. Только на уровне 3:.*$/mu,"").replace(/^— Уровень 3: срок 17:00.*$/mu,"").replace("Не путай его с 17:00.","");
  if(scene==="c3") text=text.replace(/1 — признаёшь затруднения[^\n]+/u,"1 — признаёшь затруднения после первого уточняющего вопроса.")
    .replace(/ В 10:15 приходит срочная задача[^\n]+/u,"")
    .replace("Доставку не подтверждаю и «к пятнице» не обещаю. Затем возвращайся к роли Ольги.","Доставку не подтверждаю. На этом заверши ответ Натальи.")
    .replace(/ Уровни 2–3: по срочной поставке[^\n]+/u,"")
    .replace(/^— До ввода срочной задачи.*$/mu,"");
  if(scene==="c2-2") text=text.replace(/^Событие [1-4] — .*$/gmu,"")
    .replace(/СОБЫТИЯ \(одно событие[^\n]+/u,"")
    .replace(/^— (?:Если событие|Не называй и не намекай на события).*$/gmu,"");
  if(scene==="c5-1") text=text.replace(/; на уровнях 2–3 может предложить помощь.*? \|/u," |")
    .replace(/ Уровни 2–3: сама предлагает[^\n]+/u,"")
    + (includeGuidance ? "\nИрина не упоминает «Деталь» даже через отказ, пока НОП не спросит об этом прямо. В финале повторяйте только реальные договорённости. Гипотеза о скидке не означает согласования скидки." : "");
  if(scene==="c5-2" && includeGuidance) text+="\nНа вопрос об авторе КП ответь, что автор не установлен. Нельзя утверждать ни личную отправку, ни что ты точно не отправлял. Не выдумывай источник сообщения.";
  return text;
}

type Item={comment:string};
const norm=(x:string)=>x.toLowerCase().replaceAll("ё","е").replace(/\s+/gu," ").trim();
export function supportedAdvice(scene:string, item:Item, sources:Line[], anchor?:string) {
  const all=sources.filter(m=>m.role==="student").map(m=>norm(m.content));
  const c=norm(item.comment);
  const omission=/не |нет |отсутств|вместо|остал|добав|пропущ|сразу предлож/u.test(c);
  if(scene==="c5-1" && anchor && /^(?:следующ[а-я]+|далее|дальше|продолжай)[ .!?]*$/u.test(norm(anchor))) return false;
  if(!omission || /^осталось (?:зафиксировать|проверить|внести|сверить)/u.test(c) && !/не (?:попрос|уточн|обознач|поруч)/u.test(c)) return true;
  if(scene==="c0" && !/кто|следующий контакт с клиентом должен/u.test(c) && /crm|срм|запис|фиксир/u.test(c) && all.some(t=>/crm|срм/u.test(t) && /ответ|итог|результат/u.test(t) && /внос|занес|внес|фиксир|запиш|запис/u.test(t) && !/не (?:внос|занос|запис|фиксир)/u.test(t))) return false;
  if(scene==="c2-2" && /емкост|помещ|вмещ/u.test(c) && all.some(t=>(/150/u.test(t)||/180.{0,50}30.{0,20}резерв/u.test(t))&&/160/u.test(t)))return false;
  if(scene==="c4-1" && /недостающ.{0,20}(?:элемент|дат)|добавляя нужный элемент|отсутств.{0,20}дат|добавил уточнение о сроке|отсутств.{0,20}вопроса о дате/u.test(c) && sources.some(m=>m.role==="character" && /к какому числу|когда.{0,30}(?:нуж|получ)|к какой дате/iu.test(m.content)))return false;
  if(scene==="c4-2" && /сразу предлож|не спросил о причин/u.test(c) && all.some(t=>/чего не хватает|что мешает|почему|в чем причина/u.test(t)))return false;
  if(scene==="c5-2"){
    if(/60|шестьдесят/u.test(c)&&all.some(t=>/(?:убира|исключ|снима|убер|не включ)[^.!?]{0,25}(60|шестьдесят)/u.test(t)&& !/не (убира|исключ|снима)/u.test(t)))return false;
    if(/150/u.test(c)&&all.some(t=>/чем подтверд|какие основания|покажи основания/u.test(t)&&/150/u.test(t)))return false;
    if(/провер|контрол/u.test(c)&&all.some(t=>/провер|свер/u.test(t)&&/запис|звон|crm/u.test(t)&&/четверг|завтра|в \d/u.test(t)))return false;
  }
  return true;
}
