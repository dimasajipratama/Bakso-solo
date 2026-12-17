# Permission Matrix — Bakso Solo Pojok Umah

Model otorisasi menggunakan **RBAC (Role-Based Access Control) + User Permission Override** dengan prinsip **Deny by Default**.
Explicit `deny` override selalu menang di atas role permission maupun `allow` override.

| Module | Permission Key | Owner | Admin | PIC |
|---|---|---|---|---|
| Dashboard | `dashboard.view` | Allow | Allow | Allow |
| Orders | `orders.view` | Allow | Allow | Allow |
| Orders | `orders.create` | Allow | Allow | Allow |
| Orders | `orders.update` | Allow | Allow | Allow |
| Orders | `orders.cancel` | Allow | Allow | Deny |
| Payments | `payments.view` | Allow | Allow | Allow |
| Payments | `payments.process` | Allow | Allow | Allow |
| Payments | `payments.verify` | Allow | Allow | Deny |
| Payments | `payments.refund` | Allow | Allow | Deny |
| Products | `products.view` | Allow | Allow | Allow |
| Products | `products.create` | Allow | Allow | Deny |
| Products | `products.update` | Allow | Allow | Deny |
| Products | `products.archive` | Allow | Allow | Deny |
| Recipes | `recipes.view` | Allow | Allow | Allow |
| Recipes | `recipes.manage` | Allow | Allow | Deny |
| Inventory | `inventory.view` | Allow | Allow | Allow |
| Inventory | `inventory.receive` | Allow | Allow | Deny |
| Inventory | `inventory.adjust` | Allow | Allow | Deny |
| Inventory | `inventory.override_stock` | Allow | Allow | Deny |
| Purchasing | `purchasing.view` | Allow | Allow | Deny |
| Purchasing | `purchasing.create` | Allow | Allow | Deny |
| Purchasing | `purchasing.approve` | Allow | Allow | Deny |
| Finance | `finance.view` | Allow | Allow | Deny |
| Finance | `finance.create` | Allow | Allow | Deny |
| Finance | `finance.approve` | Allow | Allow | Deny |
| Finance | `finance.delete` | Allow | Allow | Deny |
| Accounting | `accounting.view` | Allow | Allow | Deny |
| Accounting | `accounting.create_journal` | Allow | Allow | Deny |
| Accounting | `accounting.post_journal` | Allow | Allow | Deny |
| Accounting | `accounting.close_period` | Allow | Allow | Deny |
| Shifts | `shifts.open` | Allow | Allow | Allow |
| Shifts | `shifts.close` | Allow | Allow | Allow |
| Shifts | `shifts.reconcile` | Allow | Allow | Deny |
| Staff | `staff.view` | Allow | Allow | Deny |
| Staff | `staff.create` | Allow | Allow | Deny |
| Staff | `staff.update` | Allow | Allow | Deny |
| Staff | `staff.disable` | Allow | Allow | Deny |
| Staff | `staff.delete` | Allow | Allow | Deny |
| Permissions | `permissions.manage` | Allow | Allow | Deny |
| Settings | `settings.manage` | Allow | Deny | Deny |
| Audit | `audit.view` | Allow | Allow | Deny |
