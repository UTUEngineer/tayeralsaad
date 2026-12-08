/**
 * Sends WhatsApp Cloud API messages when tokens are configured.
 * https://developers.facebook.com/docs/whatsapp/cloud-api
 */
import type { Env } from '../config/env.js';

function digitsWhatsApp(recipientRaw: string | undefined): string | null {
  if (!recipientRaw) return null;
  const d = recipientRaw.replace(/\D/g, '');
  if (d.length < 10) return null;
  return d;
}

export function isWhatsAppConfigured(env: Env): boolean {
  return Boolean(env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID);
}

type WhatsAppPostResult = { ok: boolean; status?: number; code?: number; message?: string };

/** POST a message payload to the Cloud API. Never throws. */
async function postWhatsAppMessage(env: Env, payload: Record<string, unknown>): Promise<WhatsAppPostResult> {
  const token = env.WHATSAPP_ACCESS_TOKEN;
  const pnid = env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !pnid) return { ok: false, message: 'WhatsApp credentials missing' };

  const url = `https://graph.facebook.com/${encodeURIComponent(env.WHATSAPP_CLOUD_API_VERSION)}/${encodeURIComponent(pnid)}/messages`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', ...payload }),
      // Never let a hung provider block the worker/request indefinitely.
      signal: AbortSignal.timeout(8000),
    });

    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const err = typeof json?.error === 'object' ? (json.error as { code?: number; message?: string }) : {};
      console.warn('[whatsapp]', res.status, err?.code ?? '', err?.message ?? JSON.stringify(json));
      return { ok: false, status: res.status, code: err?.code, message: err?.message };
    }
    return { ok: true, status: res.status };
  } catch (e) {
    console.warn('[whatsapp] network error', e);
    return { ok: false, message: e instanceof Error ? e.message : 'network error' };
  }
}

export async function sendWhatsAppText(env: Env, toPhoneDigitsOnly: string, body: string): Promise<boolean> {
  const res = await postWhatsAppMessage(env, {
    to: toPhoneDigitsOnly,
    type: 'text',
    text: { preview_url: true, body },
  });
  return res.ok;
}

/**
 * Sends a login code using an approved Meta **Authentication** template
 * (category AUTHENTICATION, "Copy code" button). Business-initiated messages to
 * users outside the 24h window MUST use a template — plain text will be rejected.
 *
 * Automatically retries with body-only components if the template has no button.
 */
export async function sendWhatsAppOtp(env: Env, phoneRaw: string, code: string): Promise<boolean> {
  const to = digitsWhatsApp(phoneRaw);
  if (!to || !isWhatsAppConfigured(env)) return false;

  const templateName = env.WHATSAPP_OTP_TEMPLATE_NAME;
  if (!templateName) {
    // Fallback: only delivers if the user messaged the business in the last 24h.
    console.warn('[whatsapp] WHATSAPP_OTP_TEMPLATE_NAME not set — falling back to plain text OTP.');
    return sendWhatsAppText(env, to, `[Tayr Al-Saad] رمز التحقق: ${code}\nYour verification code: ${code}`);
  }

  const withButton = await postWhatsAppMessage(env, {
    to,
    type: 'template',
    template: {
      name: templateName,
      language: { code: env.WHATSAPP_OTP_TEMPLATE_LANG },
      components: [
        { type: 'body', parameters: [{ type: 'text', text: code }] },
        { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] },
      ],
    },
  });
  if (withButton.ok) return true;

  // Retry without button component if Meta reports parameter/component count mismatch (132000 / 132012)
  if (withButton.code === 132000 || withButton.code === 132012) {
    const bodyOnly = await postWhatsAppMessage(env, {
      to,
      type: 'template',
      template: {
        name: templateName,
        language: { code: env.WHATSAPP_OTP_TEMPLATE_LANG },
        components: [{ type: 'body', parameters: [{ type: 'text', text: code }] }],
      },
    });
    return bodyOnly.ok;
  }

  return false;
}

export function whatsappRecipientDigits(env: Env, phoneRaw: string | undefined): string | null {
  if (!isWhatsAppConfigured(env)) return null;
  return digitsWhatsApp(phoneRaw ?? '');
}
