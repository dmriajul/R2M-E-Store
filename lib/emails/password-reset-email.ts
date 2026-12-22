import type { VerificationRecipient } from "@/lib/email-verification";
import { emailLinkOrigin, escapeHtml } from "@/lib/emails/send-verification-email";
import type { MailjetEmail } from "@/lib/mailjet";

export function buildPasswordResetEmail(recipient: VerificationRecipient): MailjetEmail {
  // Browsers never send the part after "#", so the token stays out of server logs
  // and Referer headers.
  const link = `${emailLinkOrigin()}/reset-password#token=${recipient.token}`;
  const name = recipient.name || "friend";
  return {
    to: recipient.email,
    trackClicks: false,
    trackOpens: false,
    subject: "Reset your password — MUKRA",
    text: `Hello ${name},\n\nWe received a request to reset the password for your MUKRA account.\n\nReset My Password: ${link}\n\nThis link expires in 30 minutes and can only be used once. If you did not ask for this, you can ignore this email and your password will stay the same.\n\nMUKRA — Where Magic Meets Style`,
    html: `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#080808;color:#f5f2ea;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#080808;padding:40px 16px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#141210;border:1px solid #403721;border-radius:20px"><tr><td style="padding:40px 32px">
<p style="margin:0;color:#d4af37;letter-spacing:6px;font-size:28px;font-weight:bold">MUKRA</p>
<p style="margin:10px 0 32px;color:#b8ad96;font-size:11px;letter-spacing:2px">WHERE MAGIC MEETS STYLE</p>
<h1 style="font-size:26px;line-height:1.3;color:#fff9eb">Reset your password</h1>
<p style="font-size:16px;line-height:1.8;color:#d3ccbd">Hello ${escapeHtml(name)}, we received a request to reset the password for your MUKRA account.</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:28px 0"><tr><td bgcolor="#d4af37" style="border-radius:28px"><a href="${link}" style="display:inline-block;padding:16px 28px;color:#10100c;font-weight:bold;text-decoration:none;font-size:15px">Reset My Password</a></td></tr></table>
<p style="font-size:14px;line-height:1.7;color:#b8ad96">This link expires in <strong style="color:#f5f2ea">30 minutes</strong> and can only be used once.</p>
<p style="font-size:12px;line-height:1.8;color:#b8ad96">Button not working? Copy and paste this link into your browser:<br><a href="${link}" style="color:#d4af37;word-break:break-all">${link}</a></p>
<p style="border-top:1px solid #403721;margin-top:28px;padding-top:20px;font-size:12px;line-height:1.7;color:#958c7b">If you didn’t ask for this, you can safely ignore this email and your password will stay the same. Never share this link, your password, or payment PIN.</p>
</td></tr></table></td></tr></table></body></html>`,
  };
}
