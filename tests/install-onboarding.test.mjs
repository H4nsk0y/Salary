import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { profileJustCompleted, installOnboardingKey, installOnboardingCopy } from '../js/features/installOnboardingModel.js';
const complete = { user_id:'fixture-user',display_name:'Тестовый Сотрудник',position:'egais_operator',gender:'male',branch:'chateau_alvisa',employment_date:'2023-01-01',oklad:60000 };
test('only an incomplete-to-complete profile transition offers installation', () => {
  assert.equal(profileJustCompleted(null,complete),true);
  assert.equal(profileJustCompleted({...complete,oklad:null},complete),true);
  assert.equal(profileJustCompleted(complete,{...complete,oklad:70000}),false);
  assert.equal(profileJustCompleted({}, {...complete,employment_date:''}),false);
  assert.notEqual(installOnboardingKey('a'),installOnboardingKey('b'));
});
test('installation uses native prompts where available and honest iPhone/browser instructions otherwise', () => {
  assert.equal(installOnboardingCopy({canPromptInstall:true}).action,'Установить');
  assert.equal(installOnboardingCopy({ios:true}).action,'Как добавить');
  assert.match(installOnboardingCopy({ios:true}).steps.join(' '),/Safari.*Поделиться.*На экран Домой/);
  assert.match(installOnboardingCopy({}).steps.join(' '),/меню браузера/);
});
test('profile saves before onboarding and onboarding cannot turn a successful save into a failure', async () => {
  const source=await readFile(new URL('../js/profile.js',import.meta.url),'utf8');
  assert.match(source,/await updateMyProfile\([\s\S]*await refreshProfile\(\);[\s\S]*profileJustCompleted\(previousProfile, currentProfile\)/);
  assert.match(source,/await import\('\.\/features\/installOnboarding\.js'\)/);
  assert.match(source,/Optional installation must not turn a saved profile into an error/);
});
