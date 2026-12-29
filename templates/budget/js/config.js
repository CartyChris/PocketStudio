// Change the categories here. The first word is what is saved, so keep it once you have entries with it.
export const CATEGORIES = [
  { name: 'Groceries', color: '#22a06b' }, { name: 'Home', color: '#3b82f6' }, { name: 'Eating out', color: '#f59e0b' },
  { name: 'Transport', color: '#8b5cf6' }, { name: 'Fun', color: '#ec4899' }, { name: 'Health', color: '#ef4444' },
  { name: 'Shopping', color: '#06b6d4' }, { name: 'Other', color: '#8a94a6' }
];
export const INCOME = 'Income';
export const CURRENCIES = ['USD', 'EUR', 'GBP', 'CHF', 'CAD', 'AUD', 'JPY', 'INR', 'SEK', 'PLN'];
export const CHART_MONTHS = 6;
// A bank file often has no category column. A word in the note then decides; add the shops you use.
export const GUESS = { Groceries: ['market', 'grocer', 'supermarket', 'bakery'], Transport: ['fuel', 'petrol', 'gas station', 'train', 'bus', 'taxi', 'parking'], Home: ['rent', 'electric', 'water', 'internet', 'insurance'], 'Eating out': ['cafe', 'coffee', 'restaurant', 'pizza'], Health: ['pharmacy', 'doctor', 'dentist'], Fun: ['cinema', 'concert', 'game'] };
