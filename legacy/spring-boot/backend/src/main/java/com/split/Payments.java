package com.split;

import java.math.BigDecimal;
import java.util.*;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Service
public class Payments {
    private final Store store; private final Billing billing; final PaymentConfig config; private final PaymentGateway gateway;
    private final JsonMapper json=JsonMapper.builder().build();
    private static final org.slf4j.Logger log=org.slf4j.LoggerFactory.getLogger(Payments.class);
    public Payments(Store store,Billing billing,PaymentConfig config,PaymentGateway gateway) {this.store=store;this.billing=billing;this.config=config;this.gateway=gateway;}
    public Map<String,Object> checkout(UUID tid,String provider,UUID orderId,String guestToken) {
        var merchant=config.merchant(provider,tid,orderId!=null);
        if(billing.isDemo(tid)) throw ApiError.bad("Usa los pagos simulados en los restaurantes de demostración.");
        return store.tenantDb.in(tid,()->{
            int amount;String purpose;String returnPath;
            if(orderId!=null) {
                billing.requireActive(tid);var guest=store.guest(guestToken);
                var orders=store.db.queryForList("select o.*,t.qr_token from orders o join dining_tables t on t.id=o.table_id where o.id=? and o.guest_id=? for update of o",orderId,guest.get("id"));
                if(orders.isEmpty())throw ApiError.missing();var order=orders.getFirst();
                if(!order.get("status").equals("PAYMENT_PENDING"))throw ApiError.bad("El pedido ya no está pendiente de pago.");
                amount=(Integer)order.get("total");purpose="DINER";returnPath="/menu/"+store.restaurant(tid).get("slug")+"?mesa="+order.get("qr_token")+"&pago=regreso";
            } else {
                var accounts=store.db.queryForList("select *, paid_until>now()+interval '7 days' as too_early from billing_accounts where tenant_id=? for update",tid);
                if(accounts.isEmpty())throw ApiError.missing();var account=accounts.getFirst();
                if(Boolean.TRUE.equals(account.get("too_early")))throw ApiError.bad("Podrás renovar durante los últimos siete días de tu periodo.");
                purpose=account.get("activated_at")==null?"SAAS_SETUP":"SAAS_RENEWAL";amount=purpose.equals("SAAS_SETUP")?Billing.SETUP:Billing.MONTHLY;returnPath="/cuenta?pago=regreso";
            }
            var existing=orderId==null?store.db.queryForList("select * from payment_attempts where tenant_id=? and purpose<>'DINER' and status='OPEN'",tid):store.db.queryForList("select * from payment_attempts where tenant_id=? and order_id=?",tid,orderId);
            UUID id;
            if(!existing.isEmpty()) {
                var old=existing.getFirst();id=(UUID)old.get("id");
                if(!old.get("provider").equals(provider))throw ApiError.bad("Ya existe un checkout con otra pasarela. Completa ese intento para evitar un doble cobro.");
                if(!old.get("merchant").equals(merchant.account())||!old.get("status").equals("OPEN"))throw ApiError.bad("Este pago requiere revisión antes de reintentarlo.");
                if(old.get("checkout_url")!=null)return Map.of("url",PaymentGateway.safeCheckout((String)old.get("checkout_url"),provider),"attemptId",id);
            } else {
                id=UUID.randomUUID();store.db.update("insert into payment_routes values (?,?,?)",id,tid,provider);
                store.db.update("insert into payment_attempts(id,tenant_id,order_id,purpose,amount,provider,merchant) values (?,?,?,?,?,?,?)",id,tid,orderId,purpose,amount,provider,merchant.account());
            }
            // Persist the stable attempt before contacting a provider, including when the network outcome is ambiguous.
            return Map.of("attemptId",id,"pendingCreation",true,"returnPath",returnPath);
        });
    }
    public Map<String,Object> open(UUID tid,Map<String,Object> draft) {
        if(draft.containsKey("url"))return draft;
        UUID id=(UUID)draft.get("attemptId");String returnUrl=config.origin+draft.get("returnPath");
        // Commit the Mercado Pago claim before network I/O. An ambiguous response requires reconciliation, never blind recreation.
        store.tenantDb.in(tid,()->{
            var p=locked(id);
            if(p.get("provider").equals("mercadopago")&&p.get("checkout_url")==null) {
                if(!p.get("status").equals("OPEN"))throw ApiError.bad("El intento de pago requiere conciliación antes de reintentarlo.");
                store.db.update("update payment_attempts set status='REVIEW' where id=?",id);
            }
            if(p.get("provider").equals("stripe")&&((java.sql.Timestamp)p.get("created_at")).toInstant().isBefore(java.time.Instant.now().minusSeconds(23*3600)))throw ApiError.bad("El checkout venció. Solicita conciliación para iniciar otro intento.");
            return null;
        });
        return store.tenantDb.in(tid,()->{
            var p=store.db.queryForList("select * from payment_attempts where id=? for update",id).getFirst();String provider=(String)p.get("provider");
            if(p.get("checkout_url")!=null)return Map.of("url",p.get("checkout_url"),"attemptId",id);
            var m=config.merchant(provider,tid,p.get("purpose").equals("DINER"));
            if(!p.get("merchant").equals(m.account()))throw ApiError.forbidden();
            int amount=(Integer)p.get("amount");String title=switch((String)p.get("purpose")){case "DINER"->"Pedido en "+store.restaurant(tid).get("name");case "SAAS_SETUP"->"S-plit · Implementación y primer mes";default->"S-plit · Renovación mensual";};
            JsonNode session;String url;
            if(provider.equals("stripe")) {
                var account=gateway.stripe("/account",null,m,null);
                if(!account.path("id").asText().equals(m.account()) || !account.path("charges_enabled").asBoolean())throw PaymentConfig.unavailable();
                var form=new LinkedHashMap<String,String>();form.put("mode","payment");form.put("payment_method_types[0]","card");form.put("client_reference_id",id.toString());form.put("metadata[attempt_id]",id.toString());
                form.put("payment_intent_data[metadata][attempt_id]",id.toString());form.put("success_url",returnUrl);form.put("cancel_url",returnUrl);
                form.put("line_items[0][quantity]","1");form.put("line_items[0][price_data][currency]","mxn");form.put("line_items[0][price_data][unit_amount]",Integer.toString(amount));form.put("line_items[0][price_data][product_data][name]",title);
                session=gateway.stripe("/checkout/sessions",form,m,"split-"+id);url=session.path("url").asText();
            } else {
                var user=gateway.mercado("/users/me",null,m,null);if(!user.path("id").asText().equals(m.account())||!user.path("site_id").asText().equals("MLM"))throw PaymentConfig.unavailable();
                var preference=new LinkedHashMap<String,Object>();preference.put("items",List.of(Map.of("id",id.toString(),"title",title,"quantity",1,"currency_id","MXN","unit_price",BigDecimal.valueOf(amount,2))));
                preference.put("external_reference",id.toString());preference.put("back_urls",Map.of("success",returnUrl,"pending",returnUrl,"failure",returnUrl));preference.put("auto_return","approved");
                preference.put("notification_url",config.origin+"/api/webhooks/mercadopago?attempt="+id);preference.put("binary_mode",true);
                preference.put("payment_methods",Map.of("excluded_payment_types",List.of(Map.of("id","ticket"),Map.of("id","atm")),"installments",1));
                session=gateway.mercado("/checkout/preferences",preference,m,"split-"+id);
                if(!session.path("collector_id").asText().equals(m.account()))throw PaymentConfig.unavailable();
                url=session.path(config.live?"init_point":"sandbox_init_point").asText();
            }
            url=PaymentGateway.safeCheckout(url,provider);String providerId=session.path("id").asText();if(providerId.isBlank()||providerId.length()>200)throw PaymentConfig.unavailable();
            store.db.update("update payment_attempts set provider_id=?,checkout_url=?,status='OPEN' where id=?",providerId,url,id);
            return Map.of("url",url,"attemptId",id);
        });
    }
    public void stripeWebhook(byte[] body,String signature) {
        if(!config.enabled)throw ApiError.missing();
        JsonNode event=json.readTree(body);boolean connected=!event.path("account").asText().isBlank();
        WebhookSignatures.stripe(signature,body,connected?config.stripeConnectWebhook:config.stripeWebhook);
        if(!Set.of("checkout.session.completed","checkout.session.async_payment_succeeded").contains(event.path("type").asText()))return;
        if(!event.path("livemode").isBoolean()||event.path("livemode").asBoolean()!=config.live)throw ApiError.forbidden();
        JsonNode session=event.path("data").path("object");UUID id=parseId(session.path("client_reference_id").asText());
        UUID tid=route(id,"stripe");
        store.tenantDb.in(tid,()->{
            var p=locked(id);var m=config.merchant("stripe",tid,p.get("purpose").equals("DINER"));
            if(connected!=m.connected() || connected&&!event.path("account").asText().equals(m.account()))throw ApiError.forbidden();
            var verified=gateway.stripe("/checkout/sessions/"+session.path("id").asText(),null,m,null);
            if(!verified.path("id").asText().equals(p.get("provider_id")) || !verified.path("client_reference_id").asText().equals(id.toString()) || !verified.path("metadata").path("attempt_id").asText().equals(id.toString()) || verified.path("livemode").asBoolean()!=config.live)throw ApiError.forbidden();
            if(!verified.path("livemode").isBoolean()||!verified.path("amount_total").isIntegralNumber())throw ApiError.forbidden();
            if(!verified.path("payment_status").asText().equals("paid"))return null;
            confirm(tid,p,verified.path("amount_total").asLong(-1),verified.path("currency").asText().toUpperCase(Locale.ROOT),verified.path("payment_intent").asText(),event.path("id").asText(),m.account());return null;
        });
    }
    public void mercadoWebhook(UUID id,String dataId,String requestId,String signature) {
        if(!config.enabled)throw ApiError.missing();UUID tid=route(id,"mercadopago");
        store.tenantDb.in(tid,()->{
            var p=locked(id);var m=config.merchant("mercadopago",tid,p.get("purpose").equals("DINER"));
            WebhookSignatures.mercado(signature,requestId,dataId,m.secret());
            var payment=gateway.mercado("/v1/payments/"+dataId,null,m,null);
            if(!payment.path("id").asText().equals(dataId)||!payment.path("external_reference").asText().equals(id.toString())||payment.path("live_mode").asBoolean()!=config.live)throw ApiError.forbidden();
            if(!payment.path("live_mode").isBoolean())throw ApiError.forbidden();
            if(!payment.path("status").asText().equals("approved"))return null;
            long cents;
            try {cents=new BigDecimal(payment.path("transaction_amount").asText()).movePointRight(2).longValueExact();} catch(ArithmeticException|NumberFormatException e){throw ApiError.forbidden();}
            if(payment.path("transaction_amount_refunded").asDouble(0)>0)throw ApiError.forbidden();
            confirm(tid,p,cents,payment.path("currency_id").asText(),dataId,"payment:"+dataId+":approved",payment.path("collector_id").asText());return null;
        });
    }
    private UUID route(UUID id,String provider) {var rows=store.db.queryForList("select tenant_id from payment_routes where id=? and provider=?",id,provider);if(rows.isEmpty())throw ApiError.missing();return (UUID)rows.getFirst().get("tenant_id");}
    private Map<String,Object> locked(UUID id) {return store.db.queryForList("select * from payment_attempts where id=? for update",id).getFirst();}
    static UUID parseId(String id) {try{return UUID.fromString(id);}catch(Exception e){throw ApiError.bad("Referencia de pago inválida.");}}
    private void confirm(UUID tid,Map<String,Object> p,long amount,String currency,String transaction,String event,String merchant) {
        if(transaction.isBlank()||transaction.length()>200||event.isBlank()||event.length()>200)throw ApiError.forbidden();
        if(amount!=(Integer)p.get("amount") || !currency.equals("MXN") || !merchant.equals(p.get("merchant"))) {log.warn("Payment verification mismatch attempt={}",p.get("id"));throw ApiError.forbidden();}
        if(p.get("status").equals("PAID")) {
            if(!transaction.equals(p.get("transaction_id")))log.error("Additional transaction requires reconciliation attempt={}",p.get("id"));return;
        }
        if(!p.get("status").equals("OPEN"))throw ApiError.forbidden();
        if(store.db.update("insert into payment_events(tenant_id,provider,event_id) values (?,?,?) on conflict do nothing",tid,p.get("provider"),event)==0)return;
        if(p.get("purpose").equals("DINER")) {
            var order=store.db.queryForList("select status,payment_status from orders where id=? for update",p.get("order_id")).getFirst();
            if(!order.get("status").equals("PAYMENT_PENDING") || order.get("payment_status").equals("PAID"))throw ApiError.bad("El pedido requiere conciliación.");
            store.db.update("update orders set payment_status='PAID',status='SENT_TO_BAR',updated_at=now() where id=?",p.get("order_id"));
            store.event(tid,(UUID)p.get("order_id"),"PROVIDER_PAYMENT_CONFIRMED");store.event(tid,(UUID)p.get("order_id"),"SENT_TO_BAR");
        } else {
            store.db.queryForObject("select tenant_id from billing_accounts where tenant_id=? for update",UUID.class,tid);
            store.db.update("update billing_accounts set activated_at=coalesce(activated_at,now()),paid_until=greatest(coalesce(paid_until,now()),now())+interval '1 month' where tenant_id=?",tid);
        }
        store.db.update("update payment_attempts set status='PAID',transaction_id=?,paid_at=now() where id=?",transaction,p.get("id"));
        log.info("Payment verified attempt={} purpose={}",p.get("id"),p.get("purpose"));
    }
}
