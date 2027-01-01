import test from 'node:test';
import assert from 'node:assert/strict';
import {parseTrainingInput,normalizeTrainingCode,TRAINING_CODES} from '../js/features/trainingInput.js';

test('training hours accept decimal hours, a comma and blank zero only',()=>{
  for(const row of ['day','night']){
    for(const value of ['', ' ', '0','00','0.00','0,0'])assert.equal(parseTrainingInput(value,row).kind,'blank',value);
    for(const [text,number] of [['8',8],['7,2',7.2],[' 10.20 ',10.2],['0.25',.25],['24',24]])assert.deepEqual(parseTrainingInput(text,row),{kind:'number',value:number});
    for(let i=1;i<=2400;i++)assert.equal(parseTrainingInput((i/100).toFixed(2),row).value,i/100);
  }
});
test('invalid input is never silently converted into different valid hours',()=>{
  for(const raw of ['-2','+8','1e1','0x10','Infinity','NaN','25','24.01','99','100','1/2','2/2','8:00','7.200','1 1','1\n1','1,2.3','1..2','.5','8.','<script>alert(1)</script>','😄','٨','１２','1'.repeat(10000)]){
    for(const row of ['day','night']){const result=parseTrainingInput(raw,row);assert.equal(result.kind,'invalid',raw);assert.ok(result.message);}
  }
});
test('only recognised absence codes and their aliases are accepted in day cells',()=>{
  for(const code of TRAINING_CODES){assert.deepEqual(parseTrainingInput(code.toLowerCase(),'day'),{kind:'code',value:code});assert.equal(parseTrainingInput(code,'night').kind,'invalid');}
  for(const [raw,expected] of [['ot','ОТ'],['O','ОТ'],['БЛ','Б'],['ud','УД'],['nt','НТ'],['uv','УВ']])assert.equal(normalizeTrainingCode(raw),expected);
  for(const raw of ['О Т','ОТ1','Я','Н','ABC','ОТ;','Б!'])assert.equal(parseTrainingInput(raw).kind,'invalid');
});
