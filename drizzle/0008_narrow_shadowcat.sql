CREATE TABLE `inbox_notifications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`severity` text DEFAULT 'info' NOT NULL,
	`title` text NOT NULL,
	`message` text DEFAULT '' NOT NULL,
	`source_type` text DEFAULT 'system' NOT NULL,
	`source_id` text DEFAULT '' NOT NULL,
	`read` integer DEFAULT false NOT NULL,
	`pinned` integer DEFAULT false NOT NULL,
	`dismissed` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `inbox_dismissed_pinned_created` ON `inbox_notifications` (`dismissed`,`pinned`,`created_at`);--> statement-breakpoint
CREATE INDEX `inbox_dismissed_read` ON `inbox_notifications` (`dismissed`,`read`);--> statement-breakpoint
CREATE TABLE `push_subscriptions` (
	`id` text PRIMARY KEY NOT NULL,
	`endpoint` text NOT NULL,
	`p256dh` text NOT NULL,
	`auth` text NOT NULL,
	`user_agent` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	`last_sent_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `push_subscriptions_endpoint_unique` ON `push_subscriptions` (`endpoint`);--> statement-breakpoint
CREATE INDEX `push_subscriptions_created` ON `push_subscriptions` (`created_at`);