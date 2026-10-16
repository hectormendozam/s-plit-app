package com.split;

import java.net.URI;
import java.util.*;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Secrets come from a server-side secret store/environment, never a browser request. */
@Component
public class PaymentConfig {
    final boolean enabled, live;
    final String origin, stripeKey, stripeAccount, stripeWebhook, stripeConnectWebhook, mpToken, mpUser, mpWebhook;
    private final JsonNode restaurants;
    public PaymentConfig(Environment env) {
        enabled=Boolean.parseBoolean(env.getProperty("PAYMENTS_ENABLED","false"));live=Boolean.parseBoolean(env.getProperty("PAYMENTS_LIVE","false"));
        origin=env.getProperty("PUBLIC_ORIGIN","http://localhost:4200");
        stripeKey=env.getProperty("STRIPE_SECRET_KEY","");stripeAccount=env.getProperty("STRIPE_ACCOUNT_ID","");
        stripeWebhook=env.getProperty("STRIPE_WEBHOOK_SECRET","");stripeConnectWebhook=env.getProperty("STRIPE_CONNECT_WEBHOOK_SECRET","");
        mpToken=env.getProperty("MP_ACCESS_TOKEN","");mpUser=env.getProperty("MP_USER_ID","");mpWebhook=env.getProperty("MP_WEBHOOK_SECRET","");
        try {restaurants=JsonMapper.builder().build().readTree(env.getProperty("RESTAURANT_PAYMENT_ACCOUNTS","{}"));}
        catch(Exception e) {throw new IllegalStateException("RESTAURANT_PAYMENT_ACCOUNTS debe ser JSON válido; no imprimas su contenido.");}
        URI url=URI.create(origin);
        if(url.getHost()==null || url.getRawQuery()!=null || url.getRawFragment()!=null || url.getUserInfo()!=null || !(url.getPath().isEmpty())) throw new IllegalStateException("PUBLIC_ORIGIN debe contener solo esquema y dominio, sin barra final.");
        if(enabled && (!"https".equals(url.getScheme()) || !env.getProperty("split.cookie-secure","false").equals("true") || env.getProperty("split.demo","false").equals("true")))
            throw new IllegalStateException("Los pagos requieren HTTPS, COOKIE_SECURE=true y DEMO_MODE=false.");
        if(live && !env.getProperty("COMMERCE_LAUNCH_APPROVED","false").equals("true")) throw new IllegalStateException("Completa la lista de activación comercial antes de habilitar cargos reales.");
        if(enabled && !stripeKey.isBlank() && !stripeKey.startsWith(live?"sk_live_":"sk_test_")) throw new IllegalStateException("La clave de Stripe no corresponde al modo configurado.");
    }
    record Merchant(String account,String token,String secret,boolean connected) {}
    Merchant merchant(String provider,UUID tid,boolean diner) {
        if(!enabled) throw unavailable();
        JsonNode tenant=restaurants.path(tid.toString());
        if(provider.equals("stripe")) {
            String account=diner?tenant.path("stripeAccount").asText(""):stripeAccount;
            String secret=diner?stripeConnectWebhook:stripeWebhook;
            if(stripeKey.isBlank() || !account.matches("acct_[A-Za-z0-9]+") || secret.isBlank()) throw unavailable();
            if(diner && account.equals(stripeAccount)) throw unavailable();
            return new Merchant(account,stripeKey,secret,diner);
        }
        if(provider.equals("mercadopago")) {
            String token=diner?tenant.path("mercadoPagoToken").asText(""):mpToken;
            String account=diner?tenant.path("mercadoPagoUser").asText(""):mpUser;
            String secret=diner?tenant.path("mercadoPagoWebhookSecret").asText(""):mpWebhook;
            if(token.isBlank() || !account.matches("[0-9]+") || secret.isBlank()) throw unavailable();
            if(diner && account.equals(mpUser)) throw unavailable();
            return new Merchant(account,token,secret,diner);
        }
        throw ApiError.bad("Pasarela no admitida.");
    }
    List<String> available(UUID tid,boolean diner) {
        var result=new ArrayList<String>();
        for(String p:List.of("stripe","mercadopago")) try {merchant(p,tid,diner);result.add(p);} catch(org.springframework.web.server.ResponseStatusException ignored) {}
        return result;
    }
    static org.springframework.web.server.ResponseStatusException unavailable() {return new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE,"Los pagos todavía no están habilitados. No se ha realizado ningún cargo.");}
}
