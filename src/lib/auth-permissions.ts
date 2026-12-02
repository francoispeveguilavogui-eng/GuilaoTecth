import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements } from "better-auth/plugins/admin/access";

const statement = {
  ...defaultStatements,
  pharmacy: [
    "settings:read",
    "settings:update",
    "users:manage",
    "inventory:manage",
    "sales:manage",
    "cash:manage",
    "reports:read",
  ],
} as const;

export const ac = createAccessControl(statement);

const owner = ac.newRole({
  // Keep Better Auth's built-in admin routes narrowly scoped. All role
  // changes, bans, and account lifecycle operations go through our guarded API.
  user: ["create"],
  pharmacy: [
    "settings:read",
    "settings:update",
    "users:manage",
    "inventory:manage",
    "sales:manage",
    "cash:manage",
    "reports:read",
  ],
});

const adminRole = ac.newRole({
  // Administrators may create staff through the guarded application API,
  // but must not use Better Auth's direct set-role/ban/delete endpoints.
  user: ["create"],
  pharmacy: [
    "settings:read",
    "settings:update",
    "users:manage",
    "inventory:manage",
    "sales:manage",
    "cash:manage",
    "reports:read",
  ],
});

const pharmacist = ac.newRole({
  pharmacy: ["settings:read", "inventory:manage", "sales:manage", "reports:read"],
});

const cashier = ac.newRole({
  pharmacy: ["sales:manage", "cash:manage"],
});

const stockManager = ac.newRole({
  pharmacy: ["settings:read", "inventory:manage", "reports:read"],
});

const accountant = ac.newRole({
  pharmacy: ["settings:read", "cash:manage", "reports:read"],
});

export const roles = {
  OWNER: owner,
  ADMIN: adminRole,
  PHARMACIST: pharmacist,
  CASHIER: cashier,
  STOCK_MANAGER: stockManager,
  ACCOUNTANT: accountant,
};
