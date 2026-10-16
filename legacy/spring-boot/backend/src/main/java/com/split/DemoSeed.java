package com.split;

import java.util.UUID;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.DependsOn;
import org.springframework.stereotype.Component;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

@Component
@DependsOn("migrations")
@ConditionalOnProperty(name="split.demo",havingValue="true")
public class DemoSeed implements ApplicationRunner {
    private final JdbcTemplate db; private final TenantDb tenants;
    public DemoSeed(JdbcTemplate db,TenantDb tenants) { this.db=db; this.tenants=tenants; }
    public void run(ApplicationArguments args) {
        seed("lumbre","Lumbre","Cocina honesta. Buenos momentos.","#d9633b","#faf7f1","Lu");
        seed("oliva","Oliva","Fresco, de temporada y para compartir.","#47745a","#f5f7f0","Ol");
    }
    private void seed(String slug,String name,String tagline,String color,String background,String logo) {
        if(db.queryForObject("select count(*) from restaurants where slug=?",Integer.class,slug)>0) return;
        UUID tenant=UUID.randomUUID();
        tenants.in(tenant,()-> {
            db.update("insert into restaurants values (?,?,?,?,?,?,?,true)",tenant,slug,name,tagline,color,background,logo);
            var encoder=new BCryptPasswordEncoder();
            db.update("insert into staff_accounts values (?,?,?,?,?,?)",UUID.randomUUID(),tenant,"admin@split.demo","Alex Rivera",encoder.encode("split-demo-2026"),"ADMIN");
            db.update("insert into staff_accounts values (?,?,?,?,?,?)",UUID.randomUUID(),tenant,"cocina@split.demo","Equipo de cocina",encoder.encode("split-demo-2026"),"KITCHEN");
            UUID[] tables=new UUID[12];
            for(int i=0;i<tables.length;i++) { tables[i]=UUID.randomUUID(); db.update("insert into dining_tables values (?,?,?,?,?,true)",tables[i],tenant,i+1,i>7?6:4,UUID.randomUUID()); }
            String[][] catalog = slug.equals("lumbre") ? new String[][] {
                {"Tacos de arrachera","Tortilla de maíz, arrachera a la parrilla, guacamole y cebolla encurtida.","Favoritos","18500","tacos"},
                {"Burger de la casa","Carne a la parrilla, cheddar, cebolla caramelizada y papas crujientes.","Favoritos","22500","burger"},
                {"Ensalada del huerto","Hojas frescas, aguacate, tomate cherry y vinagreta de limón.","Entradas","14500","salad"},
                {"Pizza de burrata","Masa artesanal, pomodoro, burrata fresca y albahaca.","Platos fuertes","24500","pizza"},
                {"Bowl de temporada","Arroz, verduras asadas, aguacate y aderezo de la casa.","Platos fuertes","16500","bowl"},
                {"Limonada de la casa","Limón recién exprimido, hierbabuena y un toque de jengibre.","Bebidas","6500","drink"},
                {"Cold brew","Café de especialidad, extracción en frío durante 18 horas.","Bebidas","7500","coffee"},
                {"Brownie de chocolate","Chocolate oscuro, centro suave y helado de vainilla.","Postres","9500","dessert"}
            } : new String[][] {
                {"Bowl mediterráneo","Quinoa, hummus, pepino, tomate y hierbas frescas.","Favoritos","17500","bowl"},
                {"Ensalada Oliva","Mix de hojas, pera, nuez y aderezo de mostaza.","Favoritos","15500","salad"},
                {"Pizza del jardín","Masa madre, verduras de temporada y mozzarella.","Platos fuertes","21500","pizza"},
                {"Tacos de hongos","Hongos asados, aguacate y salsa verde en tortilla de maíz.","Platos fuertes","16500","tacos"},
                {"Té cítrico","Infusión fría, limón amarillo, naranja y romero.","Bebidas","6000","drink"},
                {"Latte de avena","Espresso de especialidad y leche de avena.","Bebidas","7000","coffee"},
                {"Pastel de cacao","Cacao intenso, nuez tostada y crema de vainilla.","Postres","10500","dessert"}
            };
            UUID[] products=new UUID[catalog.length];
            for(int i=0;i<catalog.length;i++) { var p=catalog[i]; products[i]=UUID.randomUUID(); db.update("insert into products values (?,?,?,?,?,?,?,?,?)",products[i],tenant,p[0],p[1],p[2],Integer.parseInt(p[3]),p[4],true,i<2); }
            String[] names={"Mariana","Carlos","Andrea","Diego","Sofía","Ricardo","Valeria","Pablo","Lucía","Fernanda","Luis","Camila"};
            for(int i=0;i<12;i++) {
                UUID guest=UUID.randomUUID(),order=UUID.randomUUID(); int product=i%catalog.length, qty=i%3==0?2:1, subtotal=Integer.parseInt(catalog[product][3])*qty;
                String state=i<2?"SENT_TO_BAR":i<4?"PREPARING":i==4?"READY":"COMPLETED";
                int minutes=i<5?i*3+1:(i-4)*35;
                db.update("insert into guest_sessions values (?,?,?,?,now()+interval '4 hours')",guest,tenant,tables[i%8],Auth.hash(Auth.token()));
                db.update("insert into orders (id,tenant_id,guest_id,table_id,guest_name,notes,status,payment_status,subtotal,tip,total,request_key,request_hash,created_at,updated_at) values (?,?,?,?,?,?,?,'PAID',?,0,?,?,?,now()-(? * interval '1 minute'),now()-(? * interval '1 minute'))",order,tenant,guest,tables[i%8],names[i],i==2?"Sin cebolla, por favor.":"",state,subtotal,subtotal,UUID.randomUUID(),Auth.hash("seed:"+order),minutes,minutes);
                db.update("insert into order_items values (?,?,?,?,?,?,?)",UUID.randomUUID(),tenant,order,products[product],catalog[product][0],Integer.parseInt(catalog[product][3]),qty);
                db.update("insert into order_events(id,tenant_id,order_id,event) values (?,?,?,?)",UUID.randomUUID(),tenant,order,"DEMO_SEED");
            }
            return null;
        });
    }
}
