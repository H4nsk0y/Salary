import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {awardDeadline,awardCountdown,isAnnualAwardSeason} from '../js/features/awardSchedule.js';
test('award deadlines use Moscow noon, December exceptions and the actual last day of a month',()=>{
  for(const [kind,start,expected] of [['year','2026-01-01','2026-12-29T09:00:00Z'],['month','2026-12-01','2026-12-28T09:00:00Z'],['month','2027-01-01','2027-01-31T09:00:00Z'],['month','2028-02-01','2028-02-29T09:00:00Z'],['month','2027-02-01','2027-02-28T09:00:00Z']])assert.equal(awardDeadline(kind,start),Date.parse(expected));
  assert.equal(awardCountdown(90061000,0),'1 д 01:01:01');assert.equal(awardCountdown(1000,1000),'Итоги объявлены');
});
test('annual nomination opens only in December by Moscow time',()=>{
  for(const [date,expected] of [['2027-01-01T00:00:00+03:00',false],['2027-11-30T23:59:59+03:00',false],['2027-12-01T00:00:00+03:00',true],['2027-12-31T23:59:59+03:00',true],['2028-01-01T00:00:00+03:00',false]])assert.equal(isAnnualAwardSeason(Date.parse(date)),expected,date);
});
test('server migration guards annual writes without deleting existing ballots or results',()=>{
  const sql=readFileSync(new URL('../supabase-sql/101_annual_awards_december.sql',import.meta.url),'utf8');
  assert.match(sql,/before insert or update on public\.staff_award_ballots/i);
  assert.match(sql,/new\.kind='year'.*Europe\/Moscow.*<>12/);
  assert.match(sql,/AWARD_YEAR_NOT_OPEN/);
  assert.doesNotMatch(sql,/delete from|truncate|drop table|grant .* to (public|anon)/i);
});
