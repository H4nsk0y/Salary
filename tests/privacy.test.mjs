import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PRIVACY_CONFIG, privacyReady, registrationConsent } from '../js/privacyConfig.js';
import { diagnosticActionTarget, redactDiagnosticText } from '../js/diagnosticPrivacy.js';
const source = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
const ready = { enabled:true,version:'2027-01-02.1',operator:{ name:'Synthetic operator',address:'Synthetic address',email:'privacy@example.test' },policyUrl:'./legal/policy-v1.html',consentUrl:'./legal/consent-v1.html' };

test('consent stays inactive until actual documents and operator are configured', () => {
  assert.equal(privacyReady(), false);
  assert.equal(registrationConsent(false), null);
  assert.equal(privacyReady(ready), true);
  for (const key of ['version','operator','policyUrl','consentUrl']) assert.equal(privacyReady({ ...ready,[key]:null }), false);
  assert.equal(privacyReady({ ...ready,consentUrl:'https://example.test/consent' }), false);
  assert.equal(privacyReady({ ...ready,policyUrl:'./legal/../private.html' }), false);
  assert.equal(PRIVACY_CONFIG.enabled, false);
});

test('explicit separate decision sends a version but never a client timestamp', () => {
  for (const value of [false,null,undefined,'true',1]) assert.throws(() => registrationConsent(value,ready));
  assert.deepEqual(registrationConsent(true,ready), { pd_consent_given:true,pd_consent_version:ready.version });
});

test('diagnostic action no longer transmits names, values, aria labels or IDs', () => {
  const target = { tagName:'BUTTON',id:'employee-sensitive',value:'salary',getAttribute(){ throw new Error('attributes must not be read'); } };
  assert.equal(diagnosticActionTarget(target), 'button');
  assert.equal(diagnosticActionTarget({tagName:'unsafe<tag>'}), 'element');
});

test('common credentials, emails and request URLs are redacted in diagnostics', () => {
  const input = 'a@example.test https://example.test/?secret=foo Bearer example-secret access_token=another-secret password="sensitive-value" eyJtest.eyJbody.signature';
  const clean = redactDiagnosticText(input);
  for (const secret of ['a@example.test','example-secret','another-secret','sensitive-value','eyJtest','secret=foo']) assert.ok(!clean.includes(secret));
  assert.equal(redactDiagnosticText('abcdef',3), 'abc');
});

test('registration and existing users use separate consent UI without enabling email verification', async () => {
  assert.match(await source('login.html'), /id="registrationConsent" type="checkbox" disabled/);
  assert.match(await source('js/login.js'), /registrationConsent\(document/);
  assert.match(await source('js/nav.js'), /showPrivacyConsentPrompt\(session\)/);
  assert.doesNotMatch(await source('js/auth.js'), /email_confirm\s*:\s*true|shouldCreateUser\s*:\s*false/);
});

test('consent ledger has RLS, own-user access, server time and no destructive account operations', async () => {
  const sql = await source('supabase-sql/102_privacy_consent_preparation.sql');
  assert.equal((sql.match(/enable row level security/g) || []).length,3);
  assert.match(sql,/user_id = auth\.uid\(\)/);
  assert.match(sql,/PRIVACY_VERSION_INACTIVE/);
  assert.match(sql,/PRIVACY_DOCUMENT_IMMUTABLE/);
  assert.match(sql,/after insert on auth\.users/);
  assert.match(sql,/clock_timestamp\(\)/);
  assert.doesNotMatch(sql,/delete from|drop table|update public\.(profiles|timesheets)|grant .* to anon/i);
});

test('privacy information is independent of database, external fonts and third-party scripts', async () => {
  const html = await source('legal/privacy.html');
  assert.doesNotMatch(html,/<(?:script|link)[^>]+(?:src|href)=["']https?:/i);
  assert.match(html,/информационный раздел их не заменяет/);
  for (const path of ['login.html','settings.html','js/footer.js']) assert.match(await source(path),/privacy\.html/);
});
