import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { getMissingRequiredProfileFields } from "../js/profileCompletion.js";

test("assigned department members stay visible without an employment date", async () => {
  const source = await readFile(new URL("../js/db.js",import.meta.url),"utf8");
  const start = source.indexOf("export async function listManagedDepartmentMembers(");
  const end = source.indexOf("export async function listEgaisDepartmentTimesheetView(",start);
  const members = ["Сотрудник А","Сотрудник Б"].map((display_name,i)=>({user_id:String(i),display_name,position:"loader",gender:"male",branch:"chateau_alvisa",employment_date:null,oklad:40000}));
  const context = vm.createContext({
    supabase:{rpc:async(name,args)=>{assert.equal(name,"list_managed_department_members");assert.equal(args.p_department_key,"warehouse");return {data:members,error:null};}},
    normalizeWeeklyHours:value=>value ?? 40,
  });
  vm.runInContext(source.slice(start,end).replace(/^export /gm,""),context);
  const result=await context.listManagedDepartmentMembers("warehouse");
  assert.equal(result.length,2);
  assert.equal(result[0].employment_date,null);
  assert.deepEqual(getMissingRequiredProfileFields(members[0]),["employment_date"]);
  assert.equal(result[0].weekly_hours,40);
});

test("day navigation centers scaled cells using their visible coordinates", async () => {
  const source=await readFile(new URL("../js/admin.js",import.meta.url),"utf8");
  const fn=source.match(/function scrollTableToColumn\(dayIdx0\) \{[\s\S]*?\n\}/)[0];
  let actual;
  const scroller={clientWidth:1000,clientLeft:1,scrollLeft:300,getBoundingClientRect:()=>({left:50}),
    querySelector:()=>({getBoundingClientRect:()=>({width:152})}),scrollTo:value=>{actual=value.left;}};
  const context=vm.createContext({tableScrollable:scroller,tableScrollableOdyssey:null,mobileActiveState:null,
    columnCells:[[{getBoundingClientRect:()=>({left:550,width:46.4})}]],isMobileNow:()=>false,requestHorizontalScrollStateSync(){}});
  vm.runInContext(fn,context);
  context.scrollTableToColumn(0);
  assert.ok(Math.abs(actual-246.2)<.01);
});
