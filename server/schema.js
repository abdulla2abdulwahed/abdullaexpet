// Per-type field rules — shared by the API validators and (informally) mirrored in admin.html.
const SCHEMA = {
  blog: {
    categories: ['property', 'travel', 'cars'],
    badgeLabels: { property: 'Property', travel: 'Travel', cars: 'Cars' },
    required: ['title', 'category', 'excerpt'],
    fields: ['title', 'category', 'excerpt', 'readTime']
  },
  property: {
    categories: ['apartment', 'villa', 'penthouse', 'townhouse'],
    required: ['title', 'category', 'location', 'description'],
    fields: ['title', 'category', 'location', 'description', 'badge', 'beds', 'baths', 'sqft']
  },
  travel: {
    categories: ['beach', 'city', 'adventure'],
    required: ['title', 'category', 'location', 'description'],
    fields: ['title', 'category', 'location', 'description', 'badge', 'meta1', 'meta2']
  },
  car: {
    categories: ['suv', 'sedan', 'hatchback', 'coupe', 'convertible', 'pickup', 'van', 'luxury'],
    required: ['title', 'category', 'brand', 'description'],
    fields: ['title', 'category', 'brand', 'description', 'badge', 'accel', 'transmission', 'seats']
  }
};

module.exports = { SCHEMA };
