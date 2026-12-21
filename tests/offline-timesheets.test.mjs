import assert from "node:assert/strict";
import test from "node:test";
import { saveOfflineTimesheet, loadOfflineTimesheet } from "../js/features/offlineTimesheets.js";
import { readableClientError, classifyClientError } from "../js/clientErrorInsights.js";

const storage = new Map();
globalThis.localStorage = { get length(){return storage.size;}, key:index=>[...storage.keys()][index]??null, removeItem:key=>storage.delete(key), getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
const authKey = "sb-lwxrorxqikwlrbaxoygv-auth-token";
const login = id => storage.set(authKey, JSON.stringify({ user: { id } }));

test("offline copies are account-bound, contain shifts only and expire after fourteen days", () => {
  storage.clear(); login("alice");
  saveOfflineTimesheet({ userId: "alice", page: "table", title: "Личный табель", year: 2026, month: 11,
    rows: [{ name: "Сотрудник", position: "egais_operator", dayHours: [11, 0], nightHours: [0, 7], leaveType: [null, "vacation"],
      oklad: 60000, moneySnapshot: { oklad: 60000 }, paySummary: { actual: 50000 }, shiftComments: ["Private"] }] });
  const cached = loadOfflineTimesheet("table");
  assert.equal(cached.rows[0].day[0], "11");
  assert.equal(cached.rows[0].night[1], "7");
  assert.doesNotMatch(JSON.stringify(cached), /60000|50000|Private|moneySnapshot|paySummary/);
  assert.equal(loadOfflineTimesheet("table", { month: 10 }), null);
  login("bob"); assert.equal(loadOfflineTimesheet("table"), null);
  saveOfflineTimesheet({ userId: "alice", page: "table", rows: [] });
  assert.equal(loadOfflineTimesheet("table"), null);
  storage.delete(authKey); assert.equal(loadOfflineTimesheet("table"), null);
  login("alice");
  const key = [...storage.keys()].find(key => key.includes("readonly-timesheet"));
  storage.set(key, JSON.stringify({ ...cached, savedAt: new Date(Date.now() - 15 * 86400000).toISOString() }));
  assert.equal(loadOfflineTimesheet("table"), null);
});

test("a copy of another department is not offered for the requested department", () => {
  storage.clear(); login("alice");
  saveOfflineTimesheet({ userId: "alice", page: "admin", departmentKey: "egais", title: "ЕГАИС", year: 2026, month: 11, rows: [] });
  assert.ok(loadOfflineTimesheet("admin", { departmentKey: "egais" }));
  assert.equal(loadOfflineTimesheet("admin", { departmentKey: "warehouse" }), null);
  storage.set("alvisa.readonly-timesheet.v1:alice:admin", "invalid");
  assert.ok(loadOfflineTimesheet("admin"));
});

test("real journal error groups have clear explanations without invented causes", () => {
  for (const message of ["The requested module './calc.js' does not provide an export named 'computePaymentSplit'",
    "The requested module './vacationPay.js' does not provide an export named 'countPaidVacationDays'",
    "The requested module './features/autosavePreference.js' does not provide an export named 'isManualSaveWarningEnabled'"]) {
    assert.equal(classifyClientError({ message }).code, "JS-VERSION-001");
  }
  assert.equal(classifyClientError({ message: "Edge Function returned a non-2xx status code" }).code, "PUSH-SERVER-001");
  assert.match(readableClientError("Failed to fetch"), /VPN/);
  assert.match(readableClientError("JWT expired"), /Сеанс/);
  assert.match(readableClientError("permission denied for table profiles"), /не разрешил/);
  assert.equal(readableClientError("Порядок не сохранён"), "Порядок не сохранён");
  assert.equal(readableClientError(null), "");
});

test('offline storage keeps multiple department/month copies, caps retention and clears only the specified account', async()=>{
  const {clearOfflineTimesheets}=await import('../js/features/offlineTimesheets.js');
  storage.clear();login('alice');
  for(let month=0;month<12;month++)saveOfflineTimesheet({userId:'alice',page:'admin',departmentKey:'egais',title:'ЕГАИС',year:2026,month,rows:[]});
  assert.ok(loadOfflineTimesheet('admin',{departmentKey:'egais',year:2026,month:0}));
  assert.ok(loadOfflineTimesheet('admin',{departmentKey:'egais',year:2026,month:11}));
  saveOfflineTimesheet({userId:'alice',page:'admin',departmentKey:'warehouse',title:'Склад',year:2026,month:11,rows:[]});
  assert.equal([...storage.keys()].filter(key=>key.startsWith('alvisa.readonly-timesheet.v1:alice:')).length,12);
  assert.ok(loadOfflineTimesheet('admin',{departmentKey:'warehouse',month:11}));
  clearOfflineTimesheets('bob');assert.ok(loadOfflineTimesheet('admin'));
  clearOfflineTimesheets('alice');assert.equal(loadOfflineTimesheet('admin'),null);
});
