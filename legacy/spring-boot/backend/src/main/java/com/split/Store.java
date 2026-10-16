package com.split;

import java.util.*;
import java.sql.Timestamp;
import org.springframework.stereotype.Service;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.beans.factory.annotation.Value;
import jakarta.validation.constraints.*;
import jakarta.validation.Valid;

@Service
public class Store {
    public record Line(@NotNull UUID productId, @Min(1) @Max(20) int quantity) {}
    public record Checkout(@NotBlank @Size(max=60) String guestName, @Size(max=240) String notes,
                           @NotNull @Size(min=1,max=30) List<@Valid Line> items,
                           @Min(0) @Max(30) int tipPercent, @NotNull UUID requestKey) {}
    public record Product(@NotBlank @Size(max=100) String name, @NotNull @Size(max=300) String description,
                          @NotBlank @Size(max=40) String category, @Min(1) @Max(10000000) int price,
                          @NotNull @Pattern(regexp="tacos|burger|salad|coffee|pizza|dessert|drink|bowl") String image,
                          boolean available, boolean featured) {}
    public record Theme(@NotBlank @Size(max=100) String name, @NotBlank @Size(max=160) String tagline,
                        @Pattern(regexp="#[0-9a-fA-F]{6}") @NotNull String primaryColor,
                        @Pattern(regexp="#[0-9a-fA-F]{6}") @NotNull String backgroundColor,
                        @NotBlank @Size(max=8) String logoText, boolean acceptingOrders) {}
    public record TableInput(@Min(1) @Max(999) int number, @Min(1) @Max(30) int seats, boolean active) {}
    final JdbcTemplate db;
    final TenantDb tenantDb;
    final boolean demo;
    final Billing billing;
    public Store(JdbcTemplate db,TenantDb tenantDb,Billing billing,@Value("${split.demo}") boolean demo) { this.db=db; this.tenantDb=tenantDb; this.billing=billing; this.demo=demo; }
    UUID tenant(String slug) { var rows=db.queryForList("select id from restaurants where slug=?",slug); if(rows.isEmpty()) throw ApiError.missing(); return (UUID)rows.getFirst().get("id"); }
    public static Map<String,Object> clean(Map<String,Object> row) {
        var out=new LinkedHashMap<String,Object>();
        row.forEach((key,v) -> {
            String[] bits=key.split("_"); StringBuilder k=new StringBuilder(bits[0]);
            for(int i=1;i<bits.length;i++) k.append(Character.toUpperCase(bits[i].charAt(0))).append(bits[i].substring(1));
            out.put(k.toString(),v instanceof Timestamp t ? t.toInstant().toString() : v);
        }); return out;
    }
    List<Map<String,Object>> rows(String sql,Object... args) { return db.queryForList(sql,args).stream().map(Store::clean).toList(); }
    Map<String,Object> restaurant(UUID tenant) { return rows("select * from restaurants where id=?",tenant).getFirst(); }
    Map<String,Object> order(UUID id) {
        var matches=rows("select o.id,o.number,o.guest_name,o.notes,o.status,o.payment_status,o.subtotal,o.tip,o.total,o.currency,o.created_at,o.updated_at,t.number as table_number from orders o join dining_tables t on t.id=o.table_id where o.id=?",id);
        if(matches.isEmpty()) throw ApiError.missing();
        var o=matches.getFirst();
        o.put("items",rows("select product_id,name,unit_price,quantity from order_items where order_id=? order by name",id));
        return o;
    }
    Map<String,Object> staffOrder(Auth.Staff staff,UUID id) {
        var result=order(id);if(staff.role().equals("KITCHEN"))stripMoney(result);return result;
    }
    private void stripMoney(Map<String,Object> order) {
        order.remove("subtotal");order.remove("tip");order.remove("total");((List<Map<String,Object>>)order.get("items")).forEach(i->i.remove("unitPrice"));
    }
    public Map<String,Object> staffData(Auth.Staff staff) {
        return tenantDb.in(staff.tenantId(),()-> {
            var ids=db.queryForList("select id from orders where created_at>now()-interval '7 days' order by created_at desc limit 200",UUID.class);
            return Map.of("restaurant",restaurant(staff.tenantId()),"products",rows("select * from products order by category,name"),
              "tables",rows("select t.*, (select count(*) from orders o where o.table_id=t.id and o.status in ('SENT_TO_BAR','PREPARING','READY')) as active_orders from dining_tables t order by t.number"),
              "orders",ids.stream().map(this::order).toList(),"demo",demo,"staff",staff);
        });
    }
    public Map<String,Object> menu(String slug,UUID qr) {
        UUID tid=tenant(slug);
        return tenantDb.in(tid,()-> {
            var result=new LinkedHashMap<String,Object>();
            var restaurant=restaurant(tid); if(!billing.active(tid)) restaurant.put("acceptingOrders",false);
            result.put("restaurant",restaurant);
            result.put("products",rows("select * from products order by featured desc,category,name"));
            result.put("demo",demo);
            result.put("table",qr==null ? null : rows("select id,number,seats,active from dining_tables where qr_token=?",qr).stream().findFirst().orElseThrow(ApiError::missing));
            return result;
        });
    }
    public Map<String,Object> guestSession(String slug,UUID qr) {
        UUID tid=tenant(slug);
        billing.requireActive(tid);
        return tenantDb.in(tid,()-> {
            var tables=db.queryForList("select id from dining_tables where qr_token=? and active=true",qr);
            if(tables.isEmpty()) throw ApiError.bad("Esta mesa no está disponible. Pide ayuda al personal.");
            UUID id=UUID.randomUUID(); String token=Auth.token();
            db.update("insert into guest_sessions values (?,?,?,?,now()+interval '4 hours')",id,tid,tables.getFirst().get("id"),Auth.hash(token));
            return Map.of("token",token,"expiresIn",14400);
        });
    }
    Map<String,Object> guest(String token) {
        if(token==null || token.length()>200) throw ApiError.unauthorized();
        var rows=db.queryForList("select * from guest_sessions where token_hash=? and expires_at>now()",Auth.hash(token));
        if(rows.isEmpty()) throw ApiError.unauthorized(); return rows.getFirst();
    }
    private String fingerprint(Checkout c) {
        return Auth.hash(c.guestName().strip()+"|"+Objects.toString(c.notes(),"")+"|"+c.tipPercent()+"|"+c.items().stream().sorted(Comparator.comparing(l->l.productId().toString())).map(l->l.productId()+":"+l.quantity()).toList());
    }
    public Map<String,Object> checkout(String slug,String token,Checkout input) {
        UUID tid=tenant(slug);
        billing.requireActive(tid);
        return tenantDb.in(tid,()-> {
            var g=guest(token); UUID gid=(UUID)g.get("id");
            // Serialize retries for the same guest before checking the unique idempotency key.
            db.queryForObject("select id from guest_sessions where id=? for update",UUID.class,gid);
            String fingerprint=fingerprint(input);
            var existing=db.queryForList("select id,request_hash from orders where guest_id=? and request_key=?",gid,input.requestKey());
            if(!existing.isEmpty()) {
                if(!existing.getFirst().get("request_hash").equals(fingerprint)) throw ApiError.bad("Este intento de pago ya corresponde a otro carrito.");
                return order((UUID)existing.getFirst().get("id"));
            }
            if(!Boolean.TRUE.equals(restaurant(tid).get("acceptingOrders"))) throw ApiError.bad("El restaurante pausó los pedidos. Inténtalo más tarde.");
            if(!Boolean.TRUE.equals(db.queryForObject("select active from dining_tables where id=?",Boolean.class,g.get("table_id")))) throw ApiError.bad("La mesa ya no acepta pedidos.");
            var items=new ArrayList<Map<String,Object>>(); int subtotal=0; var seen=new HashSet<UUID>();
            for(Line line:input.items()) {
                if(!seen.add(line.productId())) throw ApiError.bad("Un producto aparece más de una vez.");
                var p=db.queryForList("select * from products where id=? and available=true for share",line.productId());
                if(p.isEmpty()) throw ApiError.bad("Un producto ya no está disponible. Actualiza tu carrito.");
                var product=p.getFirst(); long next=(long)subtotal+(long)(Integer)product.get("price")*line.quantity();
                if(next>10_000_000) throw ApiError.bad("El pedido supera el límite de $100,000 MXN antes de propina.");
                subtotal=(int)next;
                items.add(Map.of("product",product,"quantity",line.quantity()));
            }
            int tip=Math.toIntExact(Math.round(subtotal*input.tipPercent()/100.0)); UUID id=UUID.randomUUID();
            db.update("insert into orders (id,tenant_id,guest_id,table_id,guest_name,notes,status,payment_status,subtotal,tip,total,request_key,request_hash) values (?,?,?,?,?,?,'PAYMENT_PENDING','PENDING',?,?,?,?,?)",id,tid,gid,g.get("table_id"),input.guestName().strip(),Objects.toString(input.notes(),""),subtotal,tip,subtotal+tip,input.requestKey(),fingerprint);
            for(var item:items) {
                var p=(Map<?,?>)item.get("product");
                db.update("insert into order_items values (?,?,?,?,?,?,?)",UUID.randomUUID(),tid,id,p.get("id"),p.get("name"),p.get("price"),item.get("quantity"));
            }
            event(tid,id,"PAYMENT_PENDING"); return order(id);
        });
    }
    void event(UUID tid,UUID order,String event) { db.update("insert into order_events(id,tenant_id,order_id,event) values (?,?,?,?)",UUID.randomUUID(),tid,order,event); }
    public List<Map<String,Object>> guestOrders(String slug,String token) {
        return tenantDb.in(tenant(slug),()-> {
            var g=guest(token);
            return db.queryForList("select id from orders where guest_id=? order by created_at desc",UUID.class,g.get("id")).stream().map(this::order).toList();
        });
    }
    /** Deliberately only available in demo mode. A real provider must use a verified server webhook. */
    public Map<String,Object> demoPay(String slug,String token,UUID id,boolean success) {
        if(!demo) throw ApiError.missing();
        UUID tid=tenant(slug);
        return tenantDb.in(tid,()-> {
            var g=guest(token);
            var found=db.queryForList("select status,payment_status from orders where id=? and guest_id=? for update",id,g.get("id"));
            if(found.isEmpty()) throw ApiError.missing();
            var state=found.getFirst();
            if(state.get("payment_status").equals("PAID")) return order(id);
            if(!state.get("status").equals("PAYMENT_PENDING")) throw ApiError.bad("Este pedido ya no se puede pagar.");
            if(success) {
                db.update("update orders set payment_status='PAID',status='SENT_TO_BAR',updated_at=now() where id=?",id);
                event(tid,id,"DEMO_PAYMENT_CONFIRMED"); event(tid,id,"SENT_TO_BAR");
            } else {
                db.update("update orders set payment_status='FAILED',updated_at=now() where id=?",id); event(tid,id,"DEMO_PAYMENT_FAILED");
            }
            return order(id);
        });
    }
    public static boolean canTransition(String from,String to) {
        return switch(from) { case "SENT_TO_BAR" -> to.equals("PREPARING"); case "PREPARING" -> to.equals("READY"); case "READY" -> to.equals("COMPLETED"); default -> false; };
    }
    public Map<String,Object> kitchenData(Auth.Staff staff) {
        return tenantDb.in(staff.tenantId(),()->{
            var orders=db.queryForList("select id from orders where payment_status='PAID' and created_at>now()-interval '1 day' order by created_at",UUID.class).stream().map(this::order).toList();
            orders.forEach(this::stripMoney);
            return Map.of("restaurant",restaurant(staff.tenantId()),"products",List.of(),"tables",List.of(),"orders",orders,"staff",staff,"demo",demo);
        });
    }
    public Map<String,Object> transition(Auth.Staff staff,UUID id,String next) {
        return tenantDb.in(staff.tenantId(),()-> {
            var found=db.queryForList("select status,payment_status from orders where id=? for update",id);
            if(found.isEmpty()) throw ApiError.missing();
            var s=found.getFirst();
            if(s.get("status").equals(next)) return staffOrder(staff,id);
            if(!s.get("payment_status").equals("PAID") || !canTransition((String)s.get("status"),next)) throw ApiError.bad("Ese cambio de estado no está permitido.");
            db.update("update orders set status=?,updated_at=now() where id=?",next,id); event(staff.tenantId(),id,next); return staffOrder(staff,id);
        });
    }
    public Map<String,Object> refund(Auth.Staff staff,UUID id) {
        if(!demo) throw ApiError.bad("Los reembolsos reales requieren conectar la pasarela de pagos.");
        return tenantDb.in(staff.tenantId(),()-> {
            var found=db.queryForList("select payment_status from orders where id=? for update",id);
            if(found.isEmpty()) throw ApiError.missing();
            if(found.getFirst().get("payment_status").equals("REFUNDED")) return order(id);
            if(!found.getFirst().get("payment_status").equals("PAID")) throw ApiError.bad("Este pedido no tiene un pago confirmado.");
            db.update("update orders set status='CANCELLED',payment_status='REFUNDED',updated_at=now() where id=?",id);
            event(staff.tenantId(),id,"DEMO_REFUNDED"); return order(id);
        });
    }
    public UUID product(Auth.Staff staff,UUID id,Product p) {
        return tenantDb.in(staff.tenantId(),()-> {
            UUID key=id==null ? UUID.randomUUID():id;
            if(id==null) db.update("insert into products values (?,?,?,?,?,?,?,?,?)",key,staff.tenantId(),p.name().strip(),p.description(),p.category().strip(),p.price(),p.image(),p.available(),p.featured());
            else if(db.update("update products set name=?,description=?,category=?,price=?,image=?,available=?,featured=? where id=?",p.name().strip(),p.description(),p.category().strip(),p.price(),p.image(),p.available(),p.featured(),id)==0) throw ApiError.missing();
            return key;
        });
    }
    public void theme(Auth.Staff staff,Theme t) { db.update("update restaurants set name=?,tagline=?,primary_color=?,background_color=?,logo_text=?,accepting_orders=? where id=?",t.name().strip(),t.tagline(),t.primaryColor(),t.backgroundColor(),t.logoText(),t.acceptingOrders(),staff.tenantId()); }
    public UUID table(Auth.Staff staff,UUID id,TableInput t) {
        return tenantDb.in(staff.tenantId(),()-> {
            UUID key=id==null?UUID.randomUUID():id;
            if(id==null) db.update("insert into dining_tables values (?,?,?,?,?,?)",key,staff.tenantId(),t.number(),t.seats(),UUID.randomUUID(),t.active());
            else if(db.update("update dining_tables set number=?,seats=?,active=? where id=?",t.number(),t.seats(),t.active(),id)==0) throw ApiError.missing();
            return key;
        });
    }
}
