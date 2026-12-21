import { requireSession } from "./auth.js";
import {
  getMyProfile,
  ownerApproveDepartmentPosition,
  ownerDeleteProjectIdea,
  ownerListProjectIdeas,
  ownerSetProjectIdeaStatus,
  ownerReplyProjectIdea,
  sendPushNotifications,
} from "./db.js";
import { startPresenceHeartbeat } from "./presence.js";
import { confirmDialog } from "./modal.js";
import { renderIdeaReplies, ideaError } from './features/ideaReplies.js';

const statusPill = document.getElementById("statusPill");
const errorBox = document.getElementById("errorBox");
const statusFilter = document.getElementById("statusFilter");
const refreshBtn = document.getElementById("refreshBtn");
const ideasList = document.getElementById("ideasList");
const ideasCount = document.getElementById("ideasCount");

const STATUS_LABELS = { new: "Новая", reviewed: "Рассмотрено", archived: "Архив" };
const replyDrafts = new Map();
let loadRevision = 0;
let visibleIdeas = 30, loadedIdeas = [];
const moreIdeas = element('button','ideas-button','Показать ещё');moreIdeas.type='button';moreIdeas.hidden=true;
ideasList.after(moreIdeas);
moreIdeas.addEventListener('click',()=>{visibleIdeas+=30;renderIdeas(loadedIdeas);});

function setStatus(text) { if (statusPill) statusPill.textContent = text; }
function setError(text = "") {
  if (!errorBox) return;
  errorBox.textContent = text;
  errorBox.classList.toggle("hidden", !text);
}
function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("ru-RU", { dateStyle: "medium", timeStyle: "short" });
}
function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

function statusButton(row, status, label) {
  const button = element("button", "idea-status-button", label);
  button.type = "button";
  button.disabled = row.status === status;
  button.addEventListener("click", async () => {
    button.disabled = true;
    setError("");
    try {
      await ownerSetProjectIdeaStatus(row.id, status);
      let pushWarning = "";
      if (status === "reviewed" && row.status !== "reviewed") {
        try {
          await sendPushNotifications({ type: "project_idea_reviewed", allUsers: true });
        } catch {
          pushWarning = "Статус сохранен, но push-уведомление не отправилось. Уведомление внутри сайта уже создано.";
        }
      }
      await loadIdeas();
      if (pushWarning) setError(pushWarning);
    } catch (error) {
      setError(error?.message || "Не удалось изменить статус идеи.");
      button.disabled = false;
    }
  });
  return button;
}

function deleteButton(row) {
  const button = element("button", "idea-status-button idea-delete-button", "Удалить");
  button.type = "button";
  button.addEventListener("click", async () => {
    const confirmed = await confirmDialog({
      title: "Удалить идею?",
      message: `Предложение пользователя «${row.display_name || "Пользователь"}» будет удалено без возможности восстановления.`,
      note: "Подходит для тестовых и ошибочно отправленных предложений.",
      confirmText: "Удалить",
      cancelText: "Оставить",
      tone: "danger",
    });
    if (!confirmed) return;

    button.disabled = true;
    setError("");
    try {
      await ownerDeleteProjectIdea(row.id);
      await loadIdeas();
    } catch (error) {
      setError(error?.message || "Не удалось удалить идею.");
      button.disabled = false;
    }
  });
  return button;
}

function approvePositionButton(row) {
  const proposal = row.position_proposal;
  const button = element("button", "idea-status-button", proposal.approved ? "Должность добавлена" : "Добавить должность");
  button.type = "button";
  button.disabled = proposal.approved;
  button.addEventListener("click", async () => {
    const confirmed = await confirmDialog({
      title: "Добавить должность?",
      message: `«${proposal.name}» появится в списке отдела «${proposal.department}». Профили сотрудников не изменятся.`,
      confirmText: "Добавить",
    });
    if (!confirmed) return;
    button.disabled = true;
    setError("");
    try {
      await ownerApproveDepartmentPosition(row.id);
      let pushWarning = "";
      try {
        await sendPushNotifications({ type: "project_idea_reviewed", allUsers: true });
      } catch {
        pushWarning = "Должность добавлена, но push-уведомление не отправилось.";
      }
      await loadIdeas();
      if (pushWarning) setError(pushWarning);
    } catch (error) {
      setError(error?.message || "Не удалось добавить должность.");
      button.disabled = false;
    }
  });
  return button;
}

function replyForm(row) {
  const form = element('form', 'idea-reply-form');
  const label = element('label', '', 'Ответ пользователю');
  const input = element('textarea', 'idea-reply-input');
  input.id = `idea-reply-${row.id}`; label.htmlFor = input.id;
  input.maxLength = 4000; input.rows = 3;
  input.value = replyDrafts.get(String(row.id))?.text ?? '';
  const button = element('button', 'ideas-button ideas-primary', 'Отправить ответ'); button.type = 'submit';
  const message = element('div', 'idea-reply-status'); message.setAttribute('role','status');
  let busy = false;
  input.addEventListener('input', () => {
    replyDrafts.set(String(row.id), { text: input.value, requestId: crypto.randomUUID() });
  });
  form.addEventListener('submit', async event => {
    event.preventDefault(); if (busy) return;
    const text = input.value.trim();
    if (!text || text.length > 4000) { message.textContent = 'Введите ответ от 1 до 4000 символов.'; input.focus(); return; }
    const key = String(row.id), draft = replyDrafts.get(key) ?? { text: input.value, requestId: crypto.randomUUID() };
    replyDrafts.set(key, draft);
    busy = true; button.disabled = true; input.readOnly = true; message.textContent = 'Отправляю…';
    try {
      await ownerReplyProjectIdea(row.id, text, draft.requestId);
      if (replyDrafts.get(key)?.requestId === draft.requestId) replyDrafts.delete(key);
      input.value = ''; message.textContent = 'Ответ сохранён.';
      let warning = '';
      try { await sendPushNotifications({ type: 'project_idea_reviewed', allUsers: true }); }
      catch { warning = 'Ответ сохранён и доступен пользователю, но push не отправился.'; }
      await loadIdeas();
      if (warning) setError(warning);
    } catch (error) { message.textContent = ideaError(error); }
    finally { busy = false; button.disabled = false; input.readOnly = false; }
  });
  form.append(label, input, button, message);
  return form;
}

function renderIdeas(rows) {
  ideasList.replaceChildren();
  ideasCount.textContent = `${rows.length}`;
  if (!rows.length) {
    moreIdeas.hidden = true;
    ideasList.append(element("div", "ideas-empty", "Здесь пока нет идей с выбранным статусом."));
    return;
  }

  moreIdeas.hidden = rows.length <= visibleIdeas;
  rows.slice(0,visibleIdeas).forEach((row) => {
    const card = element("article", "idea-card");
    const head = element("div", "idea-card-head");
    const author = element("div");
    author.append(element("strong", "idea-author", row.display_name || "Пользователь"));
    author.append(element("div", "idea-author-meta", [row.department_name, row.email].filter(Boolean).join(" · ") || "Без отдела"));
    const badge = element("span", `idea-status status-${row.status}`, STATUS_LABELS[row.status] || row.status);
    head.append(author, badge);
    const text = element("p", "idea-text", row.idea_text);
    const foot = element("div", "idea-card-foot");
    foot.append(element("time", "idea-date", formatDate(row.created_at)));
    const actions = element("div", "idea-actions");
    if (row.position_proposal) actions.append(approvePositionButton(row));
    actions.append(
      statusButton(row, "new", "Новая"),
      statusButton(row, "reviewed", "Рассмотрено"),
      statusButton(row, "archived", "В архив"),
      deleteButton(row)
    );
    foot.append(actions);
    card.append(head, text, renderIdeaReplies(row.replies), replyForm(row), foot);
    ideasList.append(card);
  });
}

async function loadIdeas() {
  const revision = ++loadRevision;
  refreshBtn.disabled = true;
  setStatus("Загружаю…");
  setError("");
  try {
    const rows = await ownerListProjectIdeas(statusFilter.value || null);
    if (revision !== loadRevision) return;
    loadedIdeas = rows;
    renderIdeas(rows);
    setStatus("Готово");
  } catch (error) {
    if (revision !== loadRevision) return;
    const raw = String(error?.message ?? error ?? "");
    setError(/owner_list_project_ideas|PGRST202/i.test(raw) ? "Выполните последние SQL-скрипты для идей в Supabase." : raw || "Не удалось загрузить идеи.");
    setStatus("Ошибка");
  } finally {
    if (revision === loadRevision) refreshBtn.disabled = false;
  }
}

async function init() {
  try { await requireSession(); } catch { location.href = "login.html?next=owner-ideas.html"; return; }
  const profile = await getMyProfile();
  if (profile?.role !== "owner") { location.href = "profile.html"; return; }
  startPresenceHeartbeat("Идеи пользователей");
  await loadIdeas();
}

statusFilter?.addEventListener("change", () => {visibleIdeas=30;void loadIdeas();});
refreshBtn?.addEventListener("click", () => void loadIdeas());
void init();
