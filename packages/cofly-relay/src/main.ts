import { RelayServer } from './relayServer.js';

const number = (name: string, fallback: number): number => {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) throw new Error(`${name} geçerli bir tam sayı olmalı`);
  return value;
};

const server = new RelayServer({
  host: process.env.HOST ?? '0.0.0.0',
  port: number('PORT', 8787),
  maxRooms: number('MAX_ROOMS', 2000),
  maxConnectionsPerIp: number('MAX_CONNECTIONS_PER_IP', 12),
  trustProxy: process.env.TRUST_PROXY === '1',
  log: (event, detail) => console.log(JSON.stringify({ at: new Date().toISOString(), event, ...detail })),
});
const port = await server.start();
console.log(JSON.stringify({ at: new Date().toISOString(), event: 'listening', port }));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void server.stop().then(() => process.exit(0)));
