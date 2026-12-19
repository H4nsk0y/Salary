import {mkdir,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const target=new URL('../vendor/exceljs/',import.meta.url);
await mkdir(target,{recursive:true});
const response=await fetch('https://registry.npmjs.org/exceljs/-/exceljs-4.4.0.tgz');
if(!response.ok)throw new Error(`ExcelJS download: ${response.status}`);
const archive=Buffer.from(await response.arrayBuffer());
const expected='XctvKaEMaj1Ii9oDOqbW/6e1gXknSY4g/aLCDicOXqBE4M0nRWkUu0PTp++UPNzoFY12BNHMfs/VadKIS6llvg==';
if(createHash('sha512').update(archive).digest('base64')!==expected)throw new Error('ExcelJS package integrity mismatch');
const temp=await mkdtemp(join(tmpdir(),'alvisa-excel-bundle-'));
try{
  const file=join(temp,'package.tgz');await writeFile(file,archive);
  for(const [source,dest] of [['dist/exceljs.min.js','exceljs-4.4.0.min.js'],['LICENSE','LICENSE']]){
    await writeFile(new URL(dest,target),execFileSync('tar',['-xOf',file,`package/${source}`],{maxBuffer:3000000}));
  }
}finally{if(!temp.startsWith(join(tmpdir(),'alvisa-excel-bundle-')))throw new Error('Unsafe temporary directory');await rm(temp,{recursive:true,force:true});}
console.log('Pinned ExcelJS browser bundle copied.');
