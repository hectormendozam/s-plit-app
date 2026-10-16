import { createHmac, timingSafeEqual } from 'node:crypto';
import { forbidden } from '../common/errors';

function parse(header: string): Map<string, string[]> {
  if (typeof header !== 'string' || header.length > 2000) throw forbidden();
  const parts = new Map<string, string[]>();
  for (const piece of header.split(',')) {
    const [key, value] = piece.trim().split('=');
    if (value) parts.set(key, [...(parts.get(key) ?? []), value]);
  }
  return parts;
}
function fresh(parts: Map<string, string[]>, key: string, milliseconds: boolean) {
  const values = parts.get(key);
  if (values?.length !== 1 || !/^\d+$/.test(values[0])) throw forbidden();
  let value = Number(values[0]);
  if (!Number.isSafeInteger(value)) throw forbidden();
  if (milliseconds && value > 100000000000) value /= 1000;
  if (Math.abs(Date.now() / 1000 - value) > 300) throw forbidden();
  return values[0];
}
function verify(parts: Map<string, string[]>, body: Buffer | string, secret: string) {
  if (!secret) throw forbidden();
  const expected = createHmac('sha256', secret).update(body).digest();
  if (
    !(parts.get('v1') ?? []).some(
      (value) => /^[0-9a-fA-F]{64}$/.test(value) && timingSafeEqual(Buffer.from(value, 'hex'), expected),
    )
  )
    throw forbidden();
}
export function stripeSignature(header: string, body: Buffer, secret: string) {
  const parts = parse(header);
  const time = fresh(parts, 't', false);
  verify(parts, Buffer.concat([Buffer.from(`${time}.`), body]), secret);
}
export function mercadoSignature(header: string, requestId: string, dataId: string, secret: string) {
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(requestId ?? '') || !/^\d{1,40}$/.test(dataId ?? '')) throw forbidden();
  const parts = parse(header);
  const time = fresh(parts, 'ts', true);
  verify(parts, `id:${dataId};request-id:${requestId};ts:${time};`, secret);
}
