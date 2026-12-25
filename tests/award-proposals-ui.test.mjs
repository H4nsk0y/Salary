import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
test('mobile candidate proposals and owner moderation preserve votes and merge duplicate names', { skip: !process.env.PLAYWRIGHT_MODULE || !process.env.BUDGET_BASE_URL }, async () => {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE), browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
  const base = process.env.BUDGET_BASE_URL, id = n => `00000000-0000-0000-0000-00000000000${n}`;
  const people = [{ user_id:id(3), display_name:'Первый Сотрудник', department_key:'egais', department_name:'ЕГАИС',position:'Оператор' }];
  const proposals = [], calls = []; let failOnce = true;
  const own = { nominee_id:id(3), display_name:'Первый Сотрудник', reason:'Хорошо выполняет работу и помогает своим коллегам.',changes:0 };
  const names = [...(await readFile(new URL('../js/db.js',import.meta.url),'utf8')).matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(m=>m[1]);
  const mock = names.map(name => `export async function ${name}(...args){return window.awardTestCall('${name}',args,sessionStorage.getItem('award-test-role')||'user')}`).join('\n');
  const context = await browser.newContext({ viewport:{width:390,height:844},serviceWorkers:'block' });
  try {
    await context.route('**/*',route=>{
      const url=new URL(route.request().url()),js=body=>route.fulfill({contentType:'text/javascript',body});
      if(url.origin!==new URL(base).origin)return route.abort();
      if(url.pathname==='/js/db.js')return js(mock);
      if(url.pathname==='/js/auth.js')return js(`export async function getSession(){return {user:{id:sessionStorage.getItem('award-test-role')==='owner'?'${id(1)}':'${id(2)}'}}}export const requireSession=getSession;export async function signOut(){}`);
      if(url.pathname==='/js/supabaseClient.js')return js('export const supabase={rpc:async()=>({data:null,error:null})}');
      return route.continue();
    });
    const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.exposeFunction('awardTestCall',async(name,args,role)=>{
      calls.push({name,args,role});
      if(name==='getMyProfile')return { user_id:id(role==='owner'?1:2),role,display_name:'Тестовый Сотрудник',position:'egais_operator',gender:'male',branch:'chateau_alvisa',employment_date:'2020-01-01',oklad:60000 };
      if(name==='staffAwardsContext')return {eligible:true,server_now:'2026-12-24T10:00:00+03:00',periods:['month','year'].map(kind=>({kind,period_start:kind==='month'?'2026-12-01':'2026-01-01',period_end:kind==='month'?'2027-01-01':'2027-01-01',reveal_at:'2026-12-29T12:00:00+03:00',closed:false,own:role==='user'?own:null,previous_result:null}))};
      if(name==='staffAwardsCandidates')return people;
      if(name==='staffAwardsProposalContext')return {departments:[{key:'egais',name:'ЕГАИС'},{key:'lab',name:'Лаборатория'}],proposals:proposals.filter(p=>p.author===role),candidates:role==='owner'?people:[]};
      if(name==='staffAwardsPropose'){
        let p=proposals.find(p=>p.request===args[2]);
        if(!p){p={id:id(proposals.length+5),author:role,display_name:args[0],department_key:args[1],department_name:'ЕГАИС',status:'pending',request:args[2],proposed_by_name:'Тестовый Сотрудник'};proposals.push(p);}
        if(failOnce){failOnce=false;throw new Error('network timeout');}return {id:p.id,status:p.status};
      }
      if(name==='ownerStaffAwardProposals'){if(role!=='owner')throw new Error('OWNER_REQUIRED');return proposals.filter(p=>p.status==='pending');}
      if(name==='ownerReviewStaffAwardProposal'){
        if(role!=='owner')throw new Error('OWNER_REQUIRED');const d=args[0],p=proposals.find(p=>p.id===d.id);p.status=d.decision;
        if(d.decision==='approved'){
          let person=people.find(c=>c.user_id===d.nomineeId);
          if(!person){person={user_id:id(9),display_name:d.name,department_key:d.departmentKey,department_name:d.departmentKey==='lab'?'Лаборатория':'ЕГАИС',position:''};people.push(person);}
          p.nominee_id=person.user_id;p.approved_name=person.display_name;
        }
        return {id:p.id,status:p.status,nominee_id:p.nominee_id};
      }
      if(name==='staffAwardsVote')throw new Error('Proposal unexpectedly attempted to vote');
      return name.startsWith('list')||name.startsWith('ownerList')?[]:null;
    });
    await page.clock.setFixedTime(new Date('2026-12-24T10:00:00+03:00'));await page.goto(base+'/awards.html');
    await page.getByText('Ваш голос: Первый Сотрудник',{exact:true}).waitFor();await page.locator('#alvisaPageLoader').waitFor({state:'hidden'});
    assert.equal(await page.getByRole('button',{name:'Предложения кандидатов',exact:true}).count(),0);
    await page.getByRole('button',{name:'Предложить кандидата',exact:true}).click();
    let dialog=page.getByRole('dialog',{name:'Предложить кандидата',exact:true});await dialog.getByLabel('ФИО сотрудника').fill('Ансар');
    await dialog.getByRole('button',{name:'Отправить на проверку'}).click();await dialog.getByText('Укажите фамилию и имя сотрудника:',{exact:false}).waitFor();
    assert.equal(proposals.length,0);await dialog.getByLabel('ФИО сотрудника').fill('Ансар Тестовый');await dialog.getByLabel('Отдел',{exact:true}).selectOption('egais');
    await page.screenshot({path:join(tmpdir(),'alvisa-proposal-mobile.png')});
    const bounds=await dialog.boundingBox();assert.ok(bounds.x>=0&&bounds.x+bounds.width<=391);
    assert.equal(await dialog.evaluate(n=>n.scrollWidth<=n.clientWidth),true);
    await dialog.getByRole('button',{name:'Отправить на проверку'}).click();await dialog.getByText('Не удалось обработать предложение.',{exact:false}).waitFor();
    await dialog.getByRole('button',{name:'Отправить на проверку'}).click();await dialog.getByText('Предложение отправлено на проверку.',{exact:false}).waitFor();
    assert.equal(proposals.length,1);const submits=calls.filter(c=>c.name==='staffAwardsPropose');assert.equal(submits[0].args[2],submits[1].args[2]);
    await dialog.getByLabel('ФИО сотрудника').fill('Ансаар Тестовый');await dialog.getByLabel('Отдел',{exact:true}).selectOption('egais');
    await dialog.getByRole('button',{name:'Отправить на проверку'}).click();await dialog.getByText('Ансаар Тестовый',{exact:true}).waitFor();
    await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();assert.equal(own.changes,0);assert.equal(calls.filter(c=>c.name==='staffAwardsVote').length,0);
    await page.evaluate(()=>sessionStorage.setItem('award-test-role','owner'));await page.setViewportSize({width:1440,height:1000});await page.goto(base+'/awards.html?proposals=1');
    dialog=page.getByRole('dialog',{name:'Предложения кандидатов',exact:true});await dialog.getByText('На проверке: 2',{exact:true}).waitFor();
    await page.screenshot({path:join(tmpdir(),'alvisa-proposal-owner.png')});
    const first=dialog.locator('form').first();await first.getByLabel('ФИО в списке кандидатов').fill('Ансар Тестовый');await first.getByLabel('Отдел',{exact:true}).selectOption('lab');
    await page.evaluate(()=>sessionStorage.setItem('award-test-role','user'));await first.getByRole('button',{name:'Добавить кандидата'}).click();await dialog.getByText('Сеанс закончился.',{exact:false}).waitFor();
    assert.equal(calls.filter(c=>c.name==='ownerReviewStaffAwardProposal').length,0);await page.evaluate(()=>sessionStorage.setItem('award-test-role','owner'));
    await first.getByRole('button',{name:'Добавить кандидата'}).click();await dialog.getByText('Кандидат добавлен.',{exact:false}).waitFor();
    const second=dialog.locator('form').first();await second.getByLabel('Уже есть в списке').selectOption(id(9));
    assert.equal(await second.getByLabel('ФИО в списке кандидатов').isDisabled(),true);
    await second.getByRole('button',{name:'Добавить кандидата'}).click();await dialog.locator('form').waitFor({state:'detached'});
    assert.equal(people.length,2);assert.equal(proposals[0].nominee_id,proposals[1].nominee_id);assert.equal(own.changes,0);
    assert.equal(calls.filter(c=>c.name==='staffAwardsVote').length,0);
    await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();await page.locator('.awards-person strong').getByText('Ансар Тестовый',{exact:true}).waitFor({state:'attached'});
    assert.deepEqual(errors,[]);
  } finally { await context.close();await browser.close(); }
});
