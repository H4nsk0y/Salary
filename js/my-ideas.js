import { requireSession } from './auth.js';
import { listMyProjectIdeas, getMyProjectIdea } from './db.js';
import { IDEA_STATUSES, ideaDate, ideaElement as el, renderIdeaReplies, ideaError } from './features/ideaReplies.js';

const list = document.getElementById('myIdeasList'), status = document.getElementById('myIdeasStatus');
const error = document.getElementById('myIdeasError'), refresh = document.getElementById('refreshIdeasBtn'), more = document.getElementById('moreIdeasBtn');
let lastId = null, loading = false, authenticated = false;
const knownIds = new Set();
function render(row) {
  const card = el('article','idea-card'); card.id = `idea-${row.id}`;
  const head = el('div','idea-card-head');
  head.append(el('strong','',`Заявка №${row.id}`),el('span',`idea-status status-${row.status}`,IDEA_STATUSES[row.status] ?? row.status));
  const time = el('time','idea-date',ideaDate(row.created_at)); time.dateTime = row.created_at;
  card.append(head,el('p','idea-text',row.idea_text),time,renderIdeaReplies(row.replies));
  list.append(card);
}
async function load(reset = false) {
  if (loading || !authenticated) return;
  loading = true; refresh.disabled = true; more.disabled = true; error.hidden = true; status.textContent = 'Загружаю…';
  try {
    const rows = await listMyProjectIdeas(reset ? null : lastId);
    if (reset) { list.replaceChildren(); knownIds.clear(); lastId = null; }
    for (const row of rows) {
      if (!knownIds.has(String(row.id))) { render(row); knownIds.add(String(row.id)); }
    }
    if (rows.length) lastId = rows.at(-1).id;
    more.hidden = rows.length < 30;
    if (reset && /^#idea-\d+$/.test(location.hash)) {
      const id = location.hash.slice(6);
      if (!knownIds.has(id)) {
        const target = await getMyProjectIdea(id);
        if (target) { render(target); knownIds.add(String(target.id)); }
      }
      document.getElementById(location.hash.slice(1))?.scrollIntoView({block:'start'});
    }
    status.textContent = knownIds.size ? `Заявок: ${knownIds.size}` : 'Вы пока не отправляли заявок.';
  } catch (e) { error.textContent = ideaError(e); error.hidden = false; status.textContent = 'Не удалось обновить заявки'; }
  finally { loading = false; refresh.disabled = false; more.disabled = false; }
}
document.getElementById('newIdeaBtn').addEventListener('click',async () => {
  if (!authenticated) return;
  try { const { openIdeaDialog } = await import('./ideaDialog.js'); openIdeaDialog({openSiteForm:true}); }
  catch { error.textContent = 'Не удалось открыть форму. Проверьте соединение и повторите.'; error.hidden = false; }
});
refresh.addEventListener('click',()=>void load(true)); more.addEventListener('click',()=>void load());
document.addEventListener('project-idea-submitted',()=>void load(true));
async function init() {
  try { await requireSession(); }
  catch { location.href = 'login.html?next=my-ideas.html'; return; }
  authenticated = true;
  await load(true);
}
void init();
