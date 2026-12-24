CREATE TABLE `pair_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`token_hash` text NOT NULL,
	`label` text DEFAULT '' NOT NULL,
	`target_ip` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`used_at` integer,
	`host_id` text
);
--> statement-breakpoint
CREATE INDEX `pair_tokens_hash` ON `pair_tokens` (`token_hash`);--> statement-breakpoint
CREATE INDEX `pair_tokens_expires` ON `pair_tokens` (`expires_at`);