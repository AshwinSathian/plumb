import { sqliteTable, integer, text } from "drizzle-orm/sqlite-core";

export const orders = sqliteTable("orders", {
  id: integer("id").primaryKey(),
  stall: text("stall").notNull(),
  email: text("email").notNull(),
  total: integer("total_cents").notNull(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  createdAt: integer("created_at").notNull(),
});

export const orderItems = sqliteTable("order_items", {
  orderId: integer("order_id").notNull().references(() => orders.id),
  sku: text("sku").notNull(),
  qty: integer("qty").notNull(),
  price: integer("price_cents").notNull(),
});
