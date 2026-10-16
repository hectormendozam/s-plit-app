import { createApp } from './bootstrap';
import { Config } from './common/config';

async function main() {
  const app = await createApp();
  const config = app.get(Config);
  await app.listen(config.port, config.host);
  console.log(`S-plit NestJS ready on ${config.host}:${config.port}`);
}
void main().catch((error) => {
  console.error(`Startup failed: ${error.message}`);
  process.exitCode = 1;
});
