import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const skip = !process.env.PLAYWRIGHT_MODULE || !process.env.BUDGET_BASE_URL;

test('privacy page renders offline-ready content on mobile and desktop without contacting a backend', {skip}, async () => {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
  try {
    const page = await browser.newPage(), requests = [], errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(process.env.BUDGET_BASE_URL).origin) return route.abort();
      requests.push(url.pathname); return route.continue();
    });
    const out = join(tmpdir(),'alvisa-privacy-ui'); await mkdir(out,{recursive:true});
    for (const viewport of [{width:390,height:844},{width:320,height:568},{width:1440,height:1000}]) {
      await page.setViewportSize(viewport);
      await page.goto(process.env.BUDGET_BASE_URL + '/legal/privacy.html');
      await page.getByRole('heading',{name:'Персональные данные',exact:true}).waitFor();
      assert.equal(await page.locator('#privacyRequestForm').isVisible(), false);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await page.screenshot({path:join(out,`privacy-${viewport.width}.png`),fullPage:true});
    }
    assert.ok(!requests.some(p=>/supabase|auth\.js|db\.js/.test(p)));
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
});

test('existing-user consent needs an explicit checkbox and a successful server result', {skip}, async () => {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844}});
    await page.route('**/js/auth.js', route => route.fulfill({contentType:'text/javascript',body:"export async function getSession(){return {user:{id:'synthetic'}}}"}));
    await page.route('**/js/supabaseClient.js', route => route.fulfill({contentType:'text/javascript',body:`export const supabase={auth:{getSession:async()=>({data:{session:{user:{id:'synthetic'}}}})},rpc:async(name,args)=>{window.calls.push({name,args});return name==='my_privacy_consent'?{data:{accepted:false}}:window.fail?{error:{message:'unavailable'}}:{data:null}}};`}));
    await page.goto(process.env.BUDGET_BASE_URL + '/legal/privacy.html');
    await page.evaluate(async () => {
      window.calls=[]; window.fail=true;
      await (await import('/js/privacyConsent.js')).showPrivacyConsentPrompt({user:{id:'synthetic'}},{enabled:true,version:'v1',operator:{name:'Synthetic',address:'Synthetic',email:'test@example.test'},policyUrl:'./legal/policy.html',consentUrl:'./legal/consent.html'});
    });
    const dialog = page.getByRole('dialog'); await dialog.waitFor();
    const box = await dialog.boundingBox(); assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=390&&box.y+box.height<=844);
    await page.getByRole('button',{name:'Подтвердить',exact:true}).click();
    assert.equal(await page.evaluate(()=>window.calls.length),1);
    await page.locator('#privacyAcceptCheck').check();
    await page.getByRole('button',{name:'Подтвердить',exact:true}).click();
    await page.getByText('Не удалось сохранить решение.',{exact:false}).waitFor();
    assert.equal(await dialog.count(),1);
    await page.evaluate(()=>{window.fail=false;});
    await page.getByRole('button',{name:'Подтвердить',exact:true}).click();
    await dialog.waitFor({state:'detached'});
    assert.deepEqual(await page.evaluate(()=>window.calls.at(-1)),{name:'record_privacy_consent',args:{p_version:'v1'}});
    await page.evaluate(async () => {
      const wrap=document.createElement('div'); wrap.innerHTML='<a></a><input type="checkbox">'; document.body.append(wrap);
      const {configureRegistrationConsent}=await import('/js/privacyConsent.js');
      configureRegistrationConsent(null,null,'signup');
      const input=wrap.querySelector('input');
      const config={enabled:true,version:'v1',operator:{name:'Synthetic',address:'Synthetic',email:'test@example.test'},policyUrl:'./legal/policy.html',consentUrl:'./legal/consent.html'};
      configureRegistrationConsent(wrap,input,'signup',config);
      if(wrap.hidden||input.checked||!input.required||input.disabled)throw Error('registration state');
      configureRegistrationConsent(wrap,input,'signin',config);
      if(!wrap.hidden||input.required||!input.disabled)throw Error('sign-in state');
    });
  } finally { await browser.close(); }
});

test('real registration screen keeps its old flow when legal collection is disabled', {skip}, async () => {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
    await page.route('**/*', route => {
      const url = new URL(route.request().url()), js=body=>route.fulfill({contentType:'text/javascript',body});
      if(url.origin!==new URL(process.env.BUDGET_BASE_URL).origin)return route.abort();
      if(url.pathname==='/js/auth.js')return js("export async function getSession(){return null}export async function signUp(...args){window.signupArgs=args;return {session:null}}export async function signIn(){}export async function requestPasswordReset(){}export async function updateMyPassword(){}");
      if(url.pathname==='/js/db.js')return js('export async function getMyProfile(){return null}export async function previewDepartmentInvite(){return null}export async function acceptDepartmentInvite(){return null}');
      if(url.pathname==='/js/supabaseClient.js')return js('export const supabase={auth:{onAuthStateChange(){return {data:{subscription:{unsubscribe(){}}}}}}};');
      return route.continue();
    });
    await page.goto(process.env.BUDGET_BASE_URL+'/login.html?mode=signup');
    await page.getByRole('button',{name:'Зарегистрироваться',exact:true}).waitFor();
    assert.equal(await page.locator('#registrationConsentWrap').isVisible(),false);
    assert.equal(await page.getByRole('link',{name:'Обработка данных и права пользователя'}).getAttribute('href'),'legal/privacy.html');
    await page.locator('#email').fill('synthetic@example.test');
    await page.locator('#password').fill('Synthetic-only-938!');
    await page.locator('#confirmPassword').fill('Synthetic-only-938!');
    await page.getByRole('button',{name:'Зарегистрироваться',exact:true}).click();
    await page.waitForFunction(()=>window.signupArgs);
    assert.deepEqual(await page.evaluate(()=>window.signupArgs),['synthetic@example.test','Synthetic-only-938!',null]);
    assert.equal(await page.locator('#errorBox').isVisible(),false);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  } finally { await browser.close(); }
});
