import 'reflect-metadata';
import { Module } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { AddressInfo } from 'net';
import { BullMonitorModule } from '../monitor.module';

const apps: INestApplication[] = [];

/** boots a real Nest (express) app on a free port and returns its origin */
const boot = async (
  prefix?: string,
  options: { baseUrl?: string } = {}
): Promise<string> => {
  @Module({
    imports: [
      BullMonitorModule.forRoot({
        path: '/admin/queues',
        queues: [],
        ...options,
      }),
    ],
  })
  class AppModule {}

  const app = await NestFactory.create(AppModule, { logger: false });
  if (prefix) app.setGlobalPrefix(prefix);
  await app.listen(0, '127.0.0.1');
  apps.push(app);
  return `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
};

const graphql = (url: string) =>
  fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: '{ __typename }' }),
  });

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe('dashboard under a global prefix', () => {
  it('links assets and GraphQL through the prefix, and serves them there', async () => {
    const origin = await boot('api');

    const page = await fetch(`${origin}/api/admin/queues`);
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain('src="/api/admin/queues/ui/main.js');
    expect(html).toContain('href="/api/admin/queues/ui/style.css');
    expect(html).toContain('content="/api/admin/queues/graphql"');
    expect(html).not.toMatch(/(?:src|href|content)="\/admin\/queues/);

    const script = html.match(/src="([^"]+main\.js[^"]*)"/)![1];
    expect((await fetch(`${origin}${script}`)).status).toBe(200);

    const gql = await graphql(`${origin}/api/admin/queues/graphql`);
    expect(gql.status).toBe(200);
    expect(await gql.json()).toEqual({ data: { __typename: 'Query' } });
  });

  it('does not double the prefix when the url ends with a slash', async () => {
    const origin = await boot('api');
    const html = await (await fetch(`${origin}/api/admin/queues/`)).text();
    expect(html).toContain('src="/api/admin/queues/ui/main.js');
    expect(html).toContain('content="/api/admin/queues/graphql"');
  });

  it('keeps serving at the bare path when there is no prefix', async () => {
    const origin = await boot();
    const html = await (await fetch(`${origin}/admin/queues`)).text();
    expect(html).toContain('src="/admin/queues/ui/main.js');
    expect(html).toContain('content="/admin/queues/graphql"');
    expect((await graphql(`${origin}/admin/queues/graphql`)).status).toBe(200);
  });

  it('lets an explicit baseUrl win, for a proxy that rewrites the path', async () => {
    const origin = await boot('api', { baseUrl: '/public/queues' });
    const html = await (await fetch(`${origin}/api/admin/queues`)).text();
    expect(html).toContain('src="/public/queues/ui/main.js');
    expect(html).toContain('content="/public/queues/graphql"');
  });
});
