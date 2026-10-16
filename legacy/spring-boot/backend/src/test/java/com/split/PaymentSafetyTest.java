package com.split;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.mock.web.*;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.HexFormat;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import static org.junit.jupiter.api.Assertions.*;

class PaymentSafetyTest {
    static String hmac(String value,String secret) throws Exception {var mac=Mac.getInstance("HmacSHA256");mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8),"HmacSHA256"));return HexFormat.of().formatHex(mac.doFinal(value.getBytes(StandardCharsets.UTF_8)));}
    @Test void stripeRequiresExactRawBodyFreshTimestampAndCorrectSecret() throws Exception {
        String now=""+Instant.now().getEpochSecond(),body="{\"id\":\"evt_1\"}";String sig="t="+now+",v1="+hmac(now+"."+body,"secret");
        assertDoesNotThrow(()->WebhookSignatures.stripe(sig,body.getBytes(StandardCharsets.UTF_8),"secret"));
        assertThrows(Exception.class,()->WebhookSignatures.stripe(sig,(body+" ").getBytes(StandardCharsets.UTF_8),"secret"));
        assertThrows(Exception.class,()->WebhookSignatures.stripe(sig,body.getBytes(StandardCharsets.UTF_8),"wrong"));
        String old=""+(Instant.now().getEpochSecond()-3600);
        assertThrows(Exception.class,()->WebhookSignatures.stripe("t="+old+",v1="+hmac(old+"."+body,"secret"),body.getBytes(StandardCharsets.UTF_8),"secret"));
        assertThrows(Exception.class,()->WebhookSignatures.stripe(sig+",t="+now,body.getBytes(StandardCharsets.UTF_8),"secret"));
    }
    @Test void mercadoBindsRequestAndResourceNotJustPayload() throws Exception {
        String ts=""+Instant.now().toEpochMilli();String sig="ts="+ts+",v1="+hmac("id:123;request-id:req_123;ts:"+ts+";","mpsecret");
        assertDoesNotThrow(()->WebhookSignatures.mercado(sig,"req_123","123","mpsecret"));
        assertThrows(Exception.class,()->WebhookSignatures.mercado(sig,"req_124","123","mpsecret"));
        assertThrows(Exception.class,()->WebhookSignatures.mercado(sig,"req_123","124","mpsecret"));
        assertThrows(Exception.class,()->WebhookSignatures.mercado(sig,"req_123","../users/me","mpsecret"));
    }
    @Test void checkoutRedirectAllowlistRejectsOpenRedirectAndSchemeConfusion() {
        assertEquals("https://checkout.stripe.com/c/pay/cs_test",PaymentGateway.safeCheckout("https://checkout.stripe.com/c/pay/cs_test","stripe"));
        for(String url:new String[]{"javascript:alert(1)","https://checkout.stripe.com.evil.test/x","https://checkout.stripe.com@evil.test/","https://checkout.stripe.com:444/","http://checkout.stripe.com/"})assertThrows(Exception.class,()->PaymentGateway.safeCheckout(url,"stripe"));
    }
    @Test void paymentsDefaultOffAndUnsafeConfigurationFailsClosed() {
        var config=new PaymentConfig(new MockEnvironment());assertTrue(config.available(java.util.UUID.randomUUID(),false).isEmpty());
        assertThrows(Exception.class,()->new PaymentConfig(new MockEnvironment().withProperty("PAYMENTS_ENABLED","true")));
        assertThrows(Exception.class,()->new PaymentConfig(new MockEnvironment().withProperty("PAYMENTS_LIVE","true")));
        assertThrows(Exception.class,()->new PaymentConfig(new MockEnvironment().withProperty("PUBLIC_ORIGIN","https://example.test/path")));
    }
    @Test void crossSiteRequestsAreBlockedAndWebhookExceptionIsExact() throws Exception {
        var filter=new WebSafety(new MockEnvironment().withProperty("ALLOWED_ORIGINS","https://split.example"));
        for(String origin:new String[]{"http://split.example","https://evil.example","null","https://split.example.evil.test"}) {
            var req=new MockHttpServletRequest("POST","/api/auth/login");req.addHeader("Origin",origin);var res=new MockHttpServletResponse();filter.doFilter(req,res,new MockFilterChain());assertEquals(403,res.getStatus());
        }
        var req=new MockHttpServletRequest("POST","/api/webhooks/stripe/fake");var res=new MockHttpServletResponse();filter.doFilter(req,res,new MockFilterChain());assertEquals(403,res.getStatus());
        req=new MockHttpServletRequest("POST","/api/webhooks/stripe");res=new MockHttpServletResponse();var chain=new MockFilterChain();filter.doFilter(req,res,chain);assertNotNull(chain.getRequest());
    }
    @Test void bodyLimitIncludesChunkedRequestsAndThrottleHasExpiry() throws Exception {
        var filter=new WebSafety(new MockEnvironment());var req=new MockHttpServletRequest("POST","/api/auth/register");req.addHeader("Origin","http://localhost:4200");req.setContentType("application/json");req.setContent(new byte[65537]);var res=new MockHttpServletResponse();filter.doFilter(req,res,new MockFilterChain());assertEquals(413,res.getStatus());
        assertTrue(filter.allow("test",2,1000));assertTrue(filter.allow("test",2,1001));assertFalse(filter.allow("test",2,1002));assertTrue(filter.allow("test",2,62000));
    }
}
