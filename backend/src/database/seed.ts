import { randomUUID } from 'node:crypto';
import { hash as passwordHash } from 'bcrypt';
import { Config } from '../common/config';
import { hash, token } from '../common/crypto';
import { Database } from './database';
import { curatedEnglishProduct } from '../restaurants/translations.service';

const catalogs: Record<string, [string, string, string, number, string][]> = {
  lumbre: [
    [
      'Tacos de arrachera',
      'Arrachera a la parrilla, guacamole y cebolla encurtida.',
      'Favoritos',
      18500,
      'tacos',
    ],
    ['Burger de la casa', 'Carne a la parrilla, cheddar y papas crujientes.', 'Favoritos', 22500, 'burger'],
    ['Ensalada del huerto', 'Hojas frescas, aguacate y vinagreta de limón.', 'Entradas', 14500, 'salad'],
    ['Pizza de burrata', 'Masa artesanal, pomodoro, burrata y albahaca.', 'Platos fuertes', 24500, 'pizza'],
    ['Bowl de temporada', 'Arroz, verduras asadas y aderezo de la casa.', 'Platos fuertes', 16500, 'bowl'],
    ['Limonada de la casa', 'Limón, hierbabuena y jengibre.', 'Bebidas', 6500, 'drink'],
    ['Cold brew', 'Café de especialidad extraído en frío.', 'Bebidas', 7500, 'coffee'],
    ['Brownie de chocolate', 'Chocolate oscuro y helado de vainilla.', 'Postres', 9500, 'dessert'],
  ],
  oliva: [
    ['Bowl mediterráneo', 'Quinoa, hummus, pepino y hierbas frescas.', 'Favoritos', 17500, 'bowl'],
    ['Ensalada Oliva', 'Hojas, pera, nuez y aderezo de mostaza.', 'Favoritos', 15500, 'salad'],
    ['Pizza del jardín', 'Masa madre, verduras y mozzarella.', 'Platos fuertes', 21500, 'pizza'],
    ['Tacos de hongos', 'Hongos asados, aguacate y salsa verde.', 'Platos fuertes', 16500, 'tacos'],
    ['Té cítrico', 'Infusión fría con naranja y romero.', 'Bebidas', 6000, 'drink'],
    ['Latte de avena', 'Espresso y leche de avena.', 'Bebidas', 7000, 'coffee'],
    ['Pastel de cacao', 'Cacao, nuez tostada y crema de vainilla.', 'Postres', 10500, 'dessert'],
  ],
};
export async function seed() {
  const config = new Config();
  if (!config.demo || config.production)
    throw new Error('Seed requires DEMO_MODE=true and a non-production environment');
  const db = new Database(config);
  try {
    await db.onModuleInit();
    const password = await passwordHash('split-demo-2026', 12);
    for (const slug of ['lumbre', 'oliva']) {
      if ((await db.query('select id from restaurants where slug=$1', [slug])).length) continue;
      const tenant = randomUUID();
      await db.transaction(tenant, async () => {
        await db.query(
          'insert into restaurants(id,slug,name,tagline,primary_color,background_color,logo_text,accepting_orders,tagline_en) values($1,$2,$3,$4,$5,$6,$7,true,$8)',
          [
            tenant,
            slug,
            slug === 'lumbre' ? 'Lumbre' : 'Oliva',
            slug === 'lumbre' ? 'Cocina honesta. Buenos momentos.' : 'Fresco, de temporada y para compartir.',
            slug === 'lumbre' ? '#d9633b' : '#47745a',
            slug === 'lumbre' ? '#faf7f1' : '#f5f7f0',
            slug === 'lumbre' ? 'Lu' : 'Ol',
            slug === 'lumbre' ? 'Honest cooking. Good moments.' : 'Fresh, seasonal, and made for sharing.',
          ],
        );
        for (const [email, name, role] of [
          ['admin@split.demo', 'Alex Rivera', 'ADMIN'],
          ['cocina@split.demo', 'Equipo de cocina', 'KITCHEN'],
        ])
          await db.query('insert into staff_accounts values($1,$2,$3,$4,$5,$6)', [
            randomUUID(),
            tenant,
            email,
            name,
            password,
            role,
          ]);
        const tables: string[] = [],
          products: string[] = [];
        for (let i = 0; i < 12; i++) {
          const id = randomUUID();
          tables.push(id);
          await db.query('insert into dining_tables values($1,$2,$3,$4,$5,true)', [
            id,
            tenant,
            i + 1,
            i > 7 ? 6 : 4,
            randomUUID(),
          ]);
        }
        for (const [i, p] of catalogs[slug].entries()) {
          const id = randomUUID();
          products.push(id);
          const english = curatedEnglishProduct(p[0]);
          await db.query(
            'insert into products(id,tenant_id,name,description,category,price,image,available,featured,name_en,description_en,category_en) values($1,$2,$3,$4,$5,$6,$7,true,$8,$9,$10,$11)',
            [
              id,
              tenant,
              ...p,
              i < 2,
              english?.nameEn ?? null,
              english?.descriptionEn ?? null,
              english?.categoryEn ?? null,
            ],
          );
        }
        const names = [
          'Mariana',
          'Carlos',
          'Andrea',
          'Diego',
          'Sofía',
          'Ricardo',
          'Valeria',
          'Pablo',
          'Lucía',
          'Fernanda',
          'Luis',
          'Camila',
        ];
        for (let i = 0; i < 12; i++) {
          const guest = randomUUID(),
            order = randomUUID(),
            product = i % products.length,
            quantity = i % 3 === 0 ? 2 : 1,
            price = catalogs[slug][product][3],
            subtotal = quantity * price;
          await db.query("insert into guest_sessions values($1,$2,$3,$4,now()+interval '4 hours')", [
            guest,
            tenant,
            tables[i % 8],
            hash(token()),
          ]);
          await db.query(
            `insert into orders(id,tenant_id,guest_id,table_id,guest_name,notes,status,payment_status,subtotal,tip,total,request_key,request_hash,created_at,updated_at)
            values($1,$2,$3,$4,$5,'',$6,'PAID',$7,0,$7,$8,$9,now()-($10*interval '1 minute'),now()-($10*interval '1 minute'))`,
            [
              order,
              tenant,
              guest,
              tables[i % 8],
              names[i],
              i < 2 ? 'SENT_TO_BAR' : i < 4 ? 'PREPARING' : i === 4 ? 'READY' : 'COMPLETED',
              subtotal,
              randomUUID(),
              hash('seed:' + order),
              i < 5 ? i * 3 + 1 : (i - 4) * 35,
            ],
          );
          await db.query('insert into order_items values($1,$2,$3,$4,$5,$6,$7)', [
            randomUUID(),
            tenant,
            order,
            products[product],
            catalogs[slug][product][0],
            price,
            quantity,
          ]);
          await db.query('insert into order_events(id,tenant_id,order_id,event) values($1,$2,$3,$4)', [
            randomUUID(),
            tenant,
            order,
            'DEMO_SEED',
          ]);
        }
      });
      console.log(`Seeded ${slug}`);
    }
  } finally {
    await db.onApplicationShutdown();
  }
}
if (require.main === module)
  seed().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
