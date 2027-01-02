import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const bytes = (path) => statSync(new URL(path, root)).size;
// Git serves LF files; Windows checkouts may use CRLF without changing the shipped code.
const scriptBytes = (path) => Buffer.byteLength(read(path).replace(/\r\n/g, "\n"), "utf8");

function listJavaScriptFiles(directory = "js") {
  return readdirSync(new URL(`${directory}/`, root), { withFileTypes: true }).flatMap((entry) => {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return listJavaScriptFiles(path);
    return entry.isFile() && entry.name.endsWith(".js") ? [path] : [];
  });
}

test("static application stays inside conservative size budgets", () => {
  const scripts = listJavaScriptFiles();
  // Legal/consent modules have a separate, bounded budget; the core budget is unchanged.
  const privacyBytes = ['privacyConfig', 'privacyConsent', 'privacyPage', 'diagnosticPrivacy'].reduce((sum, name) => sum + scriptBytes(`js/${name}.js`), 0);
  assert.ok(privacyBytes <= 12_000, `privacy JavaScript grew to ${privacyBytes} bytes`);
  const totalScriptBytes = scripts.reduce((total, path) => total + scriptBytes(path), 0) - privacyBytes;
  const largestScriptBytes = Math.max(...scripts.map(scriptBytes));
  const motivationBytes = scriptBytes("js/features/shiftMotivation.js") + scriptBytes("js/features/shiftMotivationScreen.js");

  // Includes maps, budget, seasonal features, diagnostics, offline guards and the optional fortune scene.
  // This is the repository total, not the payload downloaded by one page.
  // Reserve 16 KB for the new screen and its integration with the screensaver.
  assert.ok(motivationBytes <= 16_000, `motivation JavaScript grew to ${motivationBytes} bytes`);
  // Includes the sender's accepted/pending receipt list, loaded only with the checklist.
  assert.ok(scriptBytes("js/features/checklistHandover.js") <= 11_000, "handover UI exceeded 11 KB");
  // Another 12 KB covers checklist handover UI, RPC wrappers and deadline refresh.
  // Dated salary periods and owner-only transfer controls share the existing calculator.
  assert.ok(scriptBytes("js/features/datedPay.js") <= 10_000, "dated pay calculator exceeded 10 KB");
  assert.ok(scriptBytes("js/features/ownerEmployeeTransfer.js") <= 10_000, "transfer UI exceeded 10 KB");
  // Voting and the optional ceremony are loaded only on their own pages.
  // Includes December-only annual nomination visibility and submission guards.
  assert.ok(scriptBytes('js/awards.js') <= 17_500, 'awards page exceeded 17.5 KB');
  assert.ok(scriptBytes('js/features/awardProposals.js') <= 14_000, 'lazy candidate moderation exceeded 14 KB');
  assert.ok(scriptBytes('js/features/installOnboarding.js') + scriptBytes('js/features/installOnboardingModel.js') <= 12_000, 'optional install onboarding exceeded 12 KB');
  assert.ok(scriptBytes('js/features/personalYearStats.js') + scriptBytes('js/features/personalYearReview.js') <= 22_000, 'lazy personal review exceeded 22 KB');
  assert.ok(scriptBytes('js/features/awardReveal.js') <= 12_000, 'award ceremonies exceeded 12 KB');
  assert.ok(scriptBytes('js/features/monthlyAwardMessages.js') <= 2_000, 'monthly messages exceeded 2 KB');
  assert.ok(scriptBytes('js/features/annualAwardReveal.js') <= 15_000, 'annual ceremony exceeded 15 KB');
  assert.ok(scriptBytes('js/features/annualAwardAudio.js') <= 4_000, 'decoded ceremony audio exceeded 4 KB');
  assert.ok(scriptBytes('js/features/awardSchedule.js') + scriptBytes('js/features/awardPortrait.js') + scriptBytes('js/features/monthlyAwardMusic.js') <= 5_000, 'award scheduling, portraits and beat detection exceeded 5 KB');
  assert.ok(scriptBytes('js/features/annualAwardPlayback.js') <= 5_000, 'ceremony playback exceeded 5 KB');
  assert.ok(scriptBytes('js/features/annualAwardVisuals.js') <= 10_000, 'animated ceremony scenes exceeded 10 KB');
  assert.ok(scriptBytes('js/features/timesheetMerge.js')<=7_000,'timesheet merging exceeded 7 KB');
  assert.ok(scriptBytes('js/features/timesheetExport.js')+scriptBytes('js/features/timesheetExportModel.js')+scriptBytes('js/features/timesheetWorkbook.js')<=28_000,'optional Excel export exceeded 28 KB');
  assert.ok(bytes('vendor/exceljs/exceljs-4.4.0.min.js')<=1_000_000,'optional pinned Excel browser bundle exceeded 1 MB');
  // Follow-up screens: local picker, shared yearly preparation, draft/conflict handling and diagnostics.
  // These modules are page-specific, not additional code on every first load.
  // Candidate proposals are an optional dialog loaded only after an explicit click.
  // Reserve 6 KB for shared strict training validation and annual-season controls.
  assert.ok(totalScriptBytes <= 1_475_000 + 16_000 + 12_000 + 22_000 + 26_000 + 5_000 + 44_000 + 25_000 + 15_000 + 28_000 + 40_000 + 14_000 + 6_000, `application JavaScript grew to ${totalScriptBytes} bytes`);
  assert.ok(largestScriptBytes <= 155_000, `a JavaScript module grew to ${largestScriptBytes} bytes`);
  assert.ok(bytes("styles/tailwind.css") <= 80_000, "compiled Tailwind CSS exceeded 80 KB");
  for (const page of ["admin", "calculator", "profile", "table"]) {
    assert.ok(bytes(`styles/pages/${page}.css`) <= 60_000, `${page} page CSS exceeded 60 KB`);
  }
});

test("rare features stay outside the initial page load", () => {
  for (const page of ["calculator", "profile", "table"]) {
    const html = read(`${page}.html`);
    assert.doesNotMatch(html, /driver\.min\.(?:css|js)/);
    assert.doesNotMatch(html, /styles\/tour\.css/);
    assert.match(html, /features\/tourBootstrap\.js/);
  }

  assert.doesNotMatch(read("js/table.js"), /^import .*payslipImport/m);
  assert.match(read("js/table.js"), /await import\("\.\/payslipImport\.js/);

  const adminScript = read("js/admin.js");
  assert.doesNotMatch(adminScript, /^import .*adminScheduleTools/m);
  assert.match(adminScript, /import\("\.\/features\/adminScheduleTools\.js/);

  const profileScript = read("js/profile.js");
  assert.doesNotMatch(profileScript, /^import .*vacationCalendar/m);
  assert.match(profileScript, /import\("\.\/vacationCalendar\.js/);
  assert.doesNotMatch(profileScript, /^import .*vacationPay/m);
  assert.match(profileScript, /import\("\.\/vacationPay\.js/);

  const nav = read("js/nav.js");
  assert.doesNotMatch(nav, /import .*budget(?:Model|Repository|Salary)?\.js/);
  assert.doesNotMatch(read("js/features/festiveBootstrap.js"), /^import .*festiveEvent/m);
  assert.match(read("js/features/festiveBootstrap.js"), /await import\("\.\/festiveEvent\.js"\)/);
  assert.match(nav, /^import \{ createSiteSearchWidget \} from "\.\/siteSearch\.js";/m);
  assert.match(nav, /await import\("\.\/features\/navigationNotifications\.js/);
  assert.match(nav, /import\("\.\/idleScreenSaver\.js/);
});

test("page behavior is cacheable and common modules are not connected twice", () => {
  const htmlFiles = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".html"))
    .map((entry) => entry.name);

  for (const file of htmlFiles) {
    const html = read(file);
    assert.doesNotMatch(html, /<script\b(?![^>]*\bsrc=)[^>]*>/i, `${file} contains inline JavaScript`);
    assert.doesNotMatch(html, /\son[a-z]+\s*=/i, `${file} contains an inline event handler`);
    if (html.includes("script-src")) {
      assert.doesNotMatch(html, /script-src[^;]*'unsafe-inline'/, `${file} permits inline JavaScript`);
    }
    if (!["calculator.html", "profile.html", "table.html"].includes(file)) {
      assert.doesNotMatch(html, /unpkg\.com/, `${file} permits the tour CDN without using tours`);
    }
    if (html.includes("./js/nav.js")) {
      assert.doesNotMatch(html, /src="\.\/js\/footer\.js/, `${file} connects the common footer twice`);
    }
  }

  const calculator = read("calculator.html");
  assert.match(calculator, /features\/calculatorPrivacy\.js/);
  assert.doesNotMatch(calculator, /attachPeek|attachResultsToggle/);
});

test("money animations reuse formatters and cancel stale frames", () => {
  for (const file of ["js/app.js", "js/table.js"]) {
    const script = read(file);
    assert.match(script, /const rubFormatters = new Map\(\)/);
    assert.match(script, /const numberAnimationFrames = new WeakMap\(\)/);
    assert.match(script, /cancelAnimationFrame\(activeFrame\)/);
  }
});

test("retired heavyweight features cannot return through active pages", () => {
  const admin = read("admin.html");
  const support = read("support.html");

  assert.doesNotMatch(admin, /ExcelJS|exceljs|tabel-template/i);
  assert.doesNotMatch(support, /support-game|easter|canvas/i);
  assert.doesNotMatch(read("profile.html"), /easterEggBadge|profile-easter/i);
});

test("profile reads are shared and admin saves only changed employees", () => {
  const auth = read("js/auth.js");
  const db = read("js/db.js");
  const admin = read("js/admin.js");

  assert.match(auth, /let sessionPromise = null/);
  assert.match(auth, /if \(!sessionPromise\)/);
  assert.match(db, /let myAppContextPromise = null/);
  assert.match(db, /supabase\.rpc\("get_my_app_context"\)/);
  assert.match(db, /let allDepartmentsPromise = null/);
  assert.match(db, /return getMyAppContext\(\{ fresh \}\)\.then\(\(context\) => context\.profile\)/);
  assert.match(db, /return getMyAppContext\(\{ fresh \}\)\.then\(\(context\) => context\.membershipDepartmentKey\)/);
  assert.match(db, /const timesheetPayloadPromises = new Map\(\)/);
  assert.match(db, /memoizeRead\(timesheetPayloadPromises, cacheKey/);
  assert.match(db, /timesheetPayloadPromises\.delete\(/);
  assert.match(db, /export async function managedLoadTimesheets/);
  assert.match(db, /\.select\("user_id, payload, updated_at"\)[\s\S]*?\.in\("user_id", ids\)/);
  assert.match(admin, /managedLoadTimesheets\(userIds, targetYear, targetMonth\)/);
  assert.doesNotMatch(admin, /Promise\.all\(userIds\.map\([^\n]*managedLoadTimesheet/);
  assert.match(admin, /currentSaveItems\(\{ changedOnly: true \}\)/);
  assert.match(admin, /dirtyUserRevisions\.has/);
  assert.match(admin, /sharedMarksRevision/);
});

test("database reads request explicit columns and share the auth gateway", () => {
  const scripts = listJavaScriptFiles().map(read).join("\n");
  const db = read("js/db.js");

  assert.doesNotMatch(scripts, /\.select\(\s*["'`]\*["'`]\s*\)/);
  assert.equal((scripts.match(/supabase\.auth\.getSession\(/g) ?? []).length, 1);
  assert.match(db, /const PROFILE_SELECT =\s*\n\s*"user_id,/);
  assert.match(db, /if \(allDepartmentsPromise\)/);
  assert.match(db, /return getMyEditorDepartmentKey\(\)/);
});
