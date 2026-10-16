package com.split;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.*;
import jakarta.servlet.http.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseCookie;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;

@Service
public class Auth {
    public record Staff(UUID id, UUID tenantId, String name, String role, String slug) {}
    private final JdbcTemplate db;
    private final boolean secure;
    private final BCryptPasswordEncoder passwords = new BCryptPasswordEncoder(12);
    private final String dummy = passwords.encode(token());
    private final Billing billing;
    public Auth(JdbcTemplate db, Billing billing, @Value("${split.cookie-secure}") boolean secure) { this.db=db; this.billing=billing; this.secure=secure; }
    public static String token() { byte[] b = new byte[32]; new SecureRandom().nextBytes(b); return Base64.getUrlEncoder().withoutPadding().encodeToString(b); }
    public static String hash(String s) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8))); }
        catch (Exception e) { throw new IllegalStateException(e); }
    }
    public Staff login(String slug, String email, String password, HttpServletResponse response) {
        if(password.getBytes(StandardCharsets.UTF_8).length>72) throw ApiError.unauthorized();
        var rows = db.queryForList("select s.*, r.slug from staff_accounts s join restaurants r on r.id=s.tenant_id where r.slug=? and s.email=?", slug, email.strip().toLowerCase(Locale.ROOT));
        boolean valid=passwords.matches(password, rows.isEmpty()?dummy:(String)rows.getFirst().get("password_hash"));
        if (rows.isEmpty() || !valid) {org.slf4j.LoggerFactory.getLogger(Auth.class).warn("Authentication rejected");throw ApiError.unauthorized();}
        var s = rows.getFirst();
        String token = token();
        db.update("delete from staff_sessions where expires_at < now()");
        db.update("insert into staff_sessions values (?, ?, now() + interval '8 hours')", hash(token), s.get("id"));
        response.addHeader("Set-Cookie", cookie(token, 28800));
        return staff(s);
    }
    private String cookie(String token, int seconds) { return ResponseCookie.from("split_staff",token).httpOnly(true).secure(secure).sameSite("Lax").path("/api").maxAge(seconds).build().toString(); }
    private String cookieToken(HttpServletRequest req) {
        if(req.getCookies()!=null) for (var c:req.getCookies()) if(c.getName().equals("split_staff")) return c.getValue();
        return "";
    }
    public Staff require(HttpServletRequest req, boolean admin) {
        Staff s=identity(req,admin); billing.requireActive(s.tenantId()); return s;
    }
    public Staff identity(HttpServletRequest req, boolean admin) {
        var rows = db.queryForList("select a.*,r.slug from staff_sessions s join staff_accounts a on a.id=s.staff_id join restaurants r on r.id=a.tenant_id where s.token_hash=? and s.expires_at>now()", hash(cookieToken(req)));
        if(rows.isEmpty()) throw ApiError.unauthorized();
        Staff s = staff(rows.getFirst());
        String displayedTenant = req.getHeader("X-Split-Tenant");
        if (displayedTenant != null && !s.tenantId().toString().equals(displayedTenant)) {
            throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.CONFLICT,
                "El restaurante cambió en otra pestaña. Actualiza antes de guardar.");
        }
        if(admin && !s.role.equals("ADMIN")) throw ApiError.forbidden();
        return s;
    }
    private Staff staff(Map<String,Object> s) { return new Staff((UUID)s.get("id"),(UUID)s.get("tenant_id"),(String)s.get("name"),(String)s.get("role"),(String)s.get("slug")); }
    public void logout(HttpServletRequest req, HttpServletResponse res) { db.update("delete from staff_sessions where token_hash=?",hash(cookieToken(req))); res.addHeader("Set-Cookie",cookie("",0)); }
    public void revokePrevious(HttpServletRequest req) {db.update("delete from staff_sessions where token_hash=?",hash(cookieToken(req)));}
}
