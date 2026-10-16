-- English is optional so each menu remains usable while the restaurant completes its copy.
ALTER TABLE restaurants ADD COLUMN tagline_en varchar(160);
ALTER TABLE products ADD COLUMN name_en varchar(100);
ALTER TABLE products ADD COLUMN description_en varchar(300);
ALTER TABLE products ADD COLUMN category_en varchar(40);

-- Existing demo content has curated English copy. Restaurant-specific content can be corrected
-- by its owner in administration; no menu text is sent to an external translation provider.
UPDATE restaurants SET tagline_en = CASE slug
  WHEN 'lumbre' THEN 'Honest cooking. Good moments.'
  WHEN 'oliva' THEN 'Fresh, seasonal, and made for sharing.'
  ELSE tagline_en
END;

UPDATE products SET
  name_en = CASE name
    WHEN 'Tacos de arrachera' THEN 'Grilled skirt steak tacos'
    WHEN 'Burger de la casa' THEN 'House burger'
    WHEN 'Ensalada del huerto' THEN 'Garden salad'
    WHEN 'Pizza de burrata' THEN 'Burrata pizza'
    WHEN 'Bowl de temporada' THEN 'Seasonal bowl'
    WHEN 'Limonada de la casa' THEN 'House lemonade'
    WHEN 'Cold brew' THEN 'Cold brew'
    WHEN 'Brownie de chocolate' THEN 'Chocolate brownie'
    WHEN 'Bowl mediterráneo' THEN 'Mediterranean bowl'
    WHEN 'Ensalada Oliva' THEN 'Oliva salad'
    WHEN 'Pizza del jardín' THEN 'Garden pizza'
    WHEN 'Tacos de hongos' THEN 'Mushroom tacos'
    WHEN 'Té cítrico' THEN 'Citrus tea'
    WHEN 'Latte de avena' THEN 'Oat latte'
    WHEN 'Pastel de cacao' THEN 'Cocoa cake'
  END,
  description_en = CASE name
    WHEN 'Tacos de arrachera' THEN 'Grilled skirt steak, guacamole, and pickled onion.'
    WHEN 'Burger de la casa' THEN 'Grilled beef, cheddar, and crispy fries.'
    WHEN 'Ensalada del huerto' THEN 'Fresh greens, avocado, and lemon vinaigrette.'
    WHEN 'Pizza de burrata' THEN 'Artisan dough, pomodoro, burrata, and basil.'
    WHEN 'Bowl de temporada' THEN 'Rice, roasted vegetables, and house dressing.'
    WHEN 'Limonada de la casa' THEN 'Lemon, mint, and ginger.'
    WHEN 'Cold brew' THEN 'Specialty coffee cold-brewed.'
    WHEN 'Brownie de chocolate' THEN 'Dark chocolate and vanilla ice cream.'
    WHEN 'Bowl mediterráneo' THEN 'Quinoa, hummus, cucumber, and herbs.'
    WHEN 'Ensalada Oliva' THEN 'Greens, pear, walnuts, and mustard dressing.'
    WHEN 'Pizza del jardín' THEN 'Sourdough, seasonal vegetables, and mozzarella.'
    WHEN 'Tacos de hongos' THEN 'Roasted mushrooms, avocado, and green salsa.'
    WHEN 'Té cítrico' THEN 'Cold infusion with orange and rosemary.'
    WHEN 'Latte de avena' THEN 'Espresso and oat milk.'
    WHEN 'Pastel de cacao' THEN 'Cocoa, toasted walnuts, and cream.'
  END,
  category_en = CASE category
    WHEN 'Favoritos' THEN 'Favourites'
    WHEN 'Entradas' THEN 'Starters'
    WHEN 'Platos fuertes' THEN 'Mains'
    WHEN 'Bebidas' THEN 'Drinks'
    WHEN 'Postres' THEN 'Desserts'
  END
WHERE name IN ('Tacos de arrachera','Burger de la casa','Ensalada del huerto','Pizza de burrata','Bowl de temporada','Limonada de la casa','Cold brew','Brownie de chocolate','Bowl mediterráneo','Ensalada Oliva','Pizza del jardín','Tacos de hongos','Té cítrico','Latte de avena','Pastel de cacao');

-- The application role must never inherit accidental access from PUBLIC or create schema objects.
REVOKE CREATE ON SCHEMA public FROM split_app;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE split_owner IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE split_owner IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC;
