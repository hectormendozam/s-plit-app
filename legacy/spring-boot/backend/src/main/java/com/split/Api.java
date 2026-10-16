package com.split;

import java.util.*;
import jakarta.servlet.http.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.beans.factory.annotation.Value;

@RestController
@RequestMapping("/api")
public class Api {
    private final Store store; private final Auth auth; private final boolean demo;
    public Api(Store store,Auth auth,@Value("${split.demo}") boolean demo) { this.store=store; this.auth=auth; this.demo=demo; }
    record Login(@NotBlank @Size(max=60) String slug,@NotBlank @Email @Size(max=160) String email,@NotBlank @Size(max=72) String password) {}
    record Demo(@NotBlank String slug, @Pattern(regexp="ADMIN|KITCHEN") String role) {}
    record Session(@NotNull UUID qrToken) {}
    record Transition(@NotBlank String status) {}
    record Payment(boolean success) {}
    @GetMapping("/health") public Map<String,Object> health() { store.db.queryForObject("select 1",Integer.class); return Map.of("status","ok","demo",demo,"name","S-plit"); }
    @PostMapping("/auth/login") public Auth.Staff login(@RequestBody @Valid Login l,HttpServletRequest req,HttpServletResponse res) { var staff=auth.login(l.slug(),l.email(),l.password(),res);auth.revokePrevious(req);return staff; }
    @PostMapping("/auth/demo") public Auth.Staff demo(@RequestBody @Valid Demo d,HttpServletResponse res) {
        if(!demo || !Set.of("lumbre","oliva").contains(d.slug())) throw ApiError.missing();
        return auth.login(d.slug(),"KITCHEN".equals(d.role())?"cocina@split.demo":"admin@split.demo","split-demo-2026",res);
    }
    @PostMapping("/auth/logout") public Map<String,Boolean> logout(HttpServletRequest req,HttpServletResponse res) { auth.logout(req,res); return Map.of("ok",true); }
    @GetMapping("/staff/data") public Map<String,Object> data(HttpServletRequest req) { return store.staffData(auth.require(req,true)); }
    @GetMapping("/staff/kitchen") public Map<String,Object> kitchen(HttpServletRequest req) { return store.kitchenData(auth.identity(req,false)); }
    @PostMapping("/staff/products") public Map<String,UUID> product(@RequestBody @Valid Store.Product p,HttpServletRequest req) { return Map.of("id",store.product(auth.require(req,true),null,p)); }
    @PutMapping("/staff/products/{id}") public Map<String,UUID> product(@PathVariable UUID id,@RequestBody @Valid Store.Product p,HttpServletRequest req) { return Map.of("id",store.product(auth.require(req,true),id,p)); }
    @PutMapping("/staff/theme") public Map<String,Boolean> theme(@RequestBody @Valid Store.Theme t,HttpServletRequest req) { store.theme(auth.require(req,true),t); return Map.of("ok",true); }
    @PostMapping("/staff/tables") public Map<String,UUID> table(@RequestBody @Valid Store.TableInput t,HttpServletRequest req) { return Map.of("id",store.table(auth.require(req,true),null,t)); }
    @PutMapping("/staff/tables/{id}") public Map<String,UUID> table(@PathVariable UUID id,@RequestBody @Valid Store.TableInput t,HttpServletRequest req) { return Map.of("id",store.table(auth.require(req,true),id,t)); }
    @PostMapping("/staff/orders/{id}/status") public Map<String,Object> status(@PathVariable UUID id,@RequestBody @Valid Transition t,HttpServletRequest req) { return store.transition(auth.identity(req,false),id,t.status()); }
    @PostMapping("/staff/orders/{id}/refund") public Map<String,Object> refund(@PathVariable UUID id,HttpServletRequest req) { return store.refund(auth.require(req,true),id); }
    @GetMapping("/public/{slug}/menu") public Map<String,Object> menu(@PathVariable String slug,@RequestParam(required=false) UUID table) { return store.menu(slug,table); }
    @PostMapping("/public/{slug}/session") public Map<String,Object> session(@PathVariable String slug,@RequestBody @Valid Session s) { return store.guestSession(slug,s.qrToken()); }
    @PostMapping("/public/{slug}/orders") public Map<String,Object> checkout(@PathVariable String slug,@RequestHeader("X-Guest-Token") String token,@RequestBody @Valid Store.Checkout input) { return store.checkout(slug,token,input); }
    @GetMapping("/public/{slug}/orders") public List<Map<String,Object>> orders(@PathVariable String slug,@RequestHeader("X-Guest-Token") String token) { return store.guestOrders(slug,token); }
    @PostMapping("/public/{slug}/orders/{id}/demo-payment") public Map<String,Object> pay(@PathVariable String slug,@PathVariable UUID id,@RequestHeader("X-Guest-Token") String token,@RequestBody @Valid Payment p) { return store.demoPay(slug,token,id,p.success()); }
}
