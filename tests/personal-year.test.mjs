import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPersonalYearReview,personalYearRows} from '../js/features/personalYearStats.js';
import {calculateBudgetPayments} from '../js/features/budgetSalary.js';
import {calculateDatedPay} from '../js/features/datedPay.js';
const now=Date.parse('2026-12-17T12:00:00+03:00');
function row(month,year=2026){const length=new Date(Date.UTC(year,month+1,0)).getUTCDate();return {year,month,payload:{year,month,dayHours:Array(length).fill(0),nightHours:Array(length).fill(0),leaveType:Array(length).fill(null),isHoliday:Array(length).fill(false),isTransferredOff:Array(length).fill(false),isShortDay:Array(length).fill(false)}};}
test('annual overtime is signed monthly balance with personal absence-adjusted norms, no double subtraction',()=>{
  const jan=row(0),feb=row(1);
  jan.payload.dayHours.fill(12,0,10);jan.payload.isHoliday.fill(true,0,9);
  for(let i=11;i<16;i++)jan.payload.leaveType[i]='sick';
  // January: 176 weekday hours - 56 holidays - 40 sick = 80; worked 120 => +40.
  feb.payload.dayHours.fill(12,0,9);feb.payload.isHoliday[22]=true;
  for(let i=1;i<=5;i++)feb.payload.leaveType[i]='edu_paid';
  // Use days outside leave for the 108 worked hours.
  feb.payload.dayHours.fill(0);feb.payload.dayHours.fill(12,8,17);
  // February weekdays 160 - holiday8 - study40 =112; worked108 => -4.
  const s=buildPersonalYearReview([jan,feb],2026,{weekly_hours:40},now);
  assert.deepEqual(s.months.map(m=>m.balance),[40,-4]);assert.equal(s.annualBalance,36);
  assert.equal(s.hardestMonth.name,'Январь');assert.equal(s.easiestMonth.name,'Февраль');
});
test('night tails do not create shifts and episodes/streaks cross month boundaries',()=>{
  const jan=row(0),feb=row(1);jan.payload.dayHours[29]=3;jan.payload.nightHours[29]=7;
  jan.payload.dayHours[30]=2;jan.payload.nightHours[30]=5;
  feb.payload.dayHours[0]=11;feb.payload.dayHours[1]=11;
  jan.payload.leaveType[27]='sick';jan.payload.leaveType[28]='sick';
  feb.payload.leaveType[3]='vacation';feb.payload.isHoliday[0]=true;
  const s=buildPersonalYearReview([jan,feb],2026,{},now);
  assert.equal(s.nightShifts,1);assert.equal(s.shifts,3);assert.equal(s.longestStreak,2);
  assert.equal(s.sickEpisodes,1);assert.equal(s.sickDays,2);assert.equal(s.vacationDays,1);assert.equal(s.holidayWorkDays,1);
  jan.payload.leaveType[30]='sick';feb.payload.leaveType[0]='sick';
  assert.equal(buildPersonalYearReview([jan,feb],2026,{},now).sickEpisodes,2);
});
test('consecutive night starts and working days across January/February count correctly',()=>{
  const jan=row(0),feb=row(1);jan.payload.dayHours[30]=3;jan.payload.nightHours[30]=7;
  feb.payload.dayHours[0]=4;feb.payload.nightHours[0]=7;feb.payload.dayHours[1]=1;feb.payload.nightHours[1]=5;
  const s=buildPersonalYearReview([jan,feb],2026,{},now);assert.equal(s.nightShifts,2);assert.equal(s.longestStreak,2);
});
test('confirmed net wins, includes recorded leave, preserves actual zero and does not mutate rows',()=>{
  const jan=row(0),feb=row(1),mar=row(2);jan.payload.paySummary={calculated:{net:99999},actual:{net:40000,paidLeaveNet:2000,confirmedAt:'2026-02-10'}};
  feb.payload.paySummary={actual:{advance:10000,remaining:20000,confirmedAt:'2026-03-10'}};
  mar.payload.paySummary={calculated:{net:100},actual:{net:0,confirmedAt:'2026-04-10'}};
  const rows=[jan,feb,mar],before=structuredClone(rows),s=buildPersonalYearReview(rows,2026,{},now);
  assert.equal(s.savedPayments,72000);assert.equal(s.confirmedMoneyMonths,3);assert.equal(s.snusUnits,120);assert.deepEqual(rows,before);
});
test('missing payment data stays unknown; fallback uses existing Salary calculator and historical salary',()=>{
  const r=row(1);r.payload.dayHours[0]=11;r.payload.moneySnapshot={okladSnapshot:56000,hazardRateSnapshot:0};
  const fallback=calculateBudgetPayments(r.payload,{oklad:90000});
  assert.equal(buildPersonalYearReview([r],2026,{oklad:90000},now).savedPayments,Math.round((fallback.advance+fallback.remaining)*100)/100);
  delete r.payload.moneySnapshot;
  assert.equal(buildPersonalYearReview([r],2026,{},now).knownMoneyMonths,0);
});
test('filters other years, future months, duplicate and malformed rows; respects MSK year boundary',()=>{
  const jan=row(0),newJan={...jan,updated_at:'2026-02-01'},feb=row(1);
  assert.deepEqual(personalYearRows([jan,newJan,feb,row(0,2025),{year:2026,month:3,payload:{}}],2026,Date.parse('2026-01-15T00:00:00Z')),[newJan]);
  assert.equal(personalYearRows([row(0,2027)],2027,Date.parse('2026-12-31T21:30:00Z')).length,1);
  assert.equal(buildPersonalYearReview([],2026,{},now).annualBalance,null);
});
test('explicit 36-hour norm wins; missing calendars and invalid hours cannot invent overtime',()=>{
  const r=row(1);r.payload.normSnapshot={weeklyHours:40,baseDayHours:8};r.payload.dayHours[0]=7.2;
  const s=buildPersonalYearReview([r],2026,{weekly_hours:36},now);assert.equal(s.months[0].balance,-136.8);
  r.payload.reviewCalendarMissing=true;assert.equal(buildPersonalYearReview([r],2026,{},now).annualBalance,null);
  delete r.payload.reviewCalendarMissing;r.payload.dayHours[1]='garbage';const broken=buildPersonalYearReview([r],2026,{},now);
  assert.equal(broken.invalidDays,1);assert.equal(broken.annualBalance,null);assert.equal(broken.knownMoneyMonths,0);
});
test('salary transfer within a month reuses dated pay and its personal norms',()=>{
  const r=row(11),p=r.payload;p.dayHours[9]=11;p.dayHours[21]=11;
  p.payPeriods=[{from:'2026-12-01',through:'2026-12-20',oklad:40390,hazardRate:.04,weekly_hours:40},{from:'2026-12-21',through:'2026-12-31',oklad:56000,hazardRate:0,weekly_hours:36}];
  p.paySummary={calculated:{net:1}};const dated=calculateDatedPay(p,{tax_rate:.13});
  const s=buildPersonalYearReview([r],2026,{tax_rate:.13},now);
  assert.equal(s.savedPayments,Math.round(dated.net*100)/100);assert.equal(s.annualBalance,Math.round((dated.workedHours-dated.personalNorm)*100)/100);
});
test('work time comparison converts hours to full days and approximate thirty-day months',()=>{
  const rows=Array.from({length:6},(_,month)=>row(month));
  for(const r of rows)r.payload.dayHours.fill(10);
  rows[5].payload.dayHours[0]=0;rows[5].payload.dayHours[1]=0;
  const s=buildPersonalYearReview(rows,2026,{},now);
  assert.equal(s.totalHours,1790);assert.equal(s.fullWorkDays,74);assert.equal(s.workMonths,2.5);
});
