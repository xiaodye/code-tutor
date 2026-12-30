import { pgTable, text, timestamp } from 'drizzle-orm/pg-core';

// Core placeholder system metadata table — domain tables (sessions, messages, labs, concepts)
// are introduced incrementally in their respective feature slices.
export const systemSettings = pgTable('system_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
