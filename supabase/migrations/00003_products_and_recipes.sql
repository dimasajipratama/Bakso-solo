-- 00003_products_and_recipes.sql
-- Units, Unit Conversions, Product Categories, Products, Ingredients, Recipes (versioned)

CREATE TABLE public.units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  dimension public.unit_dimension NOT NULL,
  is_base BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, code),
  UNIQUE (business_id, id)
);

CREATE TABLE public.unit_conversions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  from_unit_id UUID NOT NULL,
  to_unit_id UUID NOT NULL,
  multiplier NUMERIC(18, 6) NOT NULL CHECK (multiplier > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, from_unit_id, to_unit_id),
  FOREIGN KEY (business_id, from_unit_id) REFERENCES public.units(business_id, id) ON DELETE CASCADE,
  FOREIGN KEY (business_id, to_unit_id) REFERENCES public.units(business_id, id) ON DELETE CASCADE
);

-- Ingredients (Bahan Baku)
CREATE TABLE public.ingredients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  sku TEXT NOT NULL,
  name TEXT NOT NULL,
  base_unit_id UUID NOT NULL,
  min_stock NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, sku),
  UNIQUE (business_id, id),
  FOREIGN KEY (business_id, base_unit_id) REFERENCES public.units(business_id, id)
);

CREATE TRIGGER trg_ingredients_updated_at
  BEFORE UPDATE ON public.ingredients
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Product Categories
CREATE TABLE public.product_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  sort_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, name),
  UNIQUE (business_id, id)
);

CREATE TRIGGER trg_product_categories_updated_at
  BEFORE UPDATE ON public.product_categories
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Products
CREATE TABLE public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  category_id UUID,
  sku TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  selling_price NUMERIC(18, 2) NOT NULL CHECK (selling_price >= 0),
  image_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, sku),
  UNIQUE (business_id, id),
  FOREIGN KEY (business_id, category_id) REFERENCES public.product_categories(business_id, id) ON DELETE SET NULL
);

CREATE TRIGGER trg_products_updated_at
  BEFORE UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Product Price History
CREATE TABLE public.product_price_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  product_id UUID NOT NULL,
  old_price NUMERIC(18, 2) NOT NULL,
  new_price NUMERIC(18, 2) NOT NULL,
  changed_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (business_id, product_id) REFERENCES public.products(business_id, id) ON DELETE CASCADE
);

-- Versioned Recipes
CREATE TABLE public.recipes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  product_id UUID NOT NULL,
  version INT NOT NULL DEFAULT 1 CHECK (version >= 1),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT,
  created_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, product_id, version),
  UNIQUE (business_id, id),
  FOREIGN KEY (business_id, product_id) REFERENCES public.products(business_id, id) ON DELETE CASCADE
);

-- Only one active recipe per product
CREATE UNIQUE INDEX idx_recipes_one_active_per_product
  ON public.recipes(business_id, product_id)
  WHERE is_active = TRUE;

-- Recipe Items
CREATE TABLE public.recipe_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  recipe_id UUID NOT NULL,
  ingredient_id UUID NOT NULL,
  quantity NUMERIC(18, 4) NOT NULL CHECK (quantity > 0),
  unit_id UUID NOT NULL,
  base_quantity NUMERIC(18, 4) NOT NULL CHECK (base_quantity > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, recipe_id, ingredient_id),
  FOREIGN KEY (business_id, recipe_id) REFERENCES public.recipes(business_id, id) ON DELETE CASCADE,
  FOREIGN KEY (business_id, ingredient_id) REFERENCES public.ingredients(business_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (business_id, unit_id) REFERENCES public.units(business_id, id) ON DELETE RESTRICT
);
