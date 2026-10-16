package com.split;

import java.util.UUID;
import java.util.function.Supplier;
import org.springframework.stereotype.Component;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;

/** Tenant context is transaction-local: pooled connections never retain another restaurant's context. */
@Component
public class TenantDb {
    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    public TenantDb(JdbcTemplate jdbc, org.springframework.transaction.PlatformTransactionManager tm) {
        this.jdbc = jdbc; this.tx = new TransactionTemplate(tm);
    }
    public <T> T in(UUID tenant, Supplier<T> work) {
        return tx.execute(status -> {
            jdbc.queryForObject("select set_config('app.tenant_id', ?, true)", String.class, tenant.toString());
            return work.get();
        });
    }
}
