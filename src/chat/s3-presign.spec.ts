import {
  chatMediaObjectKey,
  deleteChatMediaObjects,
  presignS3Url,
  s3ConfigFromEnv,
} from './s3-presign';

describe('presignS3Url', () => {
  it('matches the AWS SigV4 query-string example', () => {
    // https://docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html
    const url = presignS3Url(
      {
        endpoint: 'https://examplebucket.s3.amazonaws.com',
        region: 'us-east-1',
        bucket: '',
        accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
        secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      },
      'GET',
      'test.txt',
      86400,
      new Date('2013-05-24T00:00:00Z'),
    );
    expect(url).toContain(
      'X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404',
    );
  });
});

const cfg = {
  endpoint: 'https://s3.us-west-004.backblazeb2.com',
  region: 'us-west-004',
  bucket: 'artha-bucket-media',
  accessKeyId: 'KEYID',
  secretAccessKey: 'SECRET',
};

describe('chat media objects', () => {
  afterEach(() => jest.restoreAllMocks());

  it('signs DELETE links for each chunk path', () => {
    const url = new URL(presignS3Url(cfg, 'DELETE', chatMediaObjectKey('m1', 2), 300));
    expect(url.pathname).toBe('/artha-bucket-media/chat/m1/2');
    expect(url.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('deletes every chunk, treats 404 as done, and reports failures without throwing', async () => {
    const calls: string[] = [];
    jest.spyOn(global, 'fetch').mockImplementation(async (input: any, init?: any) => {
      const path = new URL(String(input)).pathname;
      calls.push(`${init?.method} ${path}`);
      const status = path.endsWith('/1') ? 404 : path.endsWith('/2') ? 500 : 204;
      return new Response(null, { status });
    });
    const failed = await deleteChatMediaObjects(cfg, 'm1', 3);
    expect(calls.sort()).toEqual([
      'DELETE /artha-bucket-media/chat/m1/0',
      'DELETE /artha-bucket-media/chat/m1/1',
      'DELETE /artha-bucket-media/chat/m1/2',
    ]);
    expect(failed).toBe(1);
  });

  it('ignores bucket settings under tests unless explicitly allowed', () => {
    const env = {
      NODE_ENV: 'test',
      CHAT_S3_ENDPOINT: cfg.endpoint,
      CHAT_S3_BUCKET: cfg.bucket,
      CHAT_S3_ACCESS_KEY_ID: 'k',
      CHAT_S3_SECRET_ACCESS_KEY: 's',
    };
    expect(s3ConfigFromEnv(env)).toBeNull();
    expect(s3ConfigFromEnv({ ...env, CHAT_S3_ALLOW_IN_TEST: 'true' })?.region).toBe('auto');
    expect(s3ConfigFromEnv({ ...env, NODE_ENV: 'production', CHAT_S3_REGION: 'us-west-004' })?.region).toBe('us-west-004');
  });
});
