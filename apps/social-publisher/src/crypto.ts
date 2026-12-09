import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

// Le credenziali dei clienti sono cifrate a riposo con AES-256-GCM.
// La chiave deriva da SECRET_KEY: se cambia, gli account salvati non sono più leggibili.

function key(secret: string): Buffer {
  if (!secret || secret.length < 16) {
    throw new Error('SECRET_KEY mancante o troppo corta (minimo 16 caratteri)');
  }
  return createHash('sha256').update(secret).digest();
}

export function encrypt(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(secret), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64'), tag.toString('base64'), data.toString('base64')].join(':');
}

export function decrypt(payload: string, secret: string): string {
  const [version, iv, tag, data] = payload.split(':');
  if (version !== 'v1' || !iv || !tag || !data) throw new Error('Formato cifrato non valido');
  const decipher = createDecipheriv('aes-256-gcm', key(secret), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString(
    'utf8'
  );
}
