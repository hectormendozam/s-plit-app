package com.split;

import java.io.*;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import jakarta.servlet.*;
import jakarta.servlet.http.*;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.core.env.Environment;

@Component
public class WebSafety extends OncePerRequestFilter {
    private final Set<String> origins;
    private final Map<String,Window> windows=new ConcurrentHashMap<>();
    private record Window(long starts,int count) {}
    public WebSafety(Environment env) {
        origins=Set.of(env.getProperty("ALLOWED_ORIGINS",env.getProperty("PUBLIC_ORIGIN","http://localhost:4200,http://127.0.0.1:4200,http://localhost:8080,http://127.0.0.1:8080")).split(","));
        if(env.getProperty("SPLIT_PRODUCTION","false").equals("true")) {
            if(!env.getProperty("split.cookie-secure","false").equals("true")||env.getProperty("split.demo","false").equals("true")||origins.stream().anyMatch(o->!o.startsWith("https://"))||env.getProperty("spring.datasource.password","").endsWith("local_only")||env.getProperty("split.migration-password","").endsWith("local_only"))
                throw new IllegalStateException("Producción exige HTTPS, cookies seguras, credenciales propias y demo desactivada.");
        }
    }
    boolean allow(String key,int limit,long now) {
        if(windows.size()>20000) {windows.entrySet().removeIf(e->e.getValue().starts()<now-60000);if(windows.size()>20000)return false;}
        return windows.compute(key,(k,w)->w==null||w.starts()<now-60000?new Window(now,1):new Window(w.starts(),w.count()+1)).count()<=limit;
    }
    @Override protected void doFilterInternal(HttpServletRequest req,HttpServletResponse res,FilterChain chain) throws ServletException,IOException {
        res.setHeader("X-Content-Type-Options","nosniff");res.setHeader("Referrer-Policy","no-referrer");res.setHeader("X-Frame-Options","DENY");
        res.setHeader("Permissions-Policy","camera=(), microphone=(), geolocation=()");
        if(req.getRequestURI().startsWith("/api"))res.setHeader("Cache-Control","no-store");
        String path=req.getRequestURI();boolean write=!Set.of("GET","HEAD","OPTIONS").contains(req.getMethod());
        boolean hook=req.getMethod().equals("POST")&&Set.of("/api/webhooks/stripe","/api/webhooks/mercadopago").contains(path);
        if(write&&!hook&&!origins.contains(Objects.toString(req.getHeader("Origin"),""))) {reject(res,403,"Origen de solicitud no permitido.");return;}
        String bucket=path.startsWith("/api/auth/")?"auth":hook?"webhook":path.endsWith("/checkout")?"checkout":write?"write":"read";
        int limit=switch(bucket){case "auth"->20;case "checkout"->15;case "webhook"->600;case "write"->180;default->600;};
        // Do not trust client-supplied forwarded addresses. Add distributed limits at the trusted edge.
        if(!allow(req.getRemoteAddr()+":"+bucket,limit,System.currentTimeMillis())) {res.setHeader("Retry-After","60");reject(res,429,"Demasiados intentos. Espera un minuto y vuelve a intentar.");return;}
        if(write) {
            if(req.getContentLengthLong()>65536) {reject(res,413,"La solicitud es demasiado grande.");return;}
            byte[] bytes=req.getInputStream().readNBytes(65537);
            if(bytes.length>65536) {reject(res,413,"La solicitud es demasiado grande.");return;}
            if(bytes.length>0&&(req.getContentType()==null||!req.getContentType().toLowerCase(Locale.ROOT).startsWith("application/json"))) {reject(res,415,"Envía los datos como JSON.");return;}
            var wrapped=new HttpServletRequestWrapper(req) {
                @Override public ServletInputStream getInputStream(){var input=new ByteArrayInputStream(bytes);return new ServletInputStream(){public int read(){return input.read();}public boolean isFinished(){return input.available()==0;}public boolean isReady(){return true;}public void setReadListener(ReadListener listener){throw new UnsupportedOperationException();}};}
                @Override public BufferedReader getReader(){return new BufferedReader(new InputStreamReader(getInputStream(),java.nio.charset.StandardCharsets.UTF_8));}
            };
            chain.doFilter(wrapped,res);return;
        }
        chain.doFilter(req,res);
    }
    private void reject(HttpServletResponse res,int status,String message) throws IOException {res.setStatus(status);res.setContentType("application/json;charset=UTF-8");res.getWriter().write("{\"message\":\""+message+"\"}");}
}
