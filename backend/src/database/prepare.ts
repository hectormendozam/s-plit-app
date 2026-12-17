import { migrate } from './migrate';
import { seed } from './seed';
import { provisionRenderAppRole } from './provision-render';
async function prepare() {
  if (process.env.DATABASE_USER === 'split_app' && process.env.MIGRATION_USER === 'split_owner')
    await provisionRenderAppRole();
  await migrate();
  if (process.env.DEMO_MODE === 'true') await seed();
}
void prepare().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
