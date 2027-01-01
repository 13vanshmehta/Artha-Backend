import { createHash, createHmac } from 'node:crypto';

/**
 * Minimal AWS Signature V4 query-string presigning for S3-compatible object
 * storage (AWS S3, Cloudflare R2, Neon Object Storage, MinIO). Path-style URLs.
 * No SDK needed, so the serverless bundle stays small.
 */
export interface S3Config {
  endpoint: string; // e.g. https://<account>.r2.cloudflarestorage.com
  region: string; // "auto" for R2
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export function s3ConfigFromEnv(env = process.env): S3Config | null {
  // Tests read .env.local too; never let them write into the real bucket.
  if (env.NODE_ENV === 'test' && env.CHAT_S3_ALLOW_IN_TEST !== 'true') return null;
  const endpoint = env.CHAT_S3_ENDPOINT?.trim();
  const bucket = env.CHAT_S3_BUCKET?.trim();
  const accessKeyId = env.CHAT_S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.CHAT_S3_SECRET_ACCESS_KEY?.trim();
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  return {
    endpoint: endpoint.replace(/\/+$/, ''),
    region: env.CHAT_S3_REGION?.trim() || 'auto',
    bucket,
    accessKeyId,
    secretAccessKey,
  };
}

const enc = (s: string) =>
  encodeURIComponent(s).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const hmac = (key: Buffer | string, s: string) =>
  createHmac('sha256', key).update(s).digest();

export function presignS3Url(
  cfg: S3Config,
  method: 'GET' | 'PUT' | 'DELETE',
  key: string,
  expiresSeconds: number,
  now = new Date(),
): string {
  const url = new URL(cfg.endpoint);
  const host = url.host;
  const amzDate = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const date = amzDate.slice(0, 8);
  const scope = `${date}/${cfg.region}/s3/aws4_request`;
  const basePath = url.pathname.replace(/\/+$/, '');
  // An empty bucket means a virtual-hosted endpoint (bucket already in the host).
  const bucketPart = cfg.bucket ? `/${enc(cfg.bucket)}` : '';
  const canonicalUri =
    `${basePath}${bucketPart}/` + key.split('/').map(enc).join('/');
  const params: Record<string, string> = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${cfg.accessKeyId}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expiresSeconds),
    'X-Amz-SignedHeaders': 'host',
  };
  const canonicalQuery = Object.keys(params)
    .sort()
    .map((k) => `${enc(k)}=${enc(params[k])}`)
    .join('&');
  const canonicalRequest = [
    method,
    canonicalUri,
    canonicalQuery,
    `host:${host}\n`,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    sha256(canonicalRequest),
  ].join('\n');
  const kDate = hmac(`AWS4${cfg.secretAccessKey}`, date);
  const kRegion = hmac(kDate, cfg.region);
  const kService = hmac(kRegion, 's3');
  const kSigning = hmac(kService, 'aws4_request');
  const signature = createHmac('sha256', kSigning)
    .update(stringToSign)
    .digest('hex');
  return `${url.protocol}//${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

/** Object key of one encrypted chunk of a chat attachment. */
export function chatMediaObjectKey(mediaId: string, index: number): string {
  return `chat/${mediaId}/${index}`;
}

/**
 * Best-effort removal of an attachment's chunks from object storage, so
 * deleted or abandoned media stops using space. Never throws; returns how
 * many chunks could not be deleted (a retry later is harmless).
 */
export async function deleteChatMediaObjects(
  cfg: S3Config,
  mediaId: string,
  chunkCount: number,
): Promise<number> {
  const results = await Promise.allSettled(
    Array.from({ length: chunkCount }, async (_, i) => {
      const res = await fetch(
        presignS3Url(cfg, 'DELETE', chatMediaObjectKey(mediaId, i), 300),
        { method: 'DELETE' },
      );
      // 404 means it is already gone, which is what we want.
      if (!res.ok && res.status !== 404) throw new Error(`HTTP ${res.status}`);
    }),
  );
  return results.filter((r) => r.status === 'rejected').length;
}
