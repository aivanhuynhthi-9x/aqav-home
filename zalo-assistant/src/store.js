// Lưu dữ liệu vào data/db.json (đơn giản, không cần cài database).
import fs from "node:fs";
import path from "node:path";

const DIR = path.resolve("data");
const FILE = path.join(DIR, "db.json");
const MAX_MSG_PER_THREAD = 300;

const empty = () => ({
  owner: null, // { uid, name }
  seq: { task: 0, draft: 0 },
  tasks: [], // { id, title, due, threadId, threadName, from, status, created, remindedBefore, remindedDue }
  drafts: [], // { id, threadId, threadType, threadName, sender, original, draft, status, created }
  threads: {}, // threadId -> { name, type }
  messages: {}, // threadId -> [{ ts, uid, name, text, isOwner }]
  lastSummaryTs: {}, // threadId -> ts
  lastDigest: null, // "YYYY-MM-DD"
});

fs.mkdirSync(DIR, { recursive: true });
export const db = fs.existsSync(FILE) ? { ...empty(), ...JSON.parse(fs.readFileSync(FILE, "utf8")) } : empty();

let timer = null;
export function save() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    fs.writeFileSync(FILE + ".tmp", JSON.stringify(db, null, 1));
    fs.renameSync(FILE + ".tmp", FILE);
  }, 500);
}

export function addMessage(threadId, msg) {
  const list = (db.messages[threadId] ??= []);
  list.push(msg);
  if (list.length > MAX_MSG_PER_THREAD) list.splice(0, list.length - MAX_MSG_PER_THREAD);
  save();
}

export function addTask(t) {
  const task = { id: ++db.seq.task, status: "open", created: Date.now(), ...t };
  db.tasks.push(task);
  save();
  return task;
}

export function addDraft(d) {
  const draft = { id: ++db.seq.draft, status: "pending", created: Date.now(), ...d };
  db.drafts.push(draft);
  save();
  return draft;
}

export const openTasks = () =>
  db.tasks.filter((t) => t.status === "open").sort((a, b) => (a.due ?? "9") .localeCompare(b.due ?? "9"));

export const pendingDrafts = () => db.drafts.filter((d) => d.status === "pending");
