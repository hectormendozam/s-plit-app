package com.split;

import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.dao.DataIntegrityViolationException;

@RestControllerAdvice
public class ApiError {
    static ResponseStatusException bad(String message) { return new ResponseStatusException(HttpStatus.BAD_REQUEST, message); }
    static ResponseStatusException missing() { return new ResponseStatusException(HttpStatus.NOT_FOUND, "No encontramos ese recurso."); }
    static ResponseStatusException forbidden() { return new ResponseStatusException(HttpStatus.FORBIDDEN, "No tienes permiso para esta acción."); }
    static ResponseStatusException unauthorized() { return new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Tu sesión terminó. Vuelve a entrar."); }
    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<?> status(ResponseStatusException ex) {
        return ResponseEntity.status(ex.getStatusCode()).body(Map.of("message", ex.getReason() == null ? "No se pudo completar la acción." : ex.getReason()));
    }
    @ExceptionHandler({MethodArgumentNotValidException.class, org.springframework.http.converter.HttpMessageNotReadableException.class, org.springframework.web.method.annotation.MethodArgumentTypeMismatchException.class, org.springframework.web.bind.ServletRequestBindingException.class, tools.jackson.core.JacksonException.class})
    ResponseEntity<?> validation(Exception ex) { return ResponseEntity.badRequest().body(Map.of("message","Revisa los campos. Hay datos incompletos o inválidos.")); }
    @ExceptionHandler(DataIntegrityViolationException.class)
    ResponseEntity<?> conflict(Exception ex) { return ResponseEntity.status(409).body(Map.of("message","Este registro ya existe o está en uso. Actualiza e inténtalo de nuevo.")); }
    @ExceptionHandler(org.springframework.web.servlet.resource.NoResourceFoundException.class)
    ResponseEntity<?> missingRoute(Exception ex) {return ResponseEntity.status(404).body(Map.of("message","No encontramos ese recurso."));}
    @ExceptionHandler(org.springframework.web.HttpRequestMethodNotSupportedException.class)
    ResponseEntity<?> method(Exception ex) {return ResponseEntity.status(405).body(Map.of("message","Método no permitido."));}
    @ExceptionHandler(Exception.class)
    ResponseEntity<?> unexpected(Exception ex) {
        String reference=java.util.UUID.randomUUID().toString();
        org.slf4j.LoggerFactory.getLogger(ApiError.class).error("Unexpected failure reference={} type={}",reference,ex.getClass().getSimpleName());
        return ResponseEntity.internalServerError().body(Map.of("message","No se pudo completar la solicitud. Referencia: "+reference));
    }
}
