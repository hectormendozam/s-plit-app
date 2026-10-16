package com.split;

import java.net.*;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Component
public class PaymentGateway {
    private final HttpClient client=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(8)).followRedirects(HttpClient.Redirect.NEVER).build();
    private final JsonMapper json=JsonMapper.builder().build();
    JsonNode stripe(String path,Map<String,String> form,PaymentConfig.Merchant m,String key) {
        if(!path.matches("/(account|checkout/sessions(?:/cs_[A-Za-z0-9_]+)?)")) throw new IllegalArgumentException("Invalid Stripe resource");
        var r=HttpRequest.newBuilder(URI.create("https://api.stripe.com/v1"+path)).header("Authorization","Bearer "+m.token()).header("Stripe-Version","2025-06-30.basil");
        if(m.connected()) r.header("Stripe-Account",m.account());
        if(form!=null) {r.header("Content-Type","application/x-www-form-urlencoded");r.header("Idempotency-Key",key);r.POST(HttpRequest.BodyPublishers.ofString(form.entrySet().stream().map(e->encode(e.getKey())+"="+encode(e.getValue())).collect(java.util.stream.Collectors.joining("&"))));}
        return send(r);
    }
    JsonNode mercado(String path,Object body,PaymentConfig.Merchant m,String key) {
        if(!path.matches("/(users/me|checkout/preferences|v1/payments/[0-9]+)")) throw new IllegalArgumentException("Invalid Mercado Pago resource");
        var r=HttpRequest.newBuilder(URI.create("https://api.mercadopago.com"+path)).header("Authorization","Bearer "+m.token());
        if(body!=null) {r.header("Content-Type","application/json");r.header("X-Idempotency-Key",key);r.POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));}
        return send(r);
    }
    private JsonNode send(HttpRequest.Builder builder) {
        try {
            var response=client.send(builder.timeout(Duration.ofSeconds(15)).build(),HttpResponse.BodyHandlers.ofInputStream());
            try(var body=response.body()) {
                byte[] bytes=body.readNBytes(1_048_577);
                if(response.statusCode()<200 || response.statusCode()>=300 || bytes.length>1_048_576) throw PaymentConfig.unavailable();
                return json.readTree(bytes);
            }
        } catch(InterruptedException e) {Thread.currentThread().interrupt();throw PaymentConfig.unavailable();}
        catch(Exception e) {throw PaymentConfig.unavailable();}
    }
    static String encode(String value) {return URLEncoder.encode(value,StandardCharsets.UTF_8);}
    static String safeCheckout(String value,String provider) {
        URI url;
        try {url=URI.create(value);} catch(Exception e) {throw PaymentConfig.unavailable();}
        Set<String> hosts=provider.equals("stripe")?Set.of("checkout.stripe.com"):Set.of("www.mercadopago.com.mx","www.mercadopago.com","sandbox.mercadopago.com.mx","sandbox.mercadopago.com");
        if(!"https".equals(url.getScheme()) || !hosts.contains(url.getHost()) || url.getUserInfo()!=null || url.getPort()!=-1) throw PaymentConfig.unavailable();
        return value;
    }
}
