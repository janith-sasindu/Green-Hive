interface SendOtpEmailParams {
  toEmail: string;
  code: string;
  purpose: 'register' | 'reset_password';
}

const BREVO_EMAIL_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';

export function isBrevoConfigured(): boolean {
  return Boolean(process.env.BREVO_API_KEY?.trim() && process.env.BREVO_SENDER_EMAIL?.trim());
}

/**
 * Sends a 6-digit OTP email through Brevo's Transactional Email HTTP API.
 */
export async function sendOtpEmail({ toEmail, code, purpose }: SendOtpEmailParams): Promise<void> {
  const apiKey = process.env.BREVO_API_KEY?.trim();
  const senderEmail = process.env.BREVO_SENDER_EMAIL?.trim();
  const senderName = process.env.BREVO_SENDER_NAME?.trim() || 'Green-Hive';

  if (!apiKey || !senderEmail) {
    throw new Error('Email OTP service is not configured (BREVO_API_KEY / BREVO_SENDER_EMAIL missing).');
  }

  const isReset = purpose === 'reset_password';
  const subject = isReset
    ? 'Green-Hive Password Reset Code'
    : 'Verify Your Email Address — Green-Hive';
  const heading = isReset ? 'Password Reset Verification' : 'Verify Your Email Address';
  const intro = isReset
    ? 'Use the 6-digit verification code below to reset your Green-Hive password.'
    : 'Use the 6-digit verification code below to verify your email address and continue creating your Green-Hive account.';
  const expiryMinutes = isReset ? 15 : 10;

  const textContent = `${heading}\n\n${intro}\n\nYour OTP Code: ${code}\n\nThis code expires in ${expiryMinutes} minutes. Do not share this code with anyone.\n\n— ${senderName}`;

  const htmlContent = `
    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; background-color: #f5f8f6; border-radius: 16px;">
      <div style="background-color: #176B2C; color: #ffffff; padding: 18px 24px; border-radius: 12px 12px 0 0;">
        <h2 style="margin: 0; font-size: 20px;">${senderName}</h2>
        <p style="margin: 4px 0 0; font-size: 13px; color: #d9eedc;">Connect · Trade · Transport · Grow</p>
      </div>
      <div style="background-color: #ffffff; padding: 24px; border-radius: 0 0 12px 12px; border: 1px solid #e5e9e6;">
        <h3 style="margin-top: 0; color: #1f2937; font-size: 18px;">${heading}</h3>
        <p style="color: #4b5563; font-size: 14px; line-height: 1.5;">${intro}</p>
        <div style="margin: 22px 0; padding: 16px; background-color: #f0fdf4; border: 1px dashed #176B2C; border-radius: 10px; text-align: center;">
          <span style="font-size: 30px; font-weight: 700; letter-spacing: 8px; color: #176B2C;">${code}</span>
        </div>
        <p style="color: #6b7280; font-size: 13px; margin-bottom: 0;">
          This code will expire in <strong>${expiryMinutes} minutes</strong>. If you did not request this code, you can safely ignore this email.
        </p>
      </div>
    </div>
  `.trim();

  const response = await fetch(BREVO_EMAIL_ENDPOINT, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      'api-key': apiKey,
    },
    body: JSON.stringify({
      sender: { name: senderName, email: senderEmail },
      to: [{ email: toEmail }],
      subject,
      textContent,
      htmlContent,
    }),
  });

  if (!response.ok) {
    const bodyText = await response.text().catch(() => '');
    throw new Error(`Brevo API error (${response.status}): ${bodyText || response.statusText}`);
  }
}
