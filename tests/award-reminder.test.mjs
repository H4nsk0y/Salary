import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {reminderDay,pendingAwardVotes,awardReminderCopy} from '../js/features/awardReminderModel.js';
const now=Date.parse('2026-12-19T10:00:00+03:00');
const context=()=>({eligible:true,server_now:new Date(now).toISOString(),periods:['month','year'].map(kind=>({kind,closed:false,own:null,reveal_at:'2026-12-29T12:00:00+03:00'}))});
test('reminders include only eligible, open nominations without a personal vote',()=>{
  const c=context();assert.deepEqual(pendingAwardVotes(c,now),['month','year']);
  c.periods[0].own={nominee_id:'fixture'};assert.deepEqual(pendingAwardVotes(c,now),['year']);
  c.periods[1].own={nominee_id:'fixture'};assert.deepEqual(pendingAwardVotes(c,now),[]);
  c.periods[1].own=null;c.periods[1].closed=true;assert.deepEqual(pendingAwardVotes(c,now),[]);
  c.eligible=false;assert.deepEqual(pendingAwardVotes(c,now),[]);
  assert.deepEqual(pendingAwardVotes(null,now),[]);
});
test('deadline and eligibility checks fail closed, using server time',()=>{
  const c=context();c.periods[0].reveal_at=c.server_now;c.periods[1].reveal_at='invalid';assert.deepEqual(pendingAwardVotes(c,now),[]);
  c.periods[1].reveal_at='2026-12-20';c.periods[1].closed=null;assert.deepEqual(pendingAwardVotes(c,now),[]);
  c.periods[1].closed=false;assert.deepEqual(pendingAwardVotes(c,Date.parse('2030-01-01')),['year']);
});
test('once-a-day key follows Moscow midnight and copy links directly to the pending nomination',()=>{
  assert.equal(reminderDay(Date.parse('2026-12-19T20:59:59Z')),'2026-12-19');
  assert.equal(reminderDay(Date.parse('2026-12-19T21:00:00Z')),'2026-12-20');
  assert.equal(awardReminderCopy(['year']).href,'awards.html?tab=year');
  assert.match(awardReminderCopy(['month','year']).message,/сотрудника месяца и сотрудника года/);
  assert.doesNotMatch(awardReminderCopy(['year']).message,/месяца/);
  assert.match(awardReminderCopy(['month']).note,/победителя выберут без вашего участия/);
  assert.doesNotMatch(awardReminderCopy(['month']).note,/случайн|рандом/);
});
test('common navigation loads the reminder lazily without making the initial profile load depend on voting',async()=>{
  const nav=await readFile(new URL('../js/nav.js',import.meta.url),'utf8'),awards=await readFile(new URL('../js/awards.js',import.meta.url),'utf8');
  assert.match(nav,/void import\('\.\/features\/awardReminder\.js'\)/);
  assert.doesNotMatch(nav,/^import .*awardReminder/m);
  assert.match(awards,/searchParams\.get\('tab'\)==='year'\)selectTab\(\$\('tabYear'\)\)/);
});
