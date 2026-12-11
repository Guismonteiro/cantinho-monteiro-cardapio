import seedData from "./seed-data.json";
import type { Catalog } from "./types";

export function seedCatalog(): Catalog {
  const categories = seedData.categories.map((name, index) => ({
    id: `seed-category-${index + 1}`, name, sortOrder: (index + 1) * 10,
  }));
  const categoryByName = new Map(categories.map((category) => [category.name, category]));
  return {
    source: "seed-fallback",
    store: { id: "seed-store", ...seedData.store },
    categories,
    products: seedData.products.map((product, index) => ({
      id: `seed-product-${index + 1}`,
      categoryId: categoryByName.get(product.category)!.id,
      categoryName: product.category,
      slug: product.slug, name: product.name, description: product.description,
      sizeLabel: product.sizeLabel, priceCents: product.priceCents,
      photoUrl: product.photoUrl, active: true, sortOrder: product.sortOrder,
    })),
  };
}
