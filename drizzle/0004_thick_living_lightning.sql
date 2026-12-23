ALTER TABLE `monitors` ADD `quiet` text;--> statement-breakpoint
ALTER TABLE `monitors` ADD `renotify_min` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `monitors` ADD `alerted_state` text;--> statement-breakpoint
ALTER TABLE `monitors` ADD `last_alert_at` integer;--> statement-breakpoint
-- Monitors that were already up or down before this migration had their alerts sent then: do not
-- alert them again on the next check.
UPDATE `monitors` SET `alerted_state` = `status`, `last_alert_at` = `last_check_at` WHERE `status` IN ('up', 'down');
