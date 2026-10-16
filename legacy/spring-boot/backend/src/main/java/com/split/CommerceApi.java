package com.split;

import java.util.*;
import jakarta.servlet.http.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
public class CommerceApi {
    private final Auth auth;private final Billing billing;private final Payments payments;private final Store store;
    public CommerceApi(Auth auth,Billing billing,Payments payments,Store store){this.auth=auth;this.billing=billing;this.payments=payments;this.store=store;}
    record Provider(@NotNull @Pattern(regexp="stripe|mercadopago") String provider) {}
    @PostMapping("/auth/register") public Map<String,Object> register(@RequestBody @Valid Billing.Signup signup,HttpServletRequest req,HttpServletResponse res) {
        UUID tenant=billing.register(signup);auth.logout(req,res);auth.login(signup.slug(),signup.email(),signup.password(),res);return Map.of("tenantId",tenant,"requiresPayment",true);
    }
    @GetMapping("/account") public Map<String,Object> account(HttpServletRequest req) {
        var s=auth.identity(req,false);var result=billing.account(s);
        result.put("providers",s.role().equals("ADMIN")?payments.config.available(s.tenantId(),false):List.of());
        result.put("dinerProviders",s.role().equals("ADMIN")?payments.config.available(s.tenantId(),true):List.of());return result;
    }
    @PostMapping("/account/checkout") public Map<String,Object> bill(@RequestBody @Valid Provider p,HttpServletRequest req) {
        var s=auth.identity(req,true);return payments.open(s.tenantId(),payments.checkout(s.tenantId(),p.provider(),null,null));
    }
    @GetMapping("/public/{slug}/payment-methods") public Map<String,Object> methods(@PathVariable String slug) {
        UUID tid=store.tenant(slug);return Map.of("providers",billing.active(tid)?payments.config.available(tid,true):List.of(),"demo",billing.isDemo(tid));
    }
    @PostMapping("/public/{slug}/orders/{id}/checkout") public Map<String,Object> diner(@PathVariable String slug,@PathVariable UUID id,@RequestHeader("X-Guest-Token") String token,@RequestBody @Valid Provider p) {
        UUID tid=store.tenant(slug);store.tenantDb.in(tid,()->store.guest(token));return payments.open(tid,payments.checkout(tid,p.provider(),id,token));
    }
    @PostMapping("/webhooks/stripe") public Map<String,Boolean> stripe(@RequestBody byte[] body,@RequestHeader("Stripe-Signature") String signature) {
        payments.stripeWebhook(body,signature);return Map.of("received",true);
    }
    @PostMapping("/webhooks/mercadopago") public Map<String,Boolean> mercado(@RequestParam UUID attempt,@RequestParam("data.id") String dataId,@RequestHeader("x-request-id") String requestId,@RequestHeader("x-signature") String signature) {
        payments.mercadoWebhook(attempt,dataId,requestId,signature);return Map.of("received",true);
    }
}
