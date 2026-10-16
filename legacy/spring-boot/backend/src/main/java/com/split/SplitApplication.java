package com.split;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.beans.factory.annotation.Value;
import org.flywaydb.core.Flyway;

@SpringBootApplication
public class SplitApplication {
    public static void main(String[] args) { SpringApplication.run(SplitApplication.class, args); }
    @Bean(initMethod = "migrate")
    Flyway migrations(@Value("${spring.datasource.url}") String url,
                       @Value("${split.migration-user}") String user,
                       @Value("${split.migration-password}") String password) {
        return Flyway.configure().dataSource(url, user, password).locations("classpath:db/migration").load();
    }
}
