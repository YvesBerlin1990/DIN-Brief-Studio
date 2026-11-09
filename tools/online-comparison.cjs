const fs=require('node:fs/promises'),path=require('node:path');
const {chromium}=require('playwright-core');
const work=path.resolve(__dirname,'../tmp/online-comparison');
const sources=[['moersbergerit','https://www.moersbergerit.de/brief-din-5008/'],['kukanilea','https://musterbrief.kukanilea.de/'],['briefwechsel','https://www.brief-wechsel.de/vorlagen/briefvorlage'],['urspruengliche-webversion','https://din-brief-studio.web.app']];
(async()=>{
 await fs.mkdir(work,{recursive:true});const browser=await chromium.launch({channel:'msedge',headless:true});
 const records=[];
 try{for(const [name,url] of sources){const page=await browser.newPage({viewport:{width:1440,height:1000}});const record={name,url};
  try{const response=await page.goto(url,{waitUntil:'domcontentloaded',timeout:25000});record.status=response?.status();record.title=await page.title();record.content=await page.locator('body').innerText({timeout:10000});record.controls=await page.evaluate(()=>[...document.querySelectorAll('input,textarea,select,button')].slice(0,200).map(el=>({tag:el.tagName,type:el.type,id:el.id,label:[...(el.labels||[])].map(label=>label.innerText).join(' '),text:el.tagName==='BUTTON'?el.innerText:el.placeholder||''})));await page.screenshot({path:path.join(work,'online-'+name+'.png'),animations:'disabled'});}
  catch(error){record.error=error.message;}finally{records.push(record);await page.close();}
 }}finally{await browser.close();}
 await fs.writeFile(path.join(work,'online-beobachtungen.json'),JSON.stringify({date:'2026-11-09',method:'Öffentliche Oberflächen ohne Anmeldung, Dateneingabe, Zahlung oder Versand geöffnet. Keine vollständigen Ausgabeprüfungen der Fremdprogramme.',records},null,2));console.log(JSON.stringify(records.map(({name,status,title,error,controls})=>({name,status,title,error,controls:controls?.length}))));
})().catch(error=>{console.error(error);process.exitCode=1;});
