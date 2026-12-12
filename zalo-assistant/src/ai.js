// Gọi Claude: phân tích tin nhắn, tóm tắt, trả lời chị.
import fs from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";

const client = new Anthropic();
const MODEL = process.env.CLAUDE_MODEL || "claude-opus-5-5";
// Fallback khi model từ chối: chỉ dòng Opus 5.5 / Sonnet 5.5 / Fable hỗ trợ.
const FALLBACK = /^claude-(opus-5|sonnet-5-5|fable)/.test(MODEL)
  ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" }
  : {};

const rules = () => fs.readFileSync("rules.md", "utf8");
export const nowVN = () =>
  new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", weekday: "long", hour12: false });

const fmtMsgs = (msgs) =>
  msgs.map((m) => `[${new Date(m.ts).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false })}] ${m.isOwner ? "CHỊ (chủ)" : m.name}: ${m.text}`).join("\n");

async function call({ system, user, format, effort = "low", maxTokens = 4000 }) {
  const params = {
    model: MODEL,
    max_tokens: maxTokens,
    system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: user }],
    output_config: { effort, ...(format ? { format } : {}) },
    ...FALLBACK,
  };
  const res = format ? await client.beta.messages.parse(params) : await client.beta.messages.create(params);
  if (res.stop_reason === "refusal") throw new Error("AI từ chối xử lý nội dung này");
  if (format) return res.parsed_output;
  return res.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
}

const Analysis = z.object({
  tasks: z.array(
    z.object({
      title: z.string().describe("Việc chị cần làm, ngắn gọn, ghi rõ ai giao"),
      due: z.string().nullable().describe("Hạn dạng YYYY-MM-DDTHH:mm (giờ VN), null nếu không có"),
    }),
  ),
  needs_reply: z.boolean(),
  reply_to: z.string().describe("Tên người cần trả lời, rỗng nếu không cần"),
  draft: z.string().describe("Câu trả lời nháp theo rule, rỗng nếu không cần"),
  urgent: z.boolean(),
  gist: z.string().describe("1 câu tóm ý chính của tin mới"),
});

/** Đọc các tin mới trong 1 cuộc chat, trả về việc + nháp trả lời. */
export function analyzeThread({ threadName, isGroup, context, fresh }) {
  return call({
    system: `Bạn là trợ lý ảo quản lý công việc cho chị (chủ), làm việc trên Zalo. Tuân thủ tuyệt đối rule dưới đây.\n\n${rules()}`,
    user:
      `Bây giờ là: ${nowVN()}\nCuộc chat: ${isGroup ? "nhóm" : "nhắn riêng"} "${threadName}"\n\n` +
      (context.length ? `Tin cũ (để hiểu ngữ cảnh, KHÔNG xử lý lại):\n${fmtMsgs(context)}\n\n` : "") +
      `TIN MỚI cần xử lý:\n${fmtMsgs(fresh)}\n\nTrích việc chị cần làm (chỉ từ tin mới, không trùng việc đã có), quyết định có cần trả lời không và soạn nháp.`,
    format: betaZodOutputFormat(Analysis),
  });
}

/** Tóm tắt nhiều cuộc chat. */
export function summarize(blocks) {
  const body = blocks.map((b) => `### ${b.name}\n${fmtMsgs(b.msgs)}`).join("\n\n");
  return call({
    system:
      "Bạn là trợ lý của chị. Tóm tắt tin nhắn Zalo bằng tiếng Việt, gửi qua Zalo nên dùng chữ thường, gạch đầu dòng, KHÔNG dùng markdown (#, **). " +
      "Mỗi nhóm: ý chính, ai hỏi/nhờ chị gì, việc nào còn chưa ai trả lời. Ngắn gọn, tối đa 15 dòng mỗi nhóm.",
    user: `Bây giờ là: ${nowVN()}\n\n${body}`,
    effort: "medium",
    maxTokens: 8000,
  });
}

/** Chị nhắn tự do cho trợ lý. */
export function chat(question, state) {
  return call({
    system:
      "Bạn là trợ lý ảo của chị, trả lời qua Zalo: ngắn gọn, không markdown. Dựa vào dữ liệu được cung cấp; không bịa. " +
      "Nếu chị muốn thao tác, hướng dẫn lệnh: viec, xong <số>, them <việc>, tomtat, nhom, gui <số nhóm> <nội dung>, ok/sua/bo <số nháp>.",
    user: `Bây giờ là: ${nowVN()}\n\nDỮ LIỆU:\n${state}\n\nCHỊ HỎI: ${question}`,
    effort: "medium",
  });
}

const NewTask = z.object({ title: z.string(), due: z.string().nullable().describe("YYYY-MM-DDTHH:mm giờ VN hoặc null") });
/** "them gửi báo giá cho anh Nam thứ 6 3h chiều" → {title, due} */
export function parseTask(text) {
  return call({
    system: "Chuyển câu tiếng Việt thành 1 việc cần làm có hạn (nếu có).",
    user: `Bây giờ là: ${nowVN()}\nCâu: ${text}`,
    format: betaZodOutputFormat(NewTask),
  });
}
