import {mkdir,writeFile,rm} from 'node:fs/promises';
import {FileBlob,SpreadsheetFile} from '@oai/artifact-tool';
const source=process.argv[2];
if(!source)throw new Error('Pass the original HR .xlsx path. The original is never committed.');
const book=await SpreadsheetFile.importXlsx(await FileBlob.load(source));
book.worksheets.getItem('Лист1').getRange('A1:O352').clear({applyTo:'contents'});
book.worksheets.getItem('пример').getRange('B9:BE23').clear({applyTo:'contents'});
book.worksheets.getItem('пример').getRange('H5').clear({applyTo:'contents'});
// Formula summaries are generated for the exported people, not copied from the old sample.
book.worksheets.setActiveWorksheet('пример');
book.recalculate();
const target=new URL('../vendor/templates/',import.meta.url);await mkdir(target,{recursive:true});
const output=await SpreadsheetFile.exportXlsx(book);await output.save(new URL('hr-timesheet-v1.xlsx',target).pathname.replace(/^\/(\w:)/,'$1'));
await rm(new URL('hr-timesheet-v1.xlsx.inspect.ndjson',target),{force:true});
const reopened=await SpreadsheetFile.importXlsx(await FileBlob.load(new URL('hr-timesheet-v1.xlsx',target).pathname.replace(/^\/(\w:)/,'$1')));
console.log((await reopened.inspect({kind:'table',range:'пример!B7:L11',include:'values',tableMaxRows:5,tableMaxCols:11,maxChars:1500})).ndjson);
const preview=await reopened.render({sheetName:'пример',range:'B5:Q11',scale:1,format:'png'});
await writeFile(new URL('hr-template-preview.png',new URL('file:///'+process.env.TEMP.replace(/\\/g,'/')+'/')),new Uint8Array(await preview.arrayBuffer()));
