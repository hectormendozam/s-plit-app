import { Injectable } from '@nestjs/common';

export type EnglishProduct = { nameEn: string; descriptionEn: string; categoryEn: string };

const curated: Record<string, EnglishProduct> = {
  'Tacos de arrachera': {
    nameEn: 'Grilled skirt steak tacos',
    descriptionEn: 'Grilled skirt steak, guacamole, and pickled onion.',
    categoryEn: 'Favourites',
  },
  'Burger de la casa': {
    nameEn: 'House burger',
    descriptionEn: 'Grilled beef, cheddar, and crispy fries.',
    categoryEn: 'Favourites',
  },
  'Ensalada del huerto': {
    nameEn: 'Garden salad',
    descriptionEn: 'Fresh greens, avocado, and lemon vinaigrette.',
    categoryEn: 'Starters',
  },
  'Pizza de burrata': {
    nameEn: 'Burrata pizza',
    descriptionEn: 'Artisan dough, pomodoro, burrata, and basil.',
    categoryEn: 'Mains',
  },
  'Bowl de temporada': {
    nameEn: 'Seasonal bowl',
    descriptionEn: 'Rice, roasted vegetables, and house dressing.',
    categoryEn: 'Mains',
  },
  'Limonada de la casa': {
    nameEn: 'House lemonade',
    descriptionEn: 'Lemon, mint, and ginger.',
    categoryEn: 'Drinks',
  },
  'Cold brew': { nameEn: 'Cold brew', descriptionEn: 'Specialty coffee cold-brewed.', categoryEn: 'Drinks' },
  'Brownie de chocolate': {
    nameEn: 'Chocolate brownie',
    descriptionEn: 'Dark chocolate and vanilla ice cream.',
    categoryEn: 'Desserts',
  },
  'Bowl mediterráneo': {
    nameEn: 'Mediterranean bowl',
    descriptionEn: 'Quinoa, hummus, cucumber, and herbs.',
    categoryEn: 'Favourites',
  },
  'Ensalada Oliva': {
    nameEn: 'Oliva salad',
    descriptionEn: 'Greens, pear, walnuts, and mustard dressing.',
    categoryEn: 'Favourites',
  },
  'Pizza del jardín': {
    nameEn: 'Garden pizza',
    descriptionEn: 'Sourdough, seasonal vegetables, and mozzarella.',
    categoryEn: 'Mains',
  },
  'Tacos de hongos': {
    nameEn: 'Mushroom tacos',
    descriptionEn: 'Roasted mushrooms, avocado, and green salsa.',
    categoryEn: 'Mains',
  },
  'Té cítrico': {
    nameEn: 'Citrus tea',
    descriptionEn: 'Cold infusion with orange and rosemary.',
    categoryEn: 'Drinks',
  },
  'Latte de avena': { nameEn: 'Oat latte', descriptionEn: 'Espresso and oat milk.', categoryEn: 'Drinks' },
  'Pastel de cacao': {
    nameEn: 'Cocoa cake',
    descriptionEn: 'Cocoa, toasted walnuts, and cream.',
    categoryEn: 'Desserts',
  },
};

export function curatedEnglishProduct(name: string): EnglishProduct | undefined {
  return curated[name.trim()];
}

@Injectable()
export class Translations {
  product(input: { name: string }): EnglishProduct | undefined {
    return curatedEnglishProduct(input.name);
  }
}
