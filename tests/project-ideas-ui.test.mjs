import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

// Small DOM double: exercises event/state logic without opening a browser.
function fixture(ids) {
  const nodes = new Map();
  class Element {
    constructor(tag) { this.tagName=tag;this.children=[];this.events=new Map();this.classList={toggle(){},add(){},remove(){}};this.dataset={};this.value='';this.hidden=false;this.disabled=false;this.text=''; }
    set textContent(value) {this.text=String(value);this.children=[];}
    get textContent() {return this.text+this.children.map(n=>typeof n==='string'?n:n.textContent).join('');}
    append(...items) {this.children.push(...items);}
    after() {}
    querySelector(selector) {return find(this,node=>selector.startsWith('.')&&String(node.className??'').split(' ').includes(selector.slice(1)));}
    get lastElementChild(){return this.children.at(-1);}
    replaceChildren(...items) {this.text='';this.children=items;}
    setAttribute(name,value) {this[name]=value;}
    addEventListener(name,fn) {this.events.set(name,fn);}
    async emit(name) {return this.events.get(name)?.({preventDefault(){}});}
    focus() {this.focused=true;}
    scrollIntoView() {this.scrolled=true;}
  }
  for (const id of ids) {const node=new Element('div');node.id=id;nodes.set(id,node);}
  const find = (node,predicate) => predicate(node)?node:node.children.filter(n=>typeof n!=='string').map(n=>find(n,predicate)).find(Boolean);
  return {nodes,find,document:{createElement:tag=>new Element(tag),getElementById:id=>nodes.get(id)??[...nodes.values()].map(n=>find(n,c=>c.id===id)).find(Boolean),addEventListener(){} }};
}
async function setup(file, f, extras) {
  const context=vm.createContext({document:f.document,location:{href:'',hash:''},crypto:{randomUUID},console,requireSession:async()=>({user:{id:'author'}}),
    IntersectionObserver:class {observe(){}unobserve(){}disconnect(){}},localStorage:{getItem(){return null;},setItem(){}},supabase:{auth:{onAuthStateChange(){}}},...extras});
  const helper=await readFile(new URL('../js/features/ideaReplies.js',import.meta.url),'utf8');
  vm.runInContext(helper.replace(/export /g,''),context);
  vm.runInContext('const el = ideaElement;',context);
  const source=await readFile(new URL('../js/'+file,import.meta.url),'utf8');
  vm.runInContext(source.replace(/^import[\s\S]*?from\s+["'][^"']+["'];\s*/gm,'').replace(/void init\(\);/,''),context);
  return context;
}

test('owner reply form preserves failed drafts, retries the same token, shows saved replies and rejects blank text',async()=>{
  const f=fixture(['statusPill','errorBox','statusFilter','refreshBtn','ideasList','ideasCount']);
  const row={id:1,display_name:'Автор',idea_text:'Достаточно длинная заявка',status:'new',created_at:'2026-12-17T10:00:00Z',replies:[]};
  const calls=[];let fail=true;
  const context=await setup('owner-ideas.js',f,{
    getMyProfile:async()=>({role:'owner'}),startPresenceHeartbeat(){},ownerListProjectIdeas:async()=>[row],sendPushNotifications:async()=>{},
    ownerReplyProjectIdea:async(id,text,key)=>{calls.push({id,text,key});if(fail)throw new Error('network');row.replies.push({text,created_at:'2026-12-17T11:00:00Z'});row.status='reviewed';},
  });
  await context.init();
  const form=f.find(f.nodes.get('ideasList'),n=>n.tagName==='form');
  const input=f.find(form,n=>n.tagName==='textarea');
  await form.emit('submit');assert.equal(calls.length,0);
  input.value='<b>Это ответ</b>\nПроверю';await input.emit('input');await form.emit('submit');
  assert.equal(input.value,'<b>Это ответ</b>\nПроверю');assert.equal(input.readOnly,false);
  assert.match(form.textContent,/Проверьте соединение/);
  fail=false;await form.emit('submit');
  assert.equal(calls[0].key,calls[1].key);assert.equal(calls.length,2);
  assert.match(f.nodes.get('ideasList').textContent,/<b>Это ответ<\/b>/);
  assert.match(f.nodes.get('ideasList').textContent,/Ответ владельца/);
  assert.equal(f.find(f.nodes.get('ideasList'),n=>n.tagName==='b'),undefined);
  const next=f.find(f.nodes.get('ideasList'),n=>n.tagName==='textarea');
  assert.equal(next.value,'');
  next.value='Черновик второго ответа';await next.emit('input');await context.loadIdeas();
  assert.equal(f.find(f.nodes.get('ideasList'),n=>n.tagName==='textarea').value,'Черновик второго ответа');
});

test('author list opens an older notification target, appends pages without duplicates and keeps state on failure',async()=>{
  const f=fixture(['myIdeasList','myIdeasStatus','myIdeasError','refreshIdeasBtn','moreIdeasBtn','newIdeaBtn']);
  const make=id=>({id,idea_text:'Тестовая заявка '+id,status:'reviewed',created_at:'2026-12-17',replies:[{text:'Ответ '+id,created_at:'2026-12-17'}]});
  let fail=false;const cursors=[];
  const context=await setup('my-ideas.js',f,{location:{hash:'#idea-1',href:''},
    listMyProjectIdeas:async before=>{cursors.push(before);if(fail)throw new Error('network');return before?[make(1)]:Array.from({length:30},(_,i)=>make(31-i));},getMyProjectIdea:async()=>make(1),
  });
  await context.init();
  assert.equal(f.nodes.get('myIdeasList').children.length,31);
  assert.equal(f.document.getElementById('idea-1').querySelector('.idea-replies').lastElementChild.scrolled,true);
  await f.nodes.get('moreIdeasBtn').emit('click');await new Promise(r=>setImmediate(r));
  assert.deepEqual(cursors,[null,2]);assert.equal(f.nodes.get('myIdeasList').children.length,31);
  assert.equal(f.nodes.get('moreIdeasBtn').hidden,true);
  fail=true;await context.load(true);
  assert.equal(f.nodes.get('myIdeasList').children.length,31);assert.equal(f.nodes.get('myIdeasError').hidden,false);
});

test('guest is redirected without reading private history',async()=>{
  const f=fixture(['myIdeasList','myIdeasStatus','myIdeasError','refreshIdeasBtn','moreIdeasBtn','newIdeaBtn']);
  let reads=0;
  const context=await setup('my-ideas.js',f,{requireSession:async()=>{throw new Error('NO_SESSION')},listMyProjectIdeas:async()=>{reads++;return[]}});
  await context.init();assert.equal(reads,0);assert.equal(context.location.href,'login.html?next=my-ideas.html');
});
