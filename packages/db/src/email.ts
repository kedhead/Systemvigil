import { Resend } from "resend";

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** One-click (RFC 8058) unsubscribe endpoint; adds List-Unsubscribe headers. */
  oneClickUnsubscribeUrl?: string;
  /** Override the From header (a customer's verified sending domain). */
  from?: string;
}

export interface Mailer {
  send(msg: EmailMessage): Promise<{ id?: string }>;
}

/** Dev mailer: prints mail and keeps it in memory so tests can read it. */
export class ConsoleMailer implements Mailer {
  static outbox: EmailMessage[] = [];
  async send(msg: EmailMessage) {
    ConsoleMailer.outbox.push(msg);
    console.log(`[mail] to=${msg.to}${msg.from ? ` from=${msg.from}` : ""} subject="${msg.subject}"\n${msg.text}\n`);
    return { id: `console-${ConsoleMailer.outbox.length}` };
  }
}

export class ResendMailer implements Mailer {
  private client: Resend;
  constructor(apiKey: string, private from: string) {
    this.client = new Resend(apiKey);
  }
  async send(msg: EmailMessage) {
    const { data, error } = await this.client.emails.send({
      from: msg.from ?? this.from,
      to: msg.to,
      subject: msg.subject,
      html: msg.html,
      text: msg.text,
      headers: msg.oneClickUnsubscribeUrl
        ? { "List-Unsubscribe": `<${msg.oneClickUnsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
        : undefined,
    });
    if (error) throw new Error(`Resend: ${error.message}`);
    return { id: data?.id };
  }
}

let mailer: Mailer | undefined;
export function getMailer(): Mailer {
  if (mailer) return mailer;
  const key = process.env.RESEND_API_KEY;
  mailer = key
    ? new ResendMailer(key, process.env.EMAIL_FROM || "System Vigil <alerts@systemvigil.com>")
    : new ConsoleMailer();
  return mailer;
}
export function setMailer(m: Mailer) {
  mailer = m;
}

export function appUrl(path = ""): string {
  const base = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
  return `${base}${path}`;
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Minimal, client-safe HTML email layout. */
export function renderEmail(opts: {
  brandColor: string;
  pageName: string;
  heading: string;
  badge?: string;
  /** Already-safe HTML from richToHtml(mode "email"), shown before the paragraphs. */
  bodyHtml?: string;
  /** Plain-text twin of bodyHtml. */
  bodyText?: string;
  paragraphs: string[];
  attachments?: Array<{ name: string; url: string; size: string }>;
  cta?: { label: string; url: string };
  footer?: string;
  unsubscribeUrl?: string;
}): { html: string; text: string } {
  const p = opts.paragraphs.map((x) => `<p style="margin:0 0 14px;line-height:1.55;color:#334155">${esc(x).replace(/\n/g, "<br>")}</p>`).join("");
  const badge = opts.badge
    ? `<span style="display:inline-block;padding:3px 10px;border-radius:999px;background:${opts.brandColor}1a;color:${opts.brandColor};font-size:12px;font-weight:600;margin-bottom:10px">${esc(opts.badge)}</span>`
    : "";
  const files = opts.attachments?.length
    ? `<div style="margin:4px 0 18px;padding:12px 14px;border:1px solid #e2e8f0;border-radius:10px">
<div style="font-size:12px;font-weight:600;color:#64748b;text-transform:uppercase;letter-spacing:.04em;margin-bottom:6px">Attachments</div>
${opts.attachments.map((a) => `<div style="margin:4px 0"><a href="${esc(a.url)}" style="color:${opts.brandColor};text-decoration:none;font-weight:600">${esc(a.name)}</a> <span style="color:#94a3b8;font-size:12px">${esc(a.size)}</span></div>`).join("")}
</div>`
    : "";
  const cta = opts.cta
    ? `<a href="${esc(opts.cta.url)}" style="display:inline-block;margin-top:6px;padding:10px 18px;border-radius:8px;background:${opts.brandColor};color:#fff;text-decoration:none;font-weight:600">${esc(opts.cta.label)}</a>`
    : "";
  const html = `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:14px;overflow:hidden">
<tr><td style="height:5px;background:${opts.brandColor}"></td></tr>
<tr><td style="padding:28px 30px">
<div style="font-size:13px;color:#64748b;margin-bottom:6px">${esc(opts.pageName)}</div>
${badge}
<h1 style="margin:0 0 16px;font-size:20px;color:#0f172a">${esc(opts.heading)}</h1>
${opts.bodyHtml ?? ""}${p}${files}${cta}
</td></tr>
<tr><td style="padding:16px 30px;border-top:1px solid #e2e8f0;font-size:12px;color:#94a3b8">${esc(opts.footer ?? "")}${opts.unsubscribeUrl ? ` <a href="${esc(opts.unsubscribeUrl)}" style="color:#64748b">Unsubscribe</a>` : ""}</td></tr>
</table></td></tr></table></body></html>`;
  const text = [opts.pageName, "", opts.badge ? `[${opts.badge}]` : "", opts.heading, "", ...(opts.bodyText ? [opts.bodyText, ""] : []), ...opts.paragraphs, "",
    ...(opts.attachments?.length ? ["Attachments:", ...opts.attachments.map((a) => `- ${a.name} (${a.size}): ${a.url}`), ""] : []), opts.cta ? `${opts.cta.label}: ${opts.cta.url}` : "", "", opts.footer ?? "", opts.unsubscribeUrl ? `Unsubscribe: ${opts.unsubscribeUrl}` : ""]
    .filter((l, i, a) => !(l === "" && a[i - 1] === ""))
    .join("\n");
  return { html, text };
}
