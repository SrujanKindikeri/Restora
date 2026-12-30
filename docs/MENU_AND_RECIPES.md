# Restora Menu & Recipe Management (Phase 11)

## 1. Unified Catalog & Branch Overrides
- Extends `pos.MenuCategory` and `pos.MenuItem` without duplicating product catalogs.
- `Menu`, `MenuSchedule`, `BranchProductOverride`, `ProductPriceHistory`, and `ProductAvailabilityHistory` provide multi-menu publishing, branch-specific pricing/availability, and audit trails.
- `resolve_effective_item_price_and_availability(menu_item, branch)` enforces branch overrides and branch-timezone-aware schedules (including overnight `18:00–02:00` shifts) directly inside POS checkout (`create_pos_order`) and menu loading (`PosMenuView`).

## 2. Recipes, Unit Conversion & Costing
- `Ingredient`, `Recipe`, `RecipeVersion`, and `RecipeIngredient` support `kg <-> g` and `l <-> ml` conversions while rejecting incompatible units (`g -> ml`).
- `calculate_recipe_cost(recipe)` uses `Decimal` arithmetic (`ROUND_HALF_UP`) and flags `costing_complete: False` if any ingredient lacks unit cost rather than fabricating numbers.
