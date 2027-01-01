export const TRAINING_CODES = Object.freeze(['ОТ','ОД','ОЗ','Б','У','УД','НТ','УВ']);
const aliases={O:'О',T:'Т',B:'Б',D:'Д',Z:'З',U:'У',Y:'У',N:'Н',V:'В',L:'Л'};
export function normalizeTrainingCode(value){
  const token=String(value??'').trim().toUpperCase().replace(/[OTBDZUYNVL]/g,c=>aliases[c]);
  const code=token==='О'?'ОТ':token==='БЛ'?'Б':token;
  return TRAINING_CODES.includes(code)?code:null;
}
export function parseTrainingInput(value,row='day'){
  const raw=String(value??'').trim();
  if(!raw)return {kind:'blank',value:null};
  const invalid=message=>({kind:'invalid',value:raw,message});
  if(raw.length>32)return invalid('Слишком длинное значение. Введите часы или один код.');
  const code=normalizeTrainingCode(raw);
  if(code)return row==='day'?{kind:'code',value:code}:invalid('Коды отсутствия вводятся только в строку «День».');
  if(!/^\d{1,2}(?:[.,]\d{1,2})?$/.test(raw))return invalid('Введите часы от 0 до 24, например 8 или 7,2. Знаки, дроби через / и формулы не поддерживаются.');
  const number=Number(raw.replace(',','.'));
  if(number>24)return invalid('В одной ячейке не может быть больше 24 часов.');
  return number===0?{kind:'blank',value:null}:{kind:'number',value:number};
}
