package com.split;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

final class WebhookSignatures {
    static void stripe(String header,byte[] body,String secret) {
        var parts=parse(header);String time=first(parts,"t");fresh(time,false);
        byte[] prefix=(time+".").getBytes(StandardCharsets.UTF_8);byte[] message=Arrays.copyOf(prefix,prefix.length+body.length);System.arraycopy(body,0,message,prefix.length,body.length);
        check(parts.getOrDefault("v1",List.of()),message,secret);
    }
    static void mercado(String header,String requestId,String dataId,String secret) {
        if(requestId==null || !requestId.matches("[A-Za-z0-9_-]{1,200}") || dataId==null || !dataId.matches("[0-9]{1,40}")) throw ApiError.forbidden();
        var parts=parse(header);String time=first(parts,"ts");fresh(time,true);
        check(parts.getOrDefault("v1",List.of()),("id:"+dataId+";request-id:"+requestId+";ts:"+time+";").getBytes(StandardCharsets.UTF_8),secret);
    }
    private static Map<String,List<String>> parse(String header) {
        if(header==null || header.length()>2000) throw ApiError.forbidden();var result=new HashMap<String,List<String>>();
        for(String piece:header.split(",")) {String[] kv=piece.trim().split("=",2);if(kv.length==2)result.computeIfAbsent(kv[0],k->new ArrayList<>()).add(kv[1]);}return result;
    }
    private static String first(Map<String,List<String>> parts,String key) {var list=parts.get(key);if(list==null||list.size()!=1)throw ApiError.forbidden();return list.getFirst();}
    private static void fresh(String stamp,boolean milliseconds) {
        try {long value=Long.parseLong(stamp);if(milliseconds&&value>100000000000L)value/=1000;long now=Instant.now().getEpochSecond();if(value<now-300||value>now+300)throw ApiError.forbidden();}
        catch(NumberFormatException e){throw ApiError.forbidden();}
    }
    private static void check(List<String> signatures,byte[] message,String secret) {
        if(secret.isBlank())throw ApiError.forbidden();
        try {var mac=Mac.getInstance("HmacSHA256");mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8),"HmacSHA256"));byte[] expected=mac.doFinal(message);
            for(String signature:signatures) if(signature.matches("[0-9a-fA-F]{64}")&&MessageDigest.isEqual(expected,HexFormat.of().parseHex(signature)))return;
        } catch(java.security.GeneralSecurityException e){throw new IllegalStateException(e);}throw ApiError.forbidden();
    }
}
