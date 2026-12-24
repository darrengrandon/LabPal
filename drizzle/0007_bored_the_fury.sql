ALTER TABLE `pair_tokens` ADD `code_hash` text DEFAULT '' NOT NULL;--> statement-breakpoint
CREATE INDEX `pair_tokens_code_hash` ON `pair_tokens` (`code_hash`);