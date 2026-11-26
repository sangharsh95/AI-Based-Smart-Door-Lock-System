const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS
  }
});

/**
 * Send email via Brevo HTTPS API (works on Render free tier where SMTP is blocked)
 * or fall back to Nodemailer Gmail SMTP locally when BREVO_API_KEY is not set.
 */
async function sendEmail({ to, subject, text, html, attachments = [] }) {
  if (!to) return;

  // 1. Production / Render: Brevo HTTPS API (port 443)
  if (process.env.BREVO_API_KEY) {
    const senderEmail = process.env.EMAIL_USER;
    if (!senderEmail) {
      throw new Error('EMAIL_USER is required as the verified Brevo sender');
    }

    const payload = {
      sender: { name: 'SmartLock System', email: senderEmail },
      to: [{ email: to }],
      subject,
      ...(html ? { htmlContent: html } : {}),
      ...(text ? { textContent: text } : {})
    };

    if (attachments.length > 0) {
      payload.attachment = attachments
        .filter((att) => att && att.content)
        .map((att) => ({
          name: att.filename || 'attachment.jpg',
          content: Buffer.isBuffer(att.content)
            ? att.content.toString('base64')
            : String(att.content)
        }));
    }

    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'accept': 'application/json',
        'content-type': 'application/json',
        'api-key': process.env.BREVO_API_KEY
      },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Brevo API error (${res.status}): ${errText}`);
    }
    return;
  }

  // 2. Local fallback: Nodemailer Gmail SMTP
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) return;

  await transporter.sendMail({
    from: `"SmartLock System" <${process.env.EMAIL_USER}>`,
    to,
    subject,
    text,
    html,
    attachments
  });
}

module.exports = { sendEmail };
