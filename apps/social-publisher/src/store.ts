import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { decrypt, encrypt } from './crypto.ts';
import type { Credentials, Platform } from './providers/types.ts';

// Prototipo: un file JSON. Le credenziali sono cifrate; il resto è in chiaro.
// In produzione passerà su PostgreSQL (stesso DB del sito) con una tabella per account.

export interface StoredAccount {
  id: string;
  platform: Platform;
  /** Nome del cliente / attività, solo per la UI. */
  client: string;
  username: string;
  secretEnc: string;
  targetId?: string;
  serviceUrl?: string;
  createdAt: string;
  lastCheck?: { at: string; ok: boolean; message: string };
}

export interface PublishLog {
  id: string;
  at: string;
  brief: string;
  results: Array<{
    accountId: string;
    platform: Platform;
    text: string;
    ok: boolean;
    url?: string;
    error?: string;
  }>;
}

interface Data {
  accounts: StoredAccount[];
  history: PublishLog[];
}

export type PublicAccount = Omit<StoredAccount, 'secretEnc'>;

export class Store {
  private data: Data = { accounts: [], history: [] };
  private queue: Promise<void> = Promise.resolve();

  private readonly path: string;
  private readonly secret: string;

  constructor(path: string, secret: string) {
    this.path = path;
    this.secret = secret;
  }

  async load(): Promise<this> {
    try {
      this.data = JSON.parse(await readFile(this.path, 'utf8')) as Data;
      this.data.accounts ??= [];
      this.data.history ??= [];
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
    return this;
  }

  private save(): Promise<void> {
    // Scritture serializzate e atomiche (tmp + rename) per non corrompere il file.
    this.queue = this.queue.then(async () => {
      await mkdir(dirname(this.path), { recursive: true });
      const tmp = `${this.path}.tmp`;
      await writeFile(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 });
      await rename(tmp, this.path);
    });
    return this.queue;
  }

  listAccounts(): PublicAccount[] {
    return this.data.accounts.map(({ secretEnc: _secret, ...rest }) => rest);
  }

  getAccount(id: string): StoredAccount | undefined {
    return this.data.accounts.find(a => a.id === id);
  }

  credentials(account: StoredAccount): Credentials {
    return {
      username: account.username,
      secret: decrypt(account.secretEnc, this.secret),
      targetId: account.targetId,
      serviceUrl: account.serviceUrl,
    };
  }

  async addAccount(input: {
    platform: Platform;
    client: string;
    username: string;
    secret: string;
    targetId?: string;
    serviceUrl?: string;
  }): Promise<PublicAccount> {
    const account: StoredAccount = {
      id: randomUUID(),
      platform: input.platform,
      client: input.client.trim() || input.username,
      username: input.username.trim(),
      secretEnc: encrypt(input.secret, this.secret),
      targetId: input.targetId?.trim() || undefined,
      serviceUrl: input.serviceUrl?.trim() || undefined,
      createdAt: new Date().toISOString(),
    };
    this.data.accounts.push(account);
    await this.save();
    const { secretEnc: _secret, ...pub } = account;
    return pub;
  }

  async removeAccount(id: string): Promise<boolean> {
    const before = this.data.accounts.length;
    this.data.accounts = this.data.accounts.filter(a => a.id !== id);
    if (this.data.accounts.length === before) return false;
    await this.save();
    return true;
  }

  async setCheck(id: string, ok: boolean, message: string): Promise<void> {
    const a = this.getAccount(id);
    if (!a) return;
    a.lastCheck = { at: new Date().toISOString(), ok, message };
    await this.save();
  }

  history(limit = 50): PublishLog[] {
    return this.data.history.slice(-limit).reverse();
  }

  async addHistory(entry: Omit<PublishLog, 'id' | 'at'>): Promise<PublishLog> {
    const log: PublishLog = { id: randomUUID(), at: new Date().toISOString(), ...entry };
    this.data.history.push(log);
    this.data.history = this.data.history.slice(-500);
    await this.save();
    return log;
  }
}
