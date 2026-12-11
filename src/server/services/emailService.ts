import type { LanguageCode } from '../../types';

export type AuthEmailPurpose = 'verify_email' | 'password_reset';

export interface AuthEmailInput {
  to: string;
  token: string;
  purpose: AuthEmailPurpose;
  language: 'ar' | 'en' | 'tr';
}

type EmailTransport = (input: {
  to: string;
  subject: string;
  text: string;
  html: string;
}) => Promise<void>;

let testTransport: EmailTransport | null = null;

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[char] || char;
  });
}

function getCopy(purpose: AuthEmailPurpose, language: AuthEmailInput['language']) {
  const copy = {
    ar: {
      verify: {
        subject: 'تأكيد بريدك الإلكتروني — StreamX',
        title: 'تأكيد البريد الإلكتروني',
        intro: 'استخدم الرمز التالي لتأكيد عنوان بريدك الإلكتروني في StreamX.',
        expiry: 'تنتهي صلاحية الرمز خلال 24 ساعة.',
        ignore: 'إذا لم تنشئ حساباً في StreamX، يمكنك تجاهل هذه الرسالة.',
      },
      reset: {
        subject: 'إعادة تعيين كلمة المرور — StreamX',
        title: 'إعادة تعيين كلمة المرور',
        intro: 'استخدم الرمز التالي لإعادة تعيين كلمة مرور حساب StreamX.',
        expiry: 'تنتهي صلاحية الرمز خلال 20 دقيقة. سيؤدي تغيير كلمة المرور إلى تسجيل الخروج من الجلسات الأخرى.',
        ignore: 'إذا لم تطلب إعادة تعيين كلمة المرور، تجاهل هذه الرسالة وأمّن حسابك.',
      },
    },
    en: {
      verify: {
        subject: 'Verify your email — StreamX',
        title: 'Verify your email address',
        intro: 'Use the code below to verify your email address for StreamX.',
        expiry: 'This code expires in 24 hours.',
        ignore: 'If you did not create a StreamX account, you can ignore this email.',
      },
      reset: {
        subject: 'Reset your password — StreamX',
        title: 'Reset your password',
        intro: 'Use the code below to reset your StreamX account password.',
        expiry: 'This code expires in 20 minutes. Resetting your password signs out your other sessions.',
        ignore: 'If you did not request a password reset, ignore this email and secure your account.',
      },
    },
    tr: {
      verify: {
        subject: 'E-posta adresinizi doğrulayın — StreamX',
        title: 'E-posta adresini doğrula',
        intro: 'StreamX e-posta adresinizi doğrulamak için aşağıdaki kodu kullanın.',
        expiry: 'Bu kod 24 saat içinde sona erer.',
        ignore: 'StreamX hesabı oluşturmadıysanız bu e-postayı yok sayabilirsiniz.',
      },
      reset: {
        subject: 'Şifrenizi sıfırlayın — StreamX',
        title: 'Şifreyi sıfırla',
        intro: 'StreamX hesap şifrenizi sıfırlamak için aşağıdaki kodu kullanın.',
        expiry: 'Bu kod 20 dakika içinde sona erer. Şifre sıfırlama diğer oturumlarınızı kapatır.',
        ignore: 'Şifre sıfırlama talebinde bulunmadıysanız bu e-postayı yok sayın ve hesabınızı güvene alın.',
      },
    },
  };
  const selected = copy[language] || copy.en;
  return purpose === 'verify_email' ? selected.verify : selected.reset;
}

export async function sendAuthEmail(input: AuthEmailInput): Promise<boolean> {
  if (testTransport) {
    await testTransport({
      to: input.to,
      ...(() => {
        const copy = getCopy(input.purpose, input.language);
        const token = escapeHtml(input.token);
        return {
          subject: copy.subject,
          text: [copy.title, copy.intro, input.token, copy.expiry, copy.ignore].join('\\n\\n'),
          html: `<!doctype html><html lang="${input.language}"><body style="margin:0;padding:32px;background:#090b10;color:#f4f5f7;font-family:Arial,sans-serif"><main style="max-width:520px;margin:auto;padding:32px;border:1px solid #30343d;border-radius:16px;background:#11151c"><h1 style="font-size:24px">${copy.title}</h1><p>${copy.intro}</p><div style="margin:28px 0;padding:18px;text-align:center;border-radius:10px;background:#07080a;color:#e5a93b;font-size:26px;font-weight:700;letter-spacing:2px;word-break:break-all">${token}</div><p>${copy.expiry}</p><p style="color:#9aa2b1;font-size:13px">${copy.ignore}</p><p style="margin-top:28px;color:#9aa2b1;font-size:12px">StreamX</p></main></body></html>`,
        };
      })(),
    });
    return true;
  }

  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.STREAMX_EMAIL_FROM?.trim();
  if (!apiKey || !from) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('AUTH_EMAIL_PROVIDER_NOT_CONFIGURED');
    }
    return false;
  }

  const copy = getCopy(input.purpose, input.language);
  const safeToken = escapeHtml(input.token);
  const html = `<!doctype html><html lang="${input.language}"><body style="margin:0;padding:32px;background:#090b10;color:#f4f5f7;font-family:Arial,sans-serif"><main style="max-width:520px;margin:auto;padding:32px;border:1px solid #30343d;border-radius:16px;background:#11151c"><h1 style="font-size:24px">${copy.title}</h1><p>${copy.intro}</p><div style="margin:28px 0;padding:18px;text-align:center;border-radius:10px;background:#07080a;color:#e5a93b;font-size:26px;font-weight:700;letter-spacing:2px;word-break:break-all">${safeToken}</div><p>${copy.expiry}</p><p style="color:#9aa2b1;font-size:13px">${copy.ignore}</p><p style="margin-top:28px;color:#9aa2b1;font-size:12px">StreamX</p></main></body></html>`;
  const text = [copy.title, copy.intro, input.token, copy.expiry, copy.ignore].join('\\n\\n');

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [input.to],
      subject: copy.subject,
      text,
      html,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    const status = response.status;
    throw new Error(`AUTH_EMAIL_DELIVERY_FAILED_${status}`);
  }
  return true;
}

export function setAuthEmailTransportForTests(transport: EmailTransport | null): void {
  testTransport = transport;
}
