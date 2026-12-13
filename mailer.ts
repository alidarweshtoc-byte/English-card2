import nodemailer from 'nodemailer';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function hasResendConfig(): boolean {
  const key = (process.env.RESEND_API_KEY || '').trim();
  return Boolean(key && key !== 'MY_RESEND_API_KEY');
}

function hasSmtpConfig(): boolean {
  const host = (process.env.SMTP_HOST || '').trim();
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  return Boolean(host && user && pass);
}

export function isEmailDeliveryConfigured(): boolean {
  return hasResendConfig() || hasSmtpConfig();
}

export async function sendPasswordResetCodeEmail(params: {
  toEmail: string;
  username: string;
  code: string;
  expiresMinutes: number;
}): Promise<void> {
  const safeName = escapeHtml(params.username || 'المتعلم');
  const safeCode = escapeHtml(params.code);
  const subject = `كود تفعيل استرجاع كلمة المرور (${params.code}) — English Card`;

  const textBody = [
    `مرحباً ${params.username || 'بك'}،`,
    '',
    'لقد طلبت استرجاع كلمة المرور الخاصة بحسابك في تطبيق English Card.',
    `كود التفعيل الخاص بك هو: ${params.code}`,
    `صلاحية الكود: ${params.expiresMinutes} دقائق.`,
    '',
    'إذا لم تطلب تغيير كلمة المرور، يمكنك تجاهل هذه الرسالة وسيظل حسابك وبياناتك بأمان.',
  ].join('\n');

  const htmlBody = `
    <div dir="rtl" style="font-family: 'Segoe UI', Tahoma, Arial, sans-serif; max-width: 520px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden;">
      <div style="background: linear-gradient(135deg, #1d4ed8, #0284c7); padding: 22px 24px; color: #ffffff;">
        <h1 style="margin: 0; font-size: 20px; font-weight: 700;">English Card — استرجاع الحساب</h1>
        <p style="margin: 6px 0 0; font-size: 13px; opacity: 0.92;">التحقق من ملكية البريد الإلكتروني</p>
      </div>
      <div style="padding: 24px; color: #0f172a; line-height: 1.7; font-size: 14px;">
        <p style="margin-top: 0;">مرحباً <strong>${safeName}</strong>،</p>
        <p>استلمنا طلباً لإعادة تعيين كلمة المرور لحسابك المسجل بهذا البريد الإلكتروني. أدخل كود التفعيل التالي داخل التطبيق:</p>
        <div style="margin: 20px 0; padding: 16px; background: #f8fafc; border: 1px dashed #93c5fd; border-radius: 12px; text-align: center;">
          <span dir="ltr" style="font-family: 'Courier New', monospace; font-size: 30px; font-weight: 800; letter-spacing: 6px; color: #1d4ed8;">${safeCode}</span>
        </div>
        <p style="font-size: 13px; color: #475569;">ينتهي مفعول هذا الكود خلال <strong>${params.expiresMinutes} دقائق</strong>، ويسمح بعدد محدود من المحاولات لحماية حسابك.</p>
        <p style="font-size: 12px; color: #64748b; margin-bottom: 0; border-top: 1px solid #f1f5f9; padding-top: 14px;">
          إذا لم تقم بهذا الطلب، يمكنك تجاهل الرسالة بأمان ولن يتم تغيير كلمة مرورك أو المساس بكلماتك المحفوظة.
        </p>
      </div>
    </div>
  `.trim();

  if (hasResendConfig()) {
    const apiKey = (process.env.RESEND_API_KEY || '').trim();
    const from =
      (process.env.RESEND_FROM || process.env.SMTP_FROM || '').trim() ||
      'English Card <onboarding@resend.dev>';

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [params.toEmail],
        subject,
        html: htmlBody,
        text: textBody,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Resend email delivery failed (${res.status}): ${errText.slice(0, 200)}`);
    }
    return;
  }

  if (hasSmtpConfig()) {
    const host = (process.env.SMTP_HOST || '').trim();
    const port = Number(process.env.SMTP_PORT) || 587;
    const secure =
      process.env.SMTP_SECURE === 'true' || port === 465;
    const user = (process.env.SMTP_USER || '').trim();
    const pass = (process.env.SMTP_PASS || '').trim();
    const from = (process.env.SMTP_FROM || '').trim() || `English Card <${user}>`;

    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
    });

    await transporter.sendMail({
      from,
      to: params.toEmail,
      subject,
      text: textBody,
      html: htmlBody,
    });
    return;
  }

  throw new Error('EMAIL_PROVIDER_NOT_CONFIGURED');
}

export async function sendIssueReportEmail(params: {
  toEmail: string;
  category: string;
  message: string;
  reporterName: string;
  reporterEmail?: string;
  userAgent?: string;
}): Promise<void> {
  const safeCategory = escapeHtml(params.category || 'ملاحظة عامة');
  const safeName = escapeHtml(params.reporterName || 'مستخدم');
  const safeEmail = escapeHtml(params.reporterEmail || 'غير محدد');
  const safeMessage = escapeHtml(params.message).replace(/\n/g, '<br />');
  const safeAgent = escapeHtml((params.userAgent || '').slice(0, 220) || 'غير متوفر');

  const subject = `[English Card] إبلاغ عن مشكلة (${params.category || 'ملاحظة'})`;

  const textBody = [
    'تم استلام بلاغ أو ملاحظة جديدة من تطبيق English Card:',
    '',
    `التصنيف: ${params.category || 'ملاحظة عامة'}`,
    `اسم المستخدم: ${params.reporterName || 'مستخدم'}`,
    `بريد المستخدم: ${params.reporterEmail || 'غير محدد'}`,
    `المتصفح / الجهاز: ${(params.userAgent || '').slice(0, 220) || 'غير متوفر'}`,
    '',
    'نص الملاحظة:',
    params.message,
  ].join('\n');

  const htmlBody = `
    <div dir="rtl" style="font-family: 'Segoe UI', Tahoma, Arial, sans-serif; max-width: 580px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden;">
      <div style="background: linear-gradient(135deg, #b91c1c, #ea580c); padding: 20px 24px; color: #ffffff;">
        <h1 style="margin: 0; font-size: 18px; font-weight: 700;">English Card — إبلاغ عن مشكلة</h1>
        <p style="margin: 6px 0 0; font-size: 13px; opacity: 0.92;">تصنيف الملاحظة: ${safeCategory}</p>
      </div>
      <div style="padding: 22px 24px; color: #0f172a; line-height: 1.7; font-size: 14px;">
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 13px;">
          <tr>
            <td style="padding: 6px 0; color: #64748b; width: 120px;">المرسل:</td>
            <td style="padding: 6px 0; font-weight: 600;">${safeName}</td>
          </tr>
          <tr>
            <td style="padding: 6px 0; color: #64748b;">البريد للرد:</td>
            <td style="padding: 6px 0; font-family: monospace;" dir="ltr">${safeEmail}</td>
          </tr>
          <tr>
            <td style="padding: 6px 0; color: #64748b;">الجهاز:</td>
            <td style="padding: 6px 0; font-size: 12px; color: #475569;" dir="ltr">${safeAgent}</td>
          </tr>
        </table>
        <div style="padding: 16px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; color: #0f172a;">
          <div style="font-size: 12px; font-weight: 700; color: #475569; margin-bottom: 8px;">تفاصيل المشكلة / الملاحظة:</div>
          <div>${safeMessage}</div>
        </div>
      </div>
    </div>
  `.trim();

  if (hasResendConfig()) {
    const apiKey = (process.env.RESEND_API_KEY || '').trim();
    const from =
      (process.env.RESEND_FROM || process.env.SMTP_FROM || '').trim() ||
      'English Card <onboarding@resend.dev>';

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [params.toEmail],
        ...(params.reporterEmail ? { reply_to: params.reporterEmail } : {}),
        subject,
        html: htmlBody,
        text: textBody,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Resend issue email failed (${res.status}): ${errText.slice(0, 200)}`);
    }
    return;
  }

  if (hasSmtpConfig()) {
    const host = (process.env.SMTP_HOST || '').trim();
    const port = Number(process.env.SMTP_PORT) || 587;
    const secure = process.env.SMTP_SECURE === 'true' || port === 465;
    const user = (process.env.SMTP_USER || '').trim();
    const pass = (process.env.SMTP_PASS || '').trim();
    const from = (process.env.SMTP_FROM || '').trim() || `English Card <${user}>`;

    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
    });

    await transporter.sendMail({
      from,
      to: params.toEmail,
      ...(params.reporterEmail ? { replyTo: params.reporterEmail } : {}),
      subject,
      text: textBody,
      html: htmlBody,
    });
    return;
  }

  throw new Error('EMAIL_PROVIDER_NOT_CONFIGURED');
}
