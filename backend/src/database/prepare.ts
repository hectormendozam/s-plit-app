import { migrate } from './migrate';
import { seed } from './seed';
async function prepare() {
  await migrate();
  if (process.env.DEMO_MODE === 'true') await seed();
}
void prepare().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
