import "dotenv/config";
import fs from "node:fs";
import { Zalo, ThreadType } from "zca-js";
import { db, save, addMessage, addTask, addDraft, openTasks, pendingDrafts } from "./store.js";
import * as ai from "./ai.js";

const SESSION = "data/session.json";
const DELAY = (+process.env.ANALYZE_DELAY_SEC || 90) * 1000;
const REMIND_MS = (+process.env.REMIND_BEFORE_MIN || 60) * 60000;
const DIGEST_HOUR = +(process.env.DIGEST_HOUR ?? 8);
const log = (...a) => console.log(new Date().toLocaleTimeString("vi-VN"), ...a);

if (!process.env.ANTHROPIC_API_KEY) log("⚠️  Chưa có ANTHROPIC_API_KEY trong .env — phần AI sẽ lỗi.");

// ---------- Đăng nhập ----------
const zalo = new Zalo({ selfListen: false, logging: false });
let api;
if (fs.existsSync(SESSION)) {
  try {
    api = await zalo.login(JSON.parse(fs.readFileSync(SESSION, "utf8")));
  } catch (e) {
    log("Phiên cũ hết hạn, đăng nhập lại bằng QR.", e.message);
  }
}
if (!api) {
  log("Mở file qr.png trong thư mục này, dùng app Zalo của ACC TRỢ LÝ quét mã.");
  api = await zalo.loginQR({ qrPath: "qr.png" }, (ev) => {
    if (ev.type === 0) ev.actions.saveToFile("qr.png").then(() => log("Đã tạo qr.png"));
    if (ev.type === 1) { log("QR hết hạn, tạo mã mới..."); ev.actions.retry(); }
    if (ev.type === 2) log("Đã quét bởi", ev.data.display_name, "— bấm Đăng nhập trên điện thoại.");
    if (ev.type === 4) fs.writeFileSync(SESSION, JSON.stringify(ev.data));
  });
  fs.rmSync("qr.png", { force: true });
}
const selfId = api.getOwnId();
log("✅ Đã đăng nhập. ID trợ lý:", selfId);

// ---------- Tiện ích ----------
const vnTime = (iso) => (iso ? new Date(iso + ":00+07:00") : null);
const isLate = (t, now = Date.now()) => !!t.due && vnTime(t.due) < now;
const fmtDue = (iso) =>
  iso ? vnTime(iso).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", hour12: false }) : "không hạn";
const textOf = (c) => (typeof c === "string" ? c : c?.title || c?.description || c?.href ? [c.title, c.description, c.href].filter(Boolean).join(" ") : "[sticker/ảnh/tệp]");
const toOwner = (text) =>
  db.owner ? api.sendMessage(text, db.owner.uid, ThreadType.User).catch((e) => log("Lỗi gửi chị:", e.message)) : null;
const threadList = () => Object.entries(db.threads).filter(([id]) => id !== db.owner?.uid);

async function threadName(threadId, isGroup, fallback) {
  if (db.threads[threadId]?.name) return db.threads[threadId].name;
  let name = fallback;
  try {
    if (isGroup) name = (await api.getGroupInfo(threadId)).gridInfoMap[threadId]?.name || name;
  } catch {}
  db.threads[threadId] = { name, type: isGroup ? ThreadType.Group : ThreadType.User };
  save();
  return name;
}

// ---------- Nhận tin ----------
const pending = new Map(); // threadId -> { timer, first }

api.listener.on("message", async (msg) => {
  try {
    if (msg.isSelf) return;
    const isGroup = msg.type === ThreadType.Group;
    const uid = msg.data.uidFrom;
    const text = textOf(msg.data.content);
    const isOwner = uid === db.owner?.uid;

    // Chị nhắn riêng cho trợ lý = ra lệnh
    if (!isGroup && (isOwner || /^dangky\s/i.test(text))) return await ownerCommand(uid, msg.data.dName, text.trim());

    const name = await threadName(msg.threadId, isGroup, msg.data.dName);
    addMessage(msg.threadId, { ts: +msg.data.ts, uid, name: msg.data.dName, text, isOwner });
    if (isOwner) return; // chị nói trong nhóm: chỉ lưu làm ngữ cảnh

    // Gom tin, đợi DELAY sau tin cuối (tối đa 10 phút) rồi mới gọi AI
    const p = pending.get(msg.threadId) ?? { first: Date.now() };
    clearTimeout(p.timer);
    const wait = Math.min(DELAY, Math.max(0, p.first + 600000 - Date.now()));
    p.timer = setTimeout(() => analyze(msg.threadId).catch((e) => log("Lỗi phân tích:", e.message)), wait);
    pending.set(msg.threadId, p);
  } catch (e) {
    log("Lỗi xử lý tin:", e.message);
    if (msg.data.uidFrom === db.owner?.uid) toOwner("❌ Lỗi: " + e.message);
  }
});

const lastAnalyzed = {}; // threadId -> ts tin cuối đã phân tích
async function analyze(threadId) {
  pending.delete(threadId);
  const all = db.messages[threadId] ?? [];
  const since = lastAnalyzed[threadId] ?? db.threads[threadId]?.analyzedTs ?? 0;
  const fresh = all.filter((m) => m.ts > since);
  if (!fresh.some((m) => !m.isOwner)) return;
  const context = all.filter((m) => m.ts <= since).slice(-20);
  const t = db.threads[threadId];
  const isGroup = t.type === ThreadType.Group;

  const r = await ai.analyzeThread({ threadName: t.name, isGroup, context, fresh });
  lastAnalyzed[threadId] = t.analyzedTs = fresh.at(-1).ts;
  save();
  if (!r) return;
  log(`[${t.name}] ${r.gist} | việc: ${r.tasks.length} | cần trả lời: ${r.needs_reply}`);

  const lines = [];
  for (const x of r.tasks) {
    const task = addTask({ title: x.title, due: x.due, threadId, threadName: t.name });
    lines.push(`📌 Việc #${task.id}: ${task.title} (${fmtDue(task.due)})`);
  }
  if (r.needs_reply && r.draft) {
    const last = fresh.filter((m) => !m.isOwner).at(-1);
    const d = addDraft({ threadId, threadType: t.type, threadName: t.name, sender: r.reply_to || last.name, original: last.text, draft: r.draft });
    lines.push(
      `💬 Nháp #${d.id} trả lời ${d.sender}:\n"${d.draft}"\n→ ok ${d.id} | sua ${d.id} <nội dung> | bo ${d.id}`,
    );
  }
  if (lines.length)
    toOwner(`${r.urgent ? "🔴 KHẨN · " : ""}${isGroup ? "👥" : "👤"} ${t.name}\n${r.gist}\n\n${lines.join("\n\n")}`);
}

// ---------- Lệnh của chị ----------
const HELP = `Lệnh trợ lý:
viec — xem việc đang mở
them <việc + hạn> — thêm việc (vd: them gửi báo giá anh Nam 3h chiều thứ 6)
xong <số> — đánh dấu xong · xoa <số> — xoá việc
ok <số> — gửi nháp · sua <số> <nội dung> — gửi nội dung khác · bo <số> — bỏ nháp
nhap — xem nháp đang chờ
tomtat — tóm tắt các nhóm từ lần trước · tomtat <tên> — tóm 1 nhóm
nhom — danh sách nhóm/người · gui <số> <nội dung> — nhắn vào nhóm/người đó
Hoặc hỏi tự do, vd: "hôm nay chị còn gì chưa làm?"`;

async function ownerCommand(uid, dName, text) {
  const [cmd0, ...rest] = text.split(/\s+/);
  const cmd = cmd0.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
  const arg = rest.join(" ");
  const n = parseInt(rest[0]);

  if (cmd === "dangky") {
    if (db.owner && db.owner.uid !== uid) return;
    if (arg !== process.env.OWNER_PIN) return api.sendMessage("Sai mã PIN.", uid, ThreadType.User);
    db.owner = { uid, name: dName };
    save();
    return toOwner(`Chào chị ${dName}, em đã sẵn sàng 👋\n\n${HELP}`);
  }

  const draft = () => db.drafts.find((d) => d.id === n && d.status === "pending");
  const task = () => db.tasks.find((t) => t.id === n && t.status === "open");

  switch (cmd) {
    case "help": case "?": case "lenh":
      return toOwner(HELP);
    case "viec": {
      const ts = openTasks();
      return toOwner(ts.length ? "Việc đang mở:\n" + ts.map((t) => `#${t.id} ${t.title} — ${fmtDue(t.due)}${isLate(t) ? " ⚠️ trễ" : ""}`).join("\n") : "Không còn việc nào 🎉");
    }
    case "them": {
      const p = await ai.parseTask(arg);
      const t = addTask({ title: p.title, due: p.due, threadName: "chị tự thêm" });
      return toOwner(`📌 Đã thêm #${t.id}: ${t.title} (${fmtDue(t.due)})`);
    }
    case "xong": case "xoa": {
      const t = task();
      if (!t) return toOwner("Không tìm thấy việc #" + rest[0]);
      t.status = cmd === "xong" ? "done" : "deleted";
      save();
      return toOwner(`${cmd === "xong" ? "✅ Xong" : "🗑 Đã xoá"} #${t.id}: ${t.title}`);
    }
    case "nhap": {
      const ds = pendingDrafts();
      return toOwner(ds.length ? ds.map((d) => `#${d.id} ${d.threadName} — ${d.sender}: "${d.original}"\n→ "${d.draft}"`).join("\n\n") : "Không có nháp nào đang chờ.");
    }
    case "ok": case "sua": {
      const d = draft();
      if (!d) return toOwner("Không tìm thấy nháp #" + rest[0]);
      const body = cmd === "ok" ? d.draft : rest.slice(1).join(" ");
      if (!body) return toOwner("Thiếu nội dung. Vd: sua " + d.id + " Dạ em gửi chiều nay ạ");
      await api.sendMessage(body, d.threadId, d.threadType);
      d.status = "sent";
      save();
      return toOwner(`✅ Đã gửi vào ${d.threadName}`);
    }
    case "bo": {
      const d = draft();
      if (!d) return toOwner("Không tìm thấy nháp #" + rest[0]);
      d.status = "skipped";
      save();
      return toOwner(`Đã bỏ nháp #${d.id}`);
    }
    case "nhom": {
      const list = threadList();
      return toOwner(list.length ? list.map(([, t], i) => `${i + 1}. ${t.type === ThreadType.Group ? "👥" : "👤"} ${t.name}`).join("\n") : "Chưa có cuộc chat nào.");
    }
    case "gui": {
      const entry = threadList()[n - 1];
      const body = rest.slice(1).join(" ");
      if (!entry || !body) return toOwner("Cú pháp: gui <số trong lệnh nhom> <nội dung>");
      await api.sendMessage(body, entry[0], entry[1].type);
      return toOwner(`✅ Đã gửi vào ${entry[1].name}`);
    }
    case "tomtat": {
      const q = arg.toLowerCase();
      const blocks = threadList()
        .filter(([, t]) => !q || t.name.toLowerCase().includes(q))
        .map(([id, t]) => {
          const since = q ? Date.now() - 24 * 3600e3 : db.lastSummaryTs[id] ?? 0;
          return { id, name: t.name, msgs: (db.messages[id] ?? []).filter((m) => m.ts > since).slice(-150) };
        })
        .filter((b) => b.msgs.length);
      if (!blocks.length) return toOwner("Không có tin mới để tóm tắt.");
      toOwner("⏳ Đang tóm tắt...");
      const s = await ai.summarize(blocks);
      if (!q) for (const b of blocks) db.lastSummaryTs[b.id] = b.msgs.at(-1).ts;
      save();
      return toOwner(s);
    }
    default: {
      const state =
        `Việc đang mở:\n${openTasks().map((t) => `#${t.id} ${t.title} — hạn ${t.due ?? "không"} — từ ${t.threadName}`).join("\n") || "(không)"}\n\n` +
        `Nháp chờ duyệt:\n${pendingDrafts().map((d) => `#${d.id} ${d.threadName}/${d.sender}: ${d.original}`).join("\n") || "(không)"}\n\n` +
        `Tin gần đây:\n${threadList().map(([id, t]) => `${t.name}: ` + (db.messages[id] ?? []).slice(-5).map((m) => `${m.name}: ${m.text}`).join(" | ")).join("\n")}`;
      return toOwner(await ai.chat(text, state));
    }
  }
}

// ---------- Nhắc việc & bản tin sáng (mỗi phút) ----------
setInterval(() => {
  const now = Date.now();
  for (const t of openTasks()) {
    const due = vnTime(t.due);
    if (!due) continue;
    if (!t.remindedDue && due <= now) {
      t.remindedDue = t.remindedBefore = true;
      toOwner(`⏰ ĐẾN HẠN #${t.id}: ${t.title}\n(xong ${t.id} khi làm xong)`);
    } else if (!t.remindedBefore && due - now <= REMIND_MS) {
      t.remindedBefore = true;
      toOwner(`🔔 Sắp đến hạn (${fmtDue(t.due)}) #${t.id}: ${t.title}`);
    }
  }
  const vn = new Date(now + 7 * 3600e3); // giờ VN
  const today = vn.toISOString().slice(0, 10);
  if (vn.getUTCHours() === DIGEST_HOUR && db.lastDigest !== today && db.owner) {
    db.lastDigest = today;
    const ts = openTasks();
    const late = ts.filter((t) => isLate(t, now));
    toOwner(
      `☀️ Chào buổi sáng chị!\n${ts.length} việc đang mở${late.length ? `, ${late.length} việc TRỄ` : ""}:\n` +
        (ts.map((t) => `#${t.id} ${t.title} — ${fmtDue(t.due)}${isLate(t, now) ? " ⚠️" : ""}`).join("\n") || "(không có)") +
        `\n\n${pendingDrafts().length} nháp chờ duyệt (nhap). Nhắn "tomtat" để xem tóm tắt các nhóm.`,
    );
  }
  save();
}, 60000);

// ---------- Kết nối ----------
api.listener.on("connected", () => log("🔌 Đang nghe tin nhắn..."));
api.listener.on("closed", (code) => {
  log("Mất kết nối, mã", code);
  if (code === 3000) log("⚠️  Acc trợ lý đang mở Zalo Web/PC ở nơi khác. Đóng nơi đó rồi chạy lại.");
});
api.listener.start({ retryOnClose: true });
if (!db.owner) log(`👉 Từ nick Zalo chính, kết bạn với acc trợ lý rồi nhắn: dangky ${process.env.OWNER_PIN}`);
