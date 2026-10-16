package com.split;

import java.util.*;
import java.sql.*;
import java.time.*;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Opt-in integration suite: real PostgreSQL/RLS and transactions; provider boundary mocked, never a real charge. */
@EnabledIfEnvironmentVariable(named="SPLIT_PAYMENT_INTEGRATION",matches="true")
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.NONE)
class PaymentFlowIntegrationTest {
    static final UUID TENANT=UUID.randomUUID();static final String SLUG="test-pay-"+TENANT.toString().substring(0,8);
    static final String ORIGIN="https://split.example",SECRET="whsec_test_fixture",CONNECTED_SECRET="whsec_connected_fixture",MP_SECRET="mp_fixture";
    @DynamicPropertySource static void properties(DynamicPropertyRegistry p){
        p.add("split.demo",()->"false");p.add("split.cookie-secure",()->"true");p.add("PUBLIC_ORIGIN",()->ORIGIN);p.add("PAYMENTS_ENABLED",()->"true");p.add("PAYMENTS_LIVE",()->"false");
        p.add("STRIPE_SECRET_KEY",()->"sk_test_fixture");p.add("STRIPE_ACCOUNT_ID",()->"acct_platform");p.add("STRIPE_WEBHOOK_SECRET",()->SECRET);p.add("STRIPE_CONNECT_WEBHOOK_SECRET",()->CONNECTED_SECRET);
        p.add("MP_ACCESS_TOKEN",()->"TEST-fixture");p.add("MP_USER_ID",()->"100");p.add("MP_WEBHOOK_SECRET",()->MP_SECRET);
        p.add("RESTAURANT_PAYMENT_ACCOUNTS",()->"{\""+TENANT+"\":{\"stripeAccount\":\"acct_restaurant\",\"mercadoPagoToken\":\"TEST-restaurant\",\"mercadoPagoUser\":\"200\",\"mercadoPagoWebhookSecret\":\""+MP_SECRET+"\"}}");
    }
    @Autowired Store store;@Autowired Billing billing;@Autowired Payments payments;@MockitoBean PaymentGateway gateway;
    final JsonMapper json=JsonMapper.builder().build();final List<UUID> fixtures=new ArrayList<>();final Map<String,JsonNode> stripeSessions=new HashMap<>();JsonNode mercadoPayment;
    JsonNode tree(Object value){return json.valueToTree(value);}
    @AfterEach void cleanup() throws Exception {
        // Only UUIDs created by this test are removed, after a matching test slug check, using the local test owner.
        try(var c=DriverManager.getConnection("jdbc:postgresql://127.0.0.1:54329/split","split_owner","split_owner_local_only")) {
            for(UUID tid:fixtures) {
                try(var s=c.prepareStatement("select slug from restaurants where id=?")){s.setObject(1,tid);try(var r=s.executeQuery()){if(!r.next()||!r.getString(1).startsWith("test-pay-"))throw new IllegalStateException("Unexpected fixture");}}
                for(String table:List.of("payment_events","payment_attempts","payment_routes","billing_accounts","order_events","order_items","orders","guest_sessions","dining_tables","products"))try(var s=c.prepareStatement("delete from "+table+" where tenant_id=?")){s.setObject(1,tid);s.executeUpdate();}
                try(var s=c.prepareStatement("delete from staff_sessions where staff_id in (select id from staff_accounts where tenant_id=?)")){s.setObject(1,tid);s.executeUpdate();}
                for(String table:List.of("staff_accounts","restaurants"))try(var s=c.prepareStatement("delete from "+table+" where "+(table.equals("restaurants")?"id":"tenant_id")+"=?")){s.setObject(1,tid);s.executeUpdate();}
            }
        }
    }
    @Test void verifiedPaymentsActivateExactlyOnceAndCannotCrossTenantMerchantOrPurpose() throws Exception {
        fixtures.add(TENANT);
        store.tenantDb.in(TENANT,()->{store.db.update("insert into restaurants(id,slug,name,tagline) values (?,?,?,'Test')",TENANT,SLUG,"Test payments");store.db.update("insert into billing_accounts(tenant_id,terms_version) values (?,?)",TENANT,Billing.TERMS);return null;});
        when(gateway.stripe(anyString(),nullable(Map.class),any(),nullable(String.class))).thenAnswer(inv->{
            String path=inv.getArgument(0);PaymentConfig.Merchant m=inv.getArgument(2);
            if(path.equals("/account"))return tree(Map.of("id",m.account(),"charges_enabled",true));
            if(path.equals("/checkout/sessions")){
                Map<String,String> f=inv.getArgument(1);String id=f.get("client_reference_id"),sid="cs_test_"+id.replace("-","");
                assertEquals("split-"+id,inv.getArgument(3));assertEquals("mxn",f.get("line_items[0][price_data][currency]"));
                var session=tree(Map.of("id",sid,"client_reference_id",id,"metadata",Map.of("attempt_id",id),"amount_total",Integer.parseInt(f.get("line_items[0][price_data][unit_amount]")),"currency","mxn","payment_status","paid","payment_intent","pi_"+sid,"livemode",false,"url","https://checkout.stripe.com/c/pay/"+sid));stripeSessions.put(sid,session);return session;
            }
            return stripeSessions.get(path.substring(path.lastIndexOf('/')+1));
        });
        when(gateway.mercado(anyString(),nullable(Object.class),any(),nullable(String.class))).thenAnswer(inv->{
            String path=inv.getArgument(0);PaymentConfig.Merchant m=inv.getArgument(2);
            if(path.equals("/users/me"))return tree(Map.of("id",m.account(),"site_id","MLM"));
            if(path.equals("/checkout/preferences"))return tree(Map.of("id","pref_123","collector_id",m.account(),"sandbox_init_point","https://sandbox.mercadopago.com.mx/checkout/pay?pref_id=pref_123"));
            return mercadoPayment;
        });
        assertFalse(billing.active(TENANT));assertThrows(Exception.class,()->billing.requireActive(TENANT));
        var initial=payments.open(TENANT,payments.checkout(TENANT,"stripe",null,null));UUID first=(UUID)initial.get("attemptId");
        var p=attempt(first);assertEquals(Billing.SETUP,p.get("amount"));assertEquals("acct_platform",p.get("merchant"));
        assertEquals(initial,payments.open(TENANT,payments.checkout(TENANT,"stripe",null,null)));
        assertThrows(Exception.class,()->payments.checkout(TENANT,"mercadopago",null,null));
        String sid=(String)p.get("provider_id");JsonNode session=stripeSessions.get(sid);String event=stripeEvent(session,false,"evt_initial");
        assertThrows(Exception.class,()->payments.stripeWebhook(event.getBytes(StandardCharsets.UTF_8),"t=1,v1=fake"));assertFalse(billing.active(TENANT));
        var wrong=session.deepCopy();((tools.jackson.databind.node.ObjectNode)wrong).put("amount_total",150000);stripeSessions.put(sid,wrong);
        assertThrows(Exception.class,()->stripe(event,SECRET));assertFalse(billing.active(TENANT));stripeSessions.put(sid,session);
        var wrongCurrency=session.deepCopy();((tools.jackson.databind.node.ObjectNode)wrongCurrency).put("currency","usd");stripeSessions.put(sid,wrongCurrency);
        assertThrows(Exception.class,()->stripe(event,SECRET));stripeSessions.put(sid,session);
        stripe(event,SECRET);assertTrue(billing.active(TENANT));Object until=paidUntil();stripe(event,SECRET);assertEquals(until,paidUntil());
        assertThrows(Exception.class,()->payments.checkout(TENANT,"stripe",null,null));
        // Renew only when due, with the monthly amount and a single extension even if delivered twice.
        store.tenantDb.in(TENANT,()->{store.db.update("update billing_accounts set paid_until=now()+interval '2 days' where tenant_id=?",TENANT);return null;});
        var renewal=payments.open(TENANT,payments.checkout(TENANT,"mercadopago",null,null));UUID renewId=(UUID)renewal.get("attemptId");assertEquals(Billing.MONTHLY,attempt(renewId).get("amount"));
        mercadoPayment=tree(Map.of("id","123","external_reference",renewId.toString(),"live_mode",false,"status","approved","transaction_amount",1500,"currency_id","MXN","collector_id","200"));
        assertThrows(Exception.class,()->mercado(renewId));
        ((tools.jackson.databind.node.ObjectNode)mercadoPayment).put("collector_id","100");mercado(renewId);until=paidUntil();mercado(renewId);assertEquals(until,paidUntil());
        // Comensal money is charged on the connected restaurant, never the platform.
        UUID product=UUID.randomUUID(),table=UUID.randomUUID(),qr=UUID.randomUUID();
        store.tenantDb.in(TENANT,()->{store.db.update("insert into products values (?,?,?,'Test','Test',18500,'tacos',true,false)",product,TENANT,"Test item");store.db.update("insert into dining_tables values (?,?,1,2,?,true)",table,TENANT,qr);return null;});
        String token=(String)store.guestSession(SLUG,qr).get("token");var order=store.checkout(SLUG,token,new Store.Checkout("Fixture","",List.of(new Store.Line(product,1)),0,UUID.randomUUID()));UUID orderId=(UUID)order.get("id");
        String other=(String)store.guestSession(SLUG,qr).get("token");assertThrows(Exception.class,()->payments.checkout(TENANT,"stripe",orderId,other));
        var diner=payments.open(TENANT,payments.checkout(TENANT,"stripe",orderId,token));var dinerAttempt=attempt((UUID)diner.get("attemptId"));assertEquals("acct_restaurant",dinerAttempt.get("merchant"));assertEquals(18500,dinerAttempt.get("amount"));
        String dinerEvent=stripeEvent(stripeSessions.get((String)dinerAttempt.get("provider_id")),true,"evt_diner");
        assertThrows(Exception.class,()->stripe(dinerEvent,SECRET));
        assertEquals("PAYMENT_PENDING",store.guestOrders(SLUG,token).getFirst().get("status"));
        stripe(dinerEvent,CONNECTED_SECRET);stripe(dinerEvent,CONNECTED_SECRET);
        assertEquals("SENT_TO_BAR",store.guestOrders(SLUG,token).getFirst().get("status"));assertEquals(until,paidUntil());
        verify(gateway,times(2)).stripe(eq("/checkout/sessions"),anyMap(),any(),anyString());
        // New registrations cannot grant themselves a period or choose the amount.
        UUID pending=billing.register(new Billing.Signup("Pending test","test-pay-"+UUID.randomUUID().toString().substring(0,8),"fixture@example.invalid","Only-a-local-fixture-2026",true));fixtures.add(pending);assertFalse(billing.active(pending));
        assertThrows(Exception.class,()->store.tenantDb.in(pending,()->store.order(orderId)));
    }
    Map<String,Object> attempt(UUID id){return store.tenantDb.in(TENANT,()->store.db.queryForList("select * from payment_attempts where id=?",id).getFirst());}
    Object paidUntil(){return store.tenantDb.in(TENANT,()->store.db.queryForList("select paid_until from billing_accounts where tenant_id=?",TENANT).getFirst().get("paid_until"));}
    String stripeEvent(JsonNode session,boolean connected,String id){var map=new LinkedHashMap<String,Object>();map.put("id",id);map.put("type","checkout.session.completed");map.put("livemode",false);if(connected)map.put("account","acct_restaurant");map.put("data",Map.of("object",session));return json.writeValueAsString(map);}
    void stripe(String event,String secret)throws Exception {String ts=""+Instant.now().getEpochSecond();payments.stripeWebhook(event.getBytes(StandardCharsets.UTF_8),"t="+ts+",v1="+PaymentSafetyTest.hmac(ts+"."+event,secret));}
    void mercado(UUID id)throws Exception {String ts=""+Instant.now().toEpochMilli();payments.mercadoWebhook(id,"123","req_test","ts="+ts+",v1="+PaymentSafetyTest.hmac("id:123;request-id:req_test;ts:"+ts+";",MP_SECRET));}
}
