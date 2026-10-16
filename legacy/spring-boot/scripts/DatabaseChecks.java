import java.sql.*;
import java.nio.file.*;
import java.util.*;
/** RLS assertions use the same restricted role as the application; writes are rolled back. */
public class DatabaseChecks {
  static int checks=0;
  static void check(boolean value,String message) { if(!value)throw new AssertionError(message);checks++; }
  static long count(Connection c,String sql) throws Exception { try(var s=c.createStatement();var r=s.executeQuery(sql)){r.next();return r.getLong(1);} }
  static void tenant(Connection c,UUID id) throws Exception { try(var s=c.prepareStatement("select set_config('app.tenant_id',?,true)")){s.setString(1,id.toString());s.execute();} }
  public static void main(String[] args) throws Exception {
    try(var c=DriverManager.getConnection("jdbc:postgresql://127.0.0.1:54329/split","split_app","split_local_only")){
      check(count(c,"select count(*) from pg_roles where rolname=current_user and not rolsuper and not rolbypassrls")==1,"Runtime role must not bypass RLS");
      check(count(c,"select count(*) from products")==0,"Default deny with no tenant");
      check(count(c,"select count(*) from orders")==0,"Orders default deny");
      UUID a=null,b=null;try(var s=c.createStatement();var r=s.executeQuery("select id,slug from restaurants")){while(r.next()){if(r.getString(2).equals("lumbre"))a=r.getObject(1,UUID.class);if(r.getString(2).equals("oliva"))b=r.getObject(1,UUID.class);}}
      c.setAutoCommit(false);tenant(c,a);
      check(count(c,"select count(*) from products")>0,"Own products must be visible");
      check(count(c,"select count(*) from products where tenant_id='"+b+"'")==0,"Other tenant products must be hidden");
      try(var s=c.createStatement()){check(s.executeUpdate("update products set available=false where tenant_id='"+b+"'")==0,"Other tenant updates must be blocked");}
      c.commit();check(count(c,"select count(*) from products")==0,"Tenant setting must reset after commit");c.rollback();
      tenant(c,a);
      try(var s=c.prepareStatement("insert into products(id,tenant_id,name,description,category,price,image) values (?,?,'RLS TEST','test','test',100,'tacos')")){
        s.setObject(1,UUID.randomUUID());s.setObject(2,b);
        try{s.execute();throw new AssertionError("Cross-tenant insert unexpectedly allowed");}catch(SQLException e){check(e.getSQLState().equals("42501"),"Insert must fail with RLS policy violation");}
      }c.rollback();
      tenant(c,b);UUID foreignProduct;try(var s=c.createStatement();var r=s.executeQuery("select id from products limit 1")){r.next();foreignProduct=r.getObject(1,UUID.class);}c.rollback();
      tenant(c,a);UUID ownOrder;try(var s=c.createStatement();var r=s.executeQuery("select id from orders limit 1")){r.next();ownOrder=r.getObject(1,UUID.class);}
      try(var s=c.prepareStatement("insert into order_items values (?,?,?,?,?,?,?)")){s.setObject(1,UUID.randomUUID());s.setObject(2,a);s.setObject(3,ownOrder);s.setObject(4,foreignProduct);s.setString(5,"FK TEST");s.setInt(6,100);s.setInt(7,1);
        try{s.execute();throw new AssertionError("Cross-tenant product association unexpectedly allowed");}catch(SQLException e){check(e.getSQLState().equals("23503"),"Composite tenant FK must reject a foreign product");}
      }c.rollback();
      // Remove only fixtures created by test-api.mjs; never touch seeded or user-created orders.
      var fixtures=Path.of("tmp/api-test-orders.txt");
      if(Files.exists(fixtures)){
        tenant(c,a);
        for(String line:Files.readAllLines(fixtures)){
          if(line.isBlank())continue;UUID id=UUID.fromString(line);UUID guest=null;
          try(var s=c.prepareStatement("select guest_id from orders where id=? and guest_name like 'Prueba API%'")){s.setObject(1,id);try(var r=s.executeQuery()){if(r.next())guest=r.getObject(1,UUID.class);}}
          if(guest==null)continue;
          for(String table:List.of("order_events","order_items")){try(var s=c.prepareStatement("delete from "+table+" where order_id=?")){s.setObject(1,id);s.executeUpdate();}}
          try(var s=c.prepareStatement("delete from orders where id=?")){s.setObject(1,id);s.executeUpdate();}
          try(var s=c.prepareStatement("delete from guest_sessions where id=?")){s.setObject(1,guest);s.executeUpdate();}
        }c.commit();
      }
      System.out.println("PASS: "+checks+" database isolation checks; API test fixtures cleaned.");
    }
  }
}
