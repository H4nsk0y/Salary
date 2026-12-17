import test from 'node:test';
import assert from 'node:assert/strict';
import {awardDeadline,awardCountdown} from '../js/features/awardSchedule.js';
test('award deadlines use Moscow noon, December exceptions and the actual last day of a month',()=>{
  for(const [kind,start,expected] of [['year','2026-01-01','2026-12-29T09:00:00Z'],['month','2026-12-01','2026-12-28T09:00:00Z'],['month','2027-01-01','2027-01-31T09:00:00Z'],['month','2028-02-01','2028-02-29T09:00:00Z'],['month','2027-02-01','2027-02-28T09:00:00Z']])assert.equal(awardDeadline(kind,start),Date.parse(expected));
  assert.equal(awardCountdown(90061000,0),'1 д 01:01:01');assert.equal(awardCountdown(1000,1000),'Итоги объявлены');
});
