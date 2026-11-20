import { buildApp } from './app.js';

const { app, config } = await buildApp();

try {
  await app.listen({ port: config.port, host: config.host });
  app.log.info(
    { staticDir: config.staticDir ?? '(ingen – kjør "pnpm build" for å servere webappen fra serveren)' },
    `Musikkduellen-serveren kjører på http://localhost:${config.port}`,
  );
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    app.log.info(`Mottok ${sig}, avslutter…`);
    void app.close().then(() => process.exit(0));
  });
}
