package com.split;

import java.util.*;
import java.nio.charset.StandardCharsets;
import jakarta.validation.constraints.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;

@Service
public class Billing {
    public static final int SETUP = 1_000_000, MONTHLY = 150_000;
    public static final String TERMS = "2026-09-20";
    public record Signup(@NotBlank @Size(max=100) String name,
        @NotBlank @Pattern(regexp="[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])") String slug,
        @NotBlank @Email @Size(max=160) String email,
        @NotBlank @Size(min=12,max=72) String password, @AssertTrue boolean acceptedTerms) {}
    private final JdbcTemplate db; private final TenantDb tenants; private final boolean demo;
    public Billing(JdbcTemplate db,TenantDb tenants,@Value("${split.demo}") boolean demo) {this.db=db;this.tenants=tenants;this.demo=demo;}
    public UUID register(Signup s) {
        if(s.password().getBytes(StandardCharsets.UTF_8).length>72) throw ApiError.bad("La contraseña no puede superar 72 bytes.");
        if(Set.of("lumbre","oliva","admin","api","www","s-plit").contains(s.slug())) throw ApiError.bad("Elige otra dirección para tu restaurante.");
        String hash=new BCryptPasswordEncoder(12).encode(s.password()); UUID tid=UUID.randomUUID();
        return tenants.in(tid,()->{
            db.update("insert into restaurants(id,slug,name,tagline,logo_text,accepting_orders) values (?,?,?,'Bienvenido a nuestra mesa',?,false)",tid,s.slug(),s.name().strip(),s.name().strip().substring(0,1));
            db.update("insert into staff_accounts values (?,?,?,?,?,'ADMIN')",UUID.randomUUID(),tid,s.email().strip().toLowerCase(Locale.ROOT),s.name().strip(),hash);
            db.update("insert into billing_accounts(tenant_id,terms_version) values (?,?)",tid,TERMS);
            return tid;
        });
    }
    public boolean active(UUID tenant) {
        if(isDemo(tenant)) return true;
        return tenants.in(tenant,()->Boolean.TRUE.equals(db.queryForObject("select exists(select 1 from billing_accounts where tenant_id=? and paid_until>now())",Boolean.class,tenant)));
    }
    public boolean isDemo(UUID tid) {return demo && Boolean.TRUE.equals(db.queryForObject("select exists(select 1 from restaurants where id=? and slug in ('lumbre','oliva'))",Boolean.class,tid));}
    public void requireActive(UUID tid) {if(!active(tid)) throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.PAYMENT_REQUIRED,"Activa o renueva tu plan desde Mi cuenta.");}
    public Map<String,Object> account(Auth.Staff s) {
        return tenants.in(s.tenantId(),()->{
            var result=new LinkedHashMap<String,Object>();result.put("staff",s);result.put("active",active(s.tenantId()));result.put("demo",isDemo(s.tenantId()));
            var rows=db.queryForList("select paid_until,activated_at,terms_version from billing_accounts where tenant_id=?",s.tenantId());
            result.put("billing",rows.isEmpty()?null:Store.clean(rows.getFirst()));
            result.put("setup",SETUP);result.put("monthly",MONTHLY);result.put("currency","MXN");result.put("renewalMode","MANUAL");
            return result;
        });
    }
}
