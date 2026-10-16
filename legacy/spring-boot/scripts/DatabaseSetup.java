import java.sql.*;
/** Local-only bootstrap, run against the portable PostgreSQL cluster. */
public class DatabaseSetup {
    public static void main(String[] args) throws Exception {
        try (var c=DriverManager.getConnection("jdbc:postgresql://127.0.0.1:54329/postgres","split_owner", "split_owner_local_only");var s=c.createStatement()) {
            s.execute("ALTER ROLE split_owner PASSWORD 'split_owner_local_only'");
            try(var r=s.executeQuery("SELECT count(*) FROM pg_roles WHERE rolname='split_app'")) {
                r.next(); if(r.getInt(1)==0) try(var t=c.createStatement()){t.execute("CREATE ROLE split_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD 'split_local_only'");}
            }
            try(var r=s.executeQuery("SELECT count(*) FROM pg_database WHERE datname='split'")) {
                r.next(); if(r.getInt(1)==0) try(var t=c.createStatement()){t.execute("CREATE DATABASE split OWNER split_owner");}
            }
            System.out.println("Local database and restricted application role ready.");
        }
    }
}
