import {readFile,writeFile} from 'node:fs/promises';
if(!process.env.PLAYWRIGHT_MODULE)throw new Error('Set PLAYWRIGHT_MODULE to the installed Playwright module.');
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
const source=await readFile(new URL('../images/alvisa-home-production.webp',import.meta.url));
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{
  const page=await browser.newPage();
  const result=await page.evaluate(async data=>{
    const img=new Image();img.src='data:image/webp;base64,'+data;await img.decode();
    const canvas=document.createElement('canvas');canvas.width=Math.min(1280,img.width);canvas.height=Math.round(img.height*canvas.width/img.width);
    const ctx=canvas.getContext('2d');ctx.imageSmoothingQuality='high';ctx.drawImage(img,0,0,canvas.width,canvas.height);
    return {image:canvas.toDataURL('image/webp',.84).split(',')[1],width:canvas.width,height:canvas.height};
  },source.toString('base64'));
  const bytes=Buffer.from(result.image,'base64');
  await writeFile(new URL('../images/alvisa-home-production-mobile.webp',import.meta.url),bytes);
  console.log(JSON.stringify({width:result.width,height:result.height,originalBytes:source.length,mobileBytes:bytes.length}));
}finally{await browser.close();}
