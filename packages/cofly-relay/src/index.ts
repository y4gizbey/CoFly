import { CoflyRelayServer } from './relayServer.js';

const port = Number(process.env.COFLY_RELAY_PORT ?? 8787);
const host = process.env.COFLY_RELAY_HOST ?? '0.0.0.0';

const relay = new CoflyRelayServer({ port, host });
relay
  .start()
  .then((boundPort) => {
    console.log(`[CoFly Relay] Dinleniyor -> ws://${host}:${boundPort} (health: http://localhost:${boundPort}/health)`);
  })
  .catch((err) => {
    console.error('[CoFly Relay] Başlatma hatası:', err);
    process.exit(1);
  });
